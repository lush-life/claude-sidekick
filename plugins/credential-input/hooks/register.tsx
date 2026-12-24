import type { ElementTable, EngineInterface, Register } from 'claude-code'

import { findProjectRoot, ioFrom, loadStores, type Prepared, prepare } from './backends'
import { renderForm } from './form'
import { cancelsOnClose } from './lifecycle'
import { applyInput, EMPTY_MASK, type MaskState, maskSummary } from './mask'
import { BUSY, CANCELLED, CANNOT_DISPLAY, POLICY_ID, policyText, TOOL_SPEC } from './policy'
import { type CredentialRequest, parseRequest } from './request'
import { createSlot, type Ticket } from './slot'
import type { CustomStore } from './stores-config'

const PANE = 'credential-input'
const FOCUS_HINT = '按 ctrl+x tab 移到這裡輸入'
const BAND_HINT = '有一個 credential 等你輸入：按 ctrl+x tab 移到輸入框上方'
const EMPTY_SUBMIT = '還沒有貼上值'
const MULTILINE_SUBMIT = '有換行的值不能存：請貼上單行的值'

/** The request the panel is showing. The value lives only in `mask.real`, in memory. */
type Pending = {
  ticket: Ticket
  request: CredentialRequest
  prepared: Prepared
  mask: MaskState
  /** Shown in the pane, since the pane holds toasts while it is open. */
  notice: string
  /** Where the form is drawn: the pane, or the band above the prompt when the pane is not placed. */
  site: 'pane' | 'band'
}

/** A registered tool's answer is one plain string: what the model reads. */
function answer(text: string) {
  return { result: text }
}

/**
 * Keeps one `$` call in flight until `until` settles. A hook's own clock runs out
 * at 40 s (measured on this build, its own registered tool included) and stops only
 * while a `$` call is in flight, so an idle `cat` is read while the person types.
 * If the child cannot start, the wait goes on unheld.
 */
async function holdWhile($: EngineInterface, until: Promise<unknown>): Promise<void> {
  const child = await $.process.open({ argv: ['cat'] }).catch(() => null)
  if (child === null) {
    await until
    return
  }
  const held = $.process.read({ token: child.token }).catch(() => undefined)
  await until
  await $.process.close({ token: child.token }).catch(() => undefined)
  await held
}

/** The form for the waiting request, in the pane or the band; the value itself is never drawn. */
function drawForm($: EngineInterface, els: ElementTable, current: Pending, isFocused: boolean, isCurrent: () => boolean) {
  const view = {
    nameLine: `${current.request.name}  →  ${current.prepared.destLabel}`,
    destinationLines: current.prepared.destinationLines,
    purpose: current.request.purpose,
    warnings: current.prepared.warnings,
    shown: current.mask.shown,
    // A refusal is a warning, not the dim count.
    summary: current.mask.reset === null ? maskSummary(current.mask) : '',
    notices: [
      ...(isFocused ? [] : [FOCUS_HINT]),
      ...(current.mask.reset === null ? [] : [maskSummary(current.mask)]),
      ...(current.notice === '' ? [] : [current.notice]),
    ],
    footer: current.site === 'pane' ? 'Enter 儲存 · Esc 取消' : 'Enter 儲存',
  }
  const onInput = (value: string) => {
    if (!isCurrent()) return
    current.mask = applyInput(current.mask, value)
    current.notice = ''
    $.ui.invalidate('ui.render')
  }
  const onSubmit = async () => {
    if (!isCurrent()) return
    if (current.mask.reset === 'line-break') {
      // The stars only covered the refused paste: clear them and say why nothing was stored.
      current.mask = EMPTY_MASK
      current.notice = MULTILINE_SUBMIT
      $.ui.invalidate('ui.render')
      return
    }
    const secret = current.mask.real
    if (secret === '') {
      current.notice = EMPTY_SUBMIT
      $.ui.invalidate('ui.render')
      return
    }
    current.mask = EMPTY_MASK
    $.ui.invalidate('ui.render')
    // From here a close or a stopped turn waits for this answer, so "nothing was stored" is never said of a stored value.
    await current.ticket.store(async () => {
      const done = await current.prepared.commit(secret)
      return done.ok ? { kind: 'stored', message: done.message } : { kind: 'error', message: done.error }
    })
  }
  const onCancel = current.site === 'band' ? () => void current.ticket.cancel() : undefined

  return renderForm(els, view, onInput, () => void onSubmit(), onCancel)
}

