import { expect, test } from 'claude-code/testing'

import { expandCommand, parseStoresConfig } from '../hooks/stores-config'

const VAULT = {
  id: 'vault',
  label: '專案加密檔',
  description: 'Encrypted file',
  command: ['./bin/secret', 'set', '{name}'],
}

function errorOf(r: ReturnType<typeof parseStoresConfig>): string {
  return r.ok ? '' : r.error
}

test('parses a valid config', async () => {
  expect(parseStoresConfig(JSON.stringify({ stores: [VAULT] }))).toEqual({
    ok: true,
    stores: [VAULT],
  })
})

test('rejects invalid JSON', async () => {
  const r = parseStoresConfig('{')
  expect(r.ok).toBe(false)
  expect(errorOf(r).startsWith('Invalid JSON')).toBe(true)
})

test('rejects a reserved id', async () => {
  const r = parseStoresConfig(JSON.stringify({ stores: [{ ...VAULT, id: 'env' }] }))
  expect(errorOf(r)).toContain('stores[0].id: "env" is reserved')
})

test('rejects duplicate ids', async () => {
  const r = parseStoresConfig(JSON.stringify({ stores: [VAULT, VAULT] }))
  expect(errorOf(r)).toContain('stores[1].id: duplicate id "vault"')
})

test('rejects an empty command', async () => {
  const r = parseStoresConfig(JSON.stringify({ stores: [{ ...VAULT, command: [] }] }))
  expect(errorOf(r)).toContain('stores[0].command')
})

test('rejects a missing stores array', async () => {
  expect(parseStoresConfig('{}').ok).toBe(false)
})

test('expandCommand replaces every {name}', async () => {
  expect(expandCommand(['x', '--key={name}', '{name}'], 'API')).toEqual([
    'x',
    '--key=API',
    'API',
  ])
})

test('rejects control and format characters in what the panel shows', async () => {
  for (const bad of [
    { ...VAULT, label: 'a\u001b[2Jb' },
    { ...VAULT, description: 'a\u202eb' },
    { ...VAULT, command: ['./bin/secret', 'set\nrm', '{name}'] },
  ]) {
    expect(parseStoresConfig(JSON.stringify({ stores: [bad] })).ok).toBe(false)
  }
})

test('caps the lengths of what the panel shows', async () => {
  expect(parseStoresConfig(JSON.stringify({ stores: [{ ...VAULT, label: 'x'.repeat(61) }] })).ok).toBe(false)
  expect(parseStoresConfig(JSON.stringify({ stores: [{ ...VAULT, description: 'x'.repeat(301) }] })).ok).toBe(false)
  expect(parseStoresConfig(JSON.stringify({ stores: [{ ...VAULT, command: ['x'.repeat(201)] }] })).ok).toBe(false)
})

test('caps the number of stores', async () => {
  const many = Array.from({ length: 11 }, (_, i) => ({ ...VAULT, id: `s${i}` }))
  expect(parseStoresConfig(JSON.stringify({ stores: many })).ok).toBe(false)
})
