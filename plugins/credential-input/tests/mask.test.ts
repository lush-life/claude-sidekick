import { expect, test } from 'claude-code/testing'

import { MESSAGES } from '../hooks/i18n'
import { applyInput, EMPTY_MASK, maskSummary } from '../hooks/mask'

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
  const pem = '-----BEGIN KEY-----\nMIIEabc\n-----END KEY-----\n'
  // The field is drawn as stars, never left holding the pasted text, and nothing is kept.
  expect(applyInput(EMPTY_MASK, pem)).toEqual({ real: '', shown: '*'.repeat(pem.replace(/\n/g, '').length), reset: 'line-break' })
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
