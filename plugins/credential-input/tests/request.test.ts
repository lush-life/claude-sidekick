import { expect, test } from 'claude-code/testing'

import { parseRequest } from '../hooks/request'

const VAULT = {
  id: 'vault',
  label: '專案加密檔',
  description: 'd',
  command: ['./bin/secret', 'set', '{name}'],
}

function errorOf(r: ReturnType<typeof parseRequest>): string {
  return r.ok ? '' : r.error
}

test('env with default path', async () => {
  expect(
    parseRequest({ name: 'OPENAI_API_KEY', store: 'env', purpose: 'OpenAI' }, [], 'macos'),
  ).toEqual({
    ok: true,
    request: {
      name: 'OPENAI_API_KEY',
      purpose: 'OpenAI',
      destination: { kind: 'env', path: '.env' },
    },
  })
})

test('env with envFile', async () => {
  const r = parseRequest(
    { name: 'K', store: 'env', purpose: 'p', envFile: 'apps/api/.env' },
    [],
    'macos',
  )
  expect(r.ok && r.request.destination).toEqual({ kind: 'env', path: 'apps/api/.env' })
})

test('env rejects a bad key', async () => {
  const r = parseRequest({ name: 'my-key', store: 'env', purpose: 'p' }, [], 'macos')
  expect(errorOf(r)).toContain('A-Z')
})

test('keychain defaults account to name', async () => {
  const r = parseRequest(
    { name: 'OPENAI_API_KEY', store: 'keychain', purpose: 'p', keychainService: 'myapp' },
    [],
    'macos',
  )
  expect(r.ok && r.request.destination).toEqual({
    kind: 'keychain',
    service: 'myapp',
    account: 'OPENAI_API_KEY',
  })
})

test('keychain needs a service', async () => {
  const r = parseRequest({ name: 'K', store: 'keychain', purpose: 'p' }, [], 'macos')
  expect(errorOf(r)).toContain('keychainService')
})

test('keychain is macOS only', async () => {
  const r = parseRequest(
    { name: 'K', store: 'keychain', purpose: 'p', keychainService: 's' },
    [],
    'linux',
  )
  expect(errorOf(r)).toContain('macOS')
})

test('custom store expands the command', async () => {
  const r = parseRequest({ name: 'OPENAI_API_KEY', store: 'vault', purpose: 'p' }, [VAULT], 'macos')
  expect(r.ok && r.request.destination).toEqual({
    kind: 'custom',
    store: VAULT,
    argv: ['./bin/secret', 'set', 'OPENAI_API_KEY'],
  })
})

test('unknown store lists the known ones', async () => {
  const r = parseRequest({ name: 'K', store: 'nope', purpose: 'p' }, [VAULT], 'macos')
  expect(errorOf(r)).toContain('keychain, env, vault')
})

test('purpose is required', async () => {
  expect(parseRequest({ name: 'K', store: 'env' }, [], 'macos').ok).toBe(false)
})

test('name may not contain a newline', async () => {
  expect(
    parseRequest(
      { name: 'A\nB', store: 'keychain', purpose: 'p', keychainService: 's' },
      [],
      'macos',
    ).ok,
  ).toBe(false)
})

test('custom store rejects a name that could be read as a flag or path', async () => {
  for (const name of ['--flag', '-x', '../x', 'a/b', 'a b']) {
    const r = parseRequest({ name, store: 'vault', purpose: 'p' }, [VAULT], 'macos')
    expect(r.ok).toBe(false)
  }
})

test('custom store accepts dotted and dashed names', async () => {
  const r = parseRequest({ name: 'api.key-2', store: 'vault', purpose: 'p' }, [VAULT], 'macos')
  expect(r.ok).toBe(true)
})

test('text fields reject control and format characters', async () => {
  for (const purpose of ['a\u001b[2Jb', 'a\u0000b', 'a\u202eb', 'a\u2028b']) {
    const r = parseRequest({ name: 'K', store: 'env', purpose }, [], 'macos')
    expect(r.ok).toBe(false)
  }
})
