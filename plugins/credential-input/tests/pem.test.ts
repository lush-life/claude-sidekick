import { expect, test } from 'claude-code/testing'

import { MESSAGES } from '../hooks/i18n'
import { applyInput, EMPTY_MASK, MAX_STARS, maskSummary } from '../hooks/mask'
import { pemLabel, pemToOneLine } from '../hooks/pem'
import { scrubSecret } from '../hooks/scrub'

const PEM = '-----BEGIN RSA PRIVATE KEY-----\nMIIEfakefakefake+/\nabcdEFGH1234==\n-----END RSA PRIVATE KEY-----\n'
const ONE_LINE = '-----BEGIN RSA PRIVATE KEY-----\\nMIIEfakefakefake+/\\nabcdEFGH1234==\\n-----END RSA PRIVATE KEY-----\\n'

test('a PEM block becomes one line that gives the same block back', () => {
  expect(pemToOneLine(PEM)).toBe(ONE_LINE)
  expect(ONE_LINE.replace(/\\n/g, '\n')).toBe(PEM)
})

test('line endings, blank space around lines and a missing final line break do not matter', () => {
  expect(pemToOneLine(PEM.replace(/\n/g, '\r\n'))).toBe(ONE_LINE)
  expect(pemToOneLine(PEM.replace(/\n/g, '\r'))).toBe(ONE_LINE)
  expect(pemToOneLine(PEM.trimEnd())).toBe(ONE_LINE)
  expect(pemToOneLine(`\n${PEM.replace(/^/gm, '    ')}\n`)).toBe(ONE_LINE)
})

test('headers, the blank line after them and several blocks are kept', () => {
  const encrypted =
    '-----BEGIN RSA PRIVATE KEY-----\nProc-Type: 4,ENCRYPTED\nDEK-Info: AES-128-CBC,00FF\n\nMIIEfake\n-----END RSA PRIVATE KEY-----\n'
  expect(pemToOneLine(encrypted)?.replace(/\\n/g, '\n')).toBe(encrypted)
  const two = `-----BEGIN EC PARAMETERS-----\nBggq\n-----END EC PARAMETERS-----\n${PEM}`
  expect(pemToOneLine(two)?.replace(/\\n/g, '\n')).toBe(two)
})

test('anything but whole PEM blocks is not converted', () => {
  for (const text of [
    'one\ntwo',
    PEM.replace(/-----END.*\n/, ''),
    PEM.replace(/-----BEGIN.*\n/, ''),
    PEM.replace('END RSA', 'END EC'),
    '-----BEGIN KEY-----\n-----END KEY-----\n',
    PEM.replace('MIIE', 'MI IE'),
    PEM.replace('MIIE', 'MI\\nIE'),
    `KEY=1\n${PEM}`,
    `${PEM}KEY=1\n`,
    PEM.replace(/\n/g, ' '),
  ]) {
    expect(pemToOneLine(text)).toBe(null)
  }
})

test('pemLabel names the last block of a one-line PEM, and nothing else', () => {
  expect(pemLabel(ONE_LINE)).toBe('RSA PRIVATE KEY')
  expect(pemLabel(`-----BEGIN EC PARAMETERS-----\\nBggq\\n-----END EC PARAMETERS-----\\n${ONE_LINE}`)).toBe('RSA PRIVATE KEY')
  expect(pemLabel(`${ONE_LINE}x`)).toBe(null)
  expect(pemLabel(PEM)).toBe(null)
  expect(pemLabel('sk-1\\n2')).toBe(null)
})

test('a pasted PEM block is accepted and the panel says how it is kept', () => {
  const state = applyInput(EMPTY_MASK, PEM)
  expect(state).toEqual({ real: ONE_LINE, shown: '*'.repeat(MAX_STARS), reset: null })
  expect(maskSummary(state, MESSAGES.en)).toBe('Received a PEM block (RSA PRIVATE KEY); its line breaks are stored as \\n')
  expect(maskSummary(state, MESSAGES['zh-TW'])).toBe('已收到 PEM（RSA PRIVATE KEY），換行會存成 \\n')
})

test('a PEM block pasted after other text is refused, and accepted when pasted again', () => {
  const refused = applyInput(applyInput(EMPTY_MASK, 'sk-1'), `****${PEM}`)
  expect(refused.reset).toBe('edit')
  expect(refused.real).toBe('')
  expect(applyInput(refused, refused.shown + PEM).real).toBe(ONE_LINE)
})

test('an edit of a pasted PEM block starts over instead of keeping a damaged key', () => {
  const state = applyInput(EMPTY_MASK, PEM)
  for (const field of [`${state.shown}x`, state.shown.slice(0, -1), state.shown.slice(0, -5)]) {
    expect(applyInput(state, field)).toEqual({ real: '', shown: '', reset: 'edit' })
  }
  expect(applyInput(state, '')).toEqual(EMPTY_MASK)
  expect(applyInput(state, `${state.shown}\n`).real).toBe(ONE_LINE)
})

test('scrubSecret hides the lines of a damaged PEM block too', () => {
  for (const damaged of [`${ONE_LINE}x`, ONE_LINE.slice(0, -5)]) {
    expect(scrubSecret(`bad ${damaged.replace(/\\n/g, '\n')}`, damaged)).not.toMatch(/MIIE|abcd/)
  }
})

test('scrubSecret hides a PEM block however a command prints it', () => {
  expect(scrubSecret(`bad ${ONE_LINE}`, ONE_LINE)).toBe('bad [hidden]')
  expect(scrubSecret(`bad ${PEM}`, ONE_LINE)).not.toMatch(/MIIE|abcd/)
  expect(scrubSecret('line 2: MIIEfakefakefake+/ is bad', ONE_LINE)).toBe('line 2: [hidden] is bad')
})