export const register: Register = on => {
  // The session's working folder; set again by each session.start (a reload included).
  let cwd = '.'
  // One request at a time: taken before the first await, freed after the pane is closed.
  const slot = createSlot()
  let pending: Pending | null = null

  on('session.start', async ($, e, next) => {
    cwd = e.cwd
    await $.tool.register({ ...TOOL_SPEC, name: 'request_credential' })

    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    if (e.surfaces.length === 0) {
      return composed
    }
    let stores: CustomStore[] = []
    try {
      const io = ioFrom($)
      const loaded = await loadStores(io, await findProjectRoot(io, cwd))
      stores = loaded.ok ? loaded.stores : []
    } catch {
      stores = []
    }

    return {
      sections: [
        ...composed.sections,
        { id: POLICY_ID, text: policyText(stores), scope: 'session' as const },
      ],
    }
  })

  on('tool.call', { tool: 'mcp__credential-input__request_credential' }, async ($, e, next) => {
    const ticket = slot.take()
    if (ticket === null) {
      return { deny: BUSY }
    }
    // The person's Stop aborts this call's signal (no turn.abort is raised for it).
    ticket.cancelOn(next.signal)
    let isOpen = false
    try {
      if ((await $.session.surfaces()).length === 0) {
        return answer(CANNOT_DISPLAY)
      }

      const input = e as unknown as Record<string, unknown>
      const io = ioFrom($)
      const root = await findProjectRoot(io, cwd)
      const isBuiltIn = input.store === 'keychain' || input.store === 'env'
      const loaded = await loadStores(io, root).catch(err => ({ ok: false as const, error: String(err) }))
      if (!loaded.ok && !isBuiltIn) {
        return { deny: loaded.error }
      }
      const parsed = parseRequest(input, loaded.ok ? loaded.stores : [], (await $.session.info()).platform)
      if (!parsed.ok) {
        return { deny: parsed.error }
      }
      const prepared = await prepare(io, parsed.request, root).catch(err => ({
        ok: false as const,
        error: `Could not check the destination: ${(err as Error).message}`,
      }))
      if (!prepared.ok) {
        return { deny: prepared.error }
      }
      // The turn was stopped while the destination was being checked.
      if (ticket.isSettled()) {
        return answer(CANCELLED)
      }

      pending = { ticket, request: parsed.request, prepared: prepared.prepared, mask: EMPTY_MASK, notice: '', site: 'pane' }
      const opened = await $.ui.open({ id: PANE, title: 'Credential', focus: true, closeOnEscape: true, holdToasts: true })
      isOpen = true
      if (opened.isPlaced) {
        // Refused while the person is typing at the prompt; the pane then says how to reach it.
        await $.ui.focus({ requestId: PANE, key: 'value' }).catch(() => undefined)
      } else {
        // Too narrow for a pane the plugin opens by itself (144 columns): the band above the prompt takes it.
        await $.ui.close({ id: PANE }).catch(() => undefined)
        isOpen = false
        pending.site = 'band'
        $.ui.toast(BAND_HINT)
        $.ui.invalidate('ui.render')
      }

      await holdWhile($, ticket.outcome)
      const done = await ticket.outcome
      if (done.kind === 'stored') {
        return answer(done.message)
      }
      if (done.kind === 'cancelled') {
        return answer(CANCELLED)
      }

      return { deny: done.message }
    } finally {
      if (pending?.ticket === ticket) {
        pending.mask = EMPTY_MASK
        pending = null
      }
      // Closed here, by the request that opened it, so a later request's pane is never closed.
      if (isOpen) {
        await $.ui.close({ id: PANE }).catch(() => undefined)
      }
      slot.release(ticket)
      $.ui.invalidate('ui.render')
    }
  }).catch(($, e, next) => ({
    deny: `credential-input: the request failed unexpectedly (${next.error.kind}); nothing was stored.`,
  }))

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const els = $.ui.resolve(e)
    const current = pending
    if (current === null || current.site !== 'pane') {
      const { Text } = els
      return <Text dimColor>沒有待輸入的 credential</Text>
    }

    return drawForm($, els, current, e.props.isFocused, () => pending === current)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const current = pending
    if (current === null || current.site !== 'band' || e.props.hasSurvey) {
      return next(e)
    }

    return drawForm($, $.ui.resolve(e), current, e.props.isFocused ?? true, () => pending === current)
  })

  on('ui.close', { id: PANE }, ($, e, next) => {
    if (cancelsOnClose(e.origin.kind)) {
      slot.holder()?.cancel()
    }

    return next(e)
  }).catch(($, e, next) => (next.called ? undefined : next(e)))

  on('turn.abort', ($, e, next) => {
    // A plugin's $.turn.abort; the person's Stop reaches the call as next.signal instead.
    // The request's own tool call closes the pane once it has its answer.
    slot.holder()?.cancel()

    return next(e)
  }).catch(($, e, next) => (next.called ? undefined : next(e)))
}
