import type { Messages } from './i18n'

/**
 * The input field shows `shown` (one `*` per character); the value itself is
 * `real`, which lives only in this module's memory.
 */
export type MaskState = {
  real: string
  shown: string
  /** Why the field was cleared: an edit we cannot place, or a line break inside the paste. */
  reset: null | 'edit' | 'line-break'
}

export const EMPTY_MASK: MaskState = { real: '', shown: '', reset: null }

const SUMMARY_TAIL_MIN = 8

function masked(real: string): MaskState {
  return { real, shown: '*'.repeat(real.length), reset: null }
}

/**
 * Folds the field's new text into the mask. The field held `state.shown`, so
 * text after it was typed or pasted at the end, and a shorter run of `*` was
 * deleted from the end. Anything else is an edit we cannot place: start over.
 * Line breaks around a paste (with the blank space beside them) are dropped; one inside it would be joined into
 * a different value, so the field starts over instead.
 */
export function applyInput(state: MaskState, fieldValue: string): MaskState {
  if (fieldValue.startsWith(state.shown)) {
    // A run of blank space holding a line break at either end is copy-and-paste residue
    // (a line selected into the next one's indent), never part of a credential.
    const added = fieldValue.slice(state.shown.length).replace(/^\s*[\r\n]\s*|\s*[\r\n]\s*$/g, '')
    if (/[\r\n]/.test(added)) {
      // Drawn as stars: a field drawn '' again keeps showing what was pasted,
      // since the Input shows typed text until the hook draws a different value.
      return { real: '', shown: '*'.repeat(fieldValue.replace(/[\r\n]/g, '').length), reset: 'line-break' }
    }

    return masked(state.real + added)
  }
  if (/^\**$/.test(fieldValue) && fieldValue.length < state.shown.length) {
    return masked(state.real.slice(0, fieldValue.length))
  }

  return { real: '', shown: '', reset: 'edit' }
}

/** The line under the field: length, and the last 4 characters once long enough. */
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
  if (length < SUMMARY_TAIL_MIN) {
    return t.received(length)
  }

  return t.receivedTail(length, state.real.slice(-4))
}
