import { expect, test } from 'claude-code/testing'

import { formatEnvValue, hasEnvKey, upsertEnv } from '../hooks/env-file'

test('creates a file', async () => {
  expect(upsertEnv(null, 'API_KEY', 'abc123')).toEqual({
    ok: true,
    content: 'API_KEY=abc123\n',
    existed: false,
  })
})

test('replaces in place, keeps other lines', async () => {
  expect(upsertEnv('A=1\n# note\nAPI_KEY=old\n', 'API_KEY', 'new')).toEqual({
    ok: true,
    content: 'A=1\n# note\nAPI_KEY=new\n',
    existed: true,
  })
})

test('keeps export', async () => {
  const r = upsertEnv('export API_KEY="old"\n', 'API_KEY', 'new')
  expect(r.ok && r.content).toBe('export API_KEY=new\n')
})

test('appends after a missing final newline', async () => {
  const r = upsertEnv('A=1', 'API_KEY', 'v')
  expect(r.ok && r.content).toBe('A=1\nAPI_KEY=v\n')
})

test('keeps CRLF', async () => {
  const r = upsertEnv('A=1\r\nB=2\r\n', 'B', 'x')
  expect(r.ok && r.content).toBe('A=1\r\nB=x\r\n')
})

test('keeps each line ending in a mixed file and finds the key on an LF line', async () => {
  const content = 'A=1\r\nAPI_KEY=old\nB=2\r\n'
  expect(hasEnvKey(content, 'API_KEY')).toBe(true)
  expect(upsertEnv(content, 'API_KEY', 'new')).toEqual({
    ok: true,
    content: 'A=1\r\nAPI_KEY=new\nB=2\r\n',
    existed: true,
  })
})

test('replaces every duplicate', async () => {
  const r = upsertEnv('API_KEY=1\nAPI_KEY=2\n', 'API_KEY', 'z')
  expect(r.ok && r.content).toBe('API_KEY=z\nAPI_KEY=z\n')
})

test('does not match a longer key', async () => {
  expect(upsertEnv('API_KEY_2=1\n', 'API_KEY', 'z')).toEqual({
    ok: true,
    content: 'API_KEY_2=1\nAPI_KEY=z\n',
    existed: false,
  })
})

test('replaces a whole multi-line quoted value', async () => {
  const content = 'A=1\nPEM="-----BEGIN\nabc\n-----END"\nB=2\n'
  const r = upsertEnv(content, 'PEM', 'x')
  expect(r.ok && r.content).toBe('A=1\nPEM=x\nB=2\n')
})

test('an escaped quote does not end a double-quoted value early', async () => {
  const r = upsertEnv('K="a\\"b"\nB=2\n', 'K', 'x')
  expect(r.ok && r.content).toBe('K=x\nB=2\n')
})

test('refuses to update an unterminated quoted value', async () => {
  const r = upsertEnv('PEM="abc\nB=2\n', 'PEM', 'x')
  expect(r.ok).toBe(false)
  expect(r.ok ? '' : r.error).toContain('unterminated')
})

test('refuses a value it cannot write unambiguously, without echoing it', async () => {
  const r = upsertEnv(null, 'K', "a'$(id)")
  expect(r.ok).toBe(false)
  expect(r.ok ? '' : r.error).not.toContain('$(id)')
})

test('hasEnvKey', async () => {
  expect(hasEnvKey('A=1\n  export API_KEY = x\n', 'API_KEY')).toBe(true)
  expect(hasEnvKey('# API_KEY=x\n', 'API_KEY')).toBe(false)
})

test('formatEnvValue writes safe values as they are', async () => {
  expect(formatEnvValue('sk-abc_123.+/=')).toEqual({ ok: true, text: 'sk-abc_123.+/=' })
})

test('formatEnvValue single-quotes values without a single quote', async () => {
  expect(formatEnvValue('has space #x $y "z" \\w')).toEqual({
    ok: true,
    text: `'has space #x $y "z" \\w'`,
  })
})

test('formatEnvValue double-quotes a single quote with nothing that expands', async () => {
  expect(formatEnvValue("it's")).toEqual({ ok: true, text: `"it's"` })
})

test('formatEnvValue refuses what no quoting keeps literal', async () => {
  for (const value of ["a'$(id)", "a'`id`", "a'${HOME}", `a"b'c`, "a\\b'c", 'a\rb', 'a\nb']) {
    expect(formatEnvValue(value).ok).toBe(false)
  }
})
