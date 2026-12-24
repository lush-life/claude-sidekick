import type { Messages } from './i18n'
import { pemLabel, pemToOneLine } from './pem'

/**
 * The input field shows `shown` (a `*` per character, up to MAX_STARS); the value itself is
 * `real`, which lives only in this module's memory.
 */
export type MaskState = {
  real: string
  shown: string
  /** Why the field was cleared: an edit we cannot place, or a line break inside the paste. */
  reset: null | 'edit' | 'line-break'
}

export const EMPTY_MASK: MaskState = { real: '', shown: '', reset: null }

/** More would push the lines under the field out of the panel: a private key has over 3,000 characters. */
export const MAX_STARS = 64
const SUMMARY_TAIL_MIN = 8

/**
 * The stars for `length` characters, never the run drawn before: the Input
 * shows typed text until the hook draws a different value.
 */
function stars(length: number, before: string): string {
  const count = Math.min(length, MAX_STARS)
  if (count === 0 || count !== before.length) {
    return '*'.repeat(count)
  }

  return '*'.repeat(count === 1 ? 2 : count - 1)
}

function masked(real: string, before: string): MaskState {
  return { real, shown: stars(real.length, before), reset: null }
}

/** An edit that cannot be placed: start over, drawing the field differently from `before` so the edit is not left readable. */
function unplaced(fieldValue: string, before: string): MaskState {
  return { real: '', shown: before === '' ? stars(fieldValue.length, before) : '', reset: 'edit' }
}

/**
 * Folds the field's new text into the mask. `state` is the mask last drawn,
 * whatever edits came since: the field held its `shown`, so
 * text after it was typed or pasted at the end, and a shorter run of `*` was
 * deleted from the end. Anything else is an edit we cannot place: start over.
 * Line breaks around a paste (with the blank space beside them) are dropped; one inside it would be joined into
 * a different value, so the field starts over instead. Whole PEM blocks pasted
 * into an empty field are the exception: they are kept as one line (pem.ts), and
 * any later edit but clearing the field starts over, since it would damage them.
 */
export function applyInput(state: MaskState, fieldValue: string): MaskState {
  if (fieldValue.startsWith(state.shown)) {
    // A run of blank space holding a line break at either end is copy-and-paste residue
    // (a line selected into the next one's indent), never part of a credential.
    const added = fieldValue.slice(state.shown.length).replace(/^\s*[\r\n]\s*|\s*[\r\n]\s*$/g, '')
    // With fewer stars than characters, a star here may be one drawn before the last edit and not yet redrawn.
    const isRunShort = state.real.length > state.shown.length || state.reset !== null
    if ((isRunShort && added.startsWith('*')) || (added !== '' && pemLabel(state.real) !== null)) {
      return unplaced(fieldValue, state.shown)
    }
    if (/[\r\n]/.test(added)) {
      const pem = pemToOneLine(added)
      if (pem !== null) {
        return state.real === '' ? masked(pem, state.shown) : unplaced(fieldValue, state.shown)
      }
      // Drawn as stars: a field drawn '' again would keep showing what was pasted.
      return { real: '', shown: stars(fieldValue.replace(/[\r\n]/g, '').length, state.shown), reset: 'line-break' }
    }

    return masked(state.real + added, state.shown)
  }
  if (/^\**$/.test(fieldValue) && fieldValue.length < state.shown.length) {
    if (fieldValue === '') {
      return EMPTY_MASK
    }
    if (pemLabel(state.real) !== null) {
      return unplaced(fieldValue, state.shown)
    }
    const removed = state.shown.length - fieldValue.length
    const real = state.real.slice(0, Math.max(0, state.real.length - removed))
    return real === '' ? EMPTY_MASK : { real, shown: fieldValue, reset: null }
  }

  return unplaced(fieldValue, state.shown)
}

/** The line under the field: the kind of PEM block, else the length and, once long enough, the last 4 characters. */
export function maskSummary(state: MaskState, t: Messages): string {
  if (state.reset === 'edit') {
    return t.editRefused
  }
  if (state.reset === 'line-break') {
    return t.lineBreakRefused
  }
  const length = state.real.length
  if (length === 0) {
    return ''
  }
  const label = pemLabel(state.real)
  if (label !== null) {
    return t.receivedPem(label)
  }
  if (length < SUMMARY_TAIL_MIN) {
    return t.received(length)
  }

  return t.receivedTail(length, state.real.slice(-4))
}
