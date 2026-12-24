import { expect, test } from 'claude-code/testing'

import { keychainAddCommand } from '../hooks/keychain'
import { scrubSecret } from '../hooks/scrub'

test('keychainAddCommand quotes and escapes', async () => {
  expect(keychainAddCommand('myapp', 'API', 'pa"ss\\word')).toBe(
    'add-generic-password -U -s "myapp" -a "API" -w "pa\\"ss\\\\word"\n',
  )
})

test('keychainAddCommand keeps $ and single quotes literal', async () => {
  expect(keychainAddCommand('s', 'a', "d$x'y")).toBe(
    'add-generic-password -U -s "s" -a "a" -w "d$x\'y"\n',
  )
})

test('scrubSecret', async () => {
  expect(scrubSecret('bad value sk-9 and sk-9', 'sk-9')).toBe('bad value [hidden] and [hidden]')
  expect(scrubSecret('x', '')).toBe('x')
})
