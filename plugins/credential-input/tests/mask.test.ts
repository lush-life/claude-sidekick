import { expect, test } from 'claude-code/testing'

import { MESSAGES } from '../hooks/i18n'
import { applyInput, EMPTY_MASK, MAX_STARS, type MaskState, maskSummary } from '../hooks/mask'

const s = applyInput(EMPTY_MASK, 'sk-abcdefgh1234')

test('paste into empty field', async () => {
  expect(s).toEqual({ real: 'sk-abcdefgh1234', shown: '*'.repeat(15), reset: null })
})

test('type at the end', async () => {
  expect(applyInput(s, s.shown + 'X').real).toBe('sk-abcdefgh1234X')
})

test('backspace at the end', async () => {
  expect(applyInput(s, '*'.repeat(13)).real).toBe('sk-abcdefgh12')
})

test('edit in the middle asks for a re-paste', async () => {
  expect(applyInput(s, '**a*****')).toEqual({ real: '', shown: '', reset: 'edit' })
})

test('re-paste after a reset', async () => {
  expect(applyInput({ real: '', shown: '', reset: 'edit' }, 'new')).toEqual({
    real: 'new',
    shown: '***',
    reset: null,
  })
})

test('strips CR/LF from pasted text', async () => {
  expect(applyInput(EMPTY_MASK, 'sk-abc\r\n').real).toBe('sk-abc')
  expect(applyInput(EMPTY_MASK, '\nsk-abc\n\n').real).toBe('sk-abc')
})

test('blank space next to a line break at either end of the paste is dropped too', async () => {
  expect(applyInput(EMPTY_MASK, 'sk-abc\n    ').real).toBe('sk-abc')
  expect(applyInput(EMPTY_MASK, 'sk-abc \r\n\t').real).toBe('sk-abc')
  expect(applyInput(EMPTY_MASK, '  \n  sk-abc').real).toBe('sk-abc')
  expect(applyInput(EMPTY_MASK, ' sk-abc ').real).toBe(' sk-abc ')
})

test('a line break inside the pasted text is refused, not joined', async () => {
  const lines = 'first line\nsecond line\n'
  // The field is drawn as stars, never left holding the pasted text, and nothing is kept.
  expect(applyInput(EMPTY_MASK, lines)).toEqual({ real: '', shown: '*'.repeat(lines.replace(/\n/g, '').length), reset: 'line-break' })
  expect(applyInput(s, s.shown + 'a\r\nb')).toEqual({ real: '', shown: '*'.repeat(17), reset: 'line-break' })
})

test('a paste after a line-break refusal is taken alone', async () => {
  const refused = applyInput(EMPTY_MASK, 'one\ntwo')
  const next = applyInput(refused, refused.shown + 'sk-new-1')
  expect(next).toEqual({ real: 'sk-new-1', shown: '*'.repeat(8), reset: null })
})

test('maskSummary', async () => {
  const t = MESSAGES.en
  expect(maskSummary(s, t)).toBe('Received 15 characters, ending in …1234')
  expect(maskSummary(applyInput(EMPTY_MASK, 'short'), t)).toBe('Received 5 characters')
  expect(maskSummary(applyInput(EMPTY_MASK, 'x'), t)).toBe('Received 1 character')
  expect(maskSummary(EMPTY_MASK, t)).toBe('')
  expect(maskSummary({ real: '', shown: '', reset: 'edit' }, t)).toBe(t.editRefused)
  expect(maskSummary({ real: '', shown: '', reset: 'line-break' }, t)).toBe(t.lineBreakRefused)
})

test('maskSummary in Traditional Chinese', async () => {
  const t = MESSAGES['zh-TW']
  expect(maskSummary(s, t)).toBe('已收到 15 字元，結尾 …1234')
  expect(maskSummary(applyInput(EMPTY_MASK, 'short'), t)).toBe('已收到 5 字元')
})

test('a long value draws a limited run of stars, so the lines under the field stay in view', () => {
  const long = applyInput(EMPTY_MASK, 'x'.repeat(3300))
  expect(long.real.length).toBe(3300)
  expect(long.shown).toBe('*'.repeat(MAX_STARS))
  expect(applyInput(EMPTY_MASK, 'x\n'.repeat(3300)).shown).toBe('*'.repeat(MAX_STARS))
})

test('every edit of a long value draws a different run, or the field would keep showing what was typed', () => {
  let state = applyInput(EMPTY_MASK, 'x'.repeat(100))
  for (const added of ['a', 'b', 'one\ntwo'.repeat(20), 'z'.repeat(200), 'c']) {
    const next = applyInput(state, state.shown + added)
    expect(next.shown).toMatch(/^\*+$/)
    expect(next.shown).not.toBe(state.shown)
    state = next
  }
  expect(state.real).toBe(`${'z'.repeat(200)}c`)
})

test('deleting from the end of a long value removes as many characters, and clearing the field all of them', () => {
  const long = applyInput(EMPTY_MASK, `${'x'.repeat(100)}abc`)
  const one = applyInput(long, long.shown.slice(0, -1))
  expect(one.real).toBe(`${'x'.repeat(100)}ab`)
  expect(applyInput(one, one.shown.slice(0, -2)).real).toBe('x'.repeat(100))
  expect(applyInput(long, '')).toEqual(EMPTY_MASK)
})

test('a long value never takes in a drawn star when two edits come before one redraw', () => {
  const long = applyInput(EMPTY_MASK, 'x'.repeat(100))
  const typed = applyInput(applyInput(long, `${long.shown}a`), `${long.shown}ab`)
  expect(typed).toEqual({ real: '', shown: '', reset: 'edit' })

  let state = long
  for (let left = long.shown.length - 1; left >= long.shown.length - 6; left -= 1) {
    state = applyInput(state, '*'.repeat(left))
  }
  expect(state.real.length).toBe(94)
})

test('after a reset, stars left in the field are never taken as the value', () => {
  const drawn = { real: '', shown: '', reset: 'edit' } as const
  expect(applyInput(drawn, `${'*'.repeat(64)}xy`)).toEqual({ real: '', shown: '*'.repeat(64), reset: 'edit' })
})

test('a character typed after a refused paste was deleted down to one star is redrawn', () => {
  const deleted = applyInput(applyInput(EMPTY_MASK, 'q\nw'), '*')
  expect(deleted).toEqual(EMPTY_MASK)
  expect(applyInput(deleted, 'a').shown).toBe('*')
})

test('a refused edit always draws the field anew, so nothing typed stays readable', () => {
  const drawn = { real: '', shown: '', reset: 'edit' } as const
  const refused = applyInput(drawn, '*secret-1')
  expect(refused).toEqual({ real: '', shown: '*'.repeat(9), reset: 'edit' })
  expect(applyInput(refused, `${refused.shown}*secret-1`)).toEqual({ real: '', shown: '', reset: 'edit' })
  expect(applyInput(applyInput(refused, ''), '*secret-1').real).toBe('*secret-1')
})

test('a single star is never drawn twice in a row', () => {
  let state: MaskState = { real: '', shown: '', reset: 'edit' }
  for (const added of ['*', 'a', 'b']) {
    const next = applyInput(state, state.shown + added)
    expect(next.shown).not.toBe(state.shown)
    state = next
  }
  // The refused `*` was reported; what came after it counts alone.
  expect(state.real).toBe('ab')
})
