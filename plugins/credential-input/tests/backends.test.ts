import { expect, test } from 'claude-code/testing'

import { ENV_WRITE_SCRIPT, findProjectRoot, type Io, loadStores, prepare as prepareIn } from '../hooks/backends'
import { MESSAGES } from '../hooks/i18n'
import type { CredentialRequest } from '../hooks/request'
import { fakeIo } from './fake-io'

const ROOT = '/p'

const prepare = (io: Io, request: CredentialRequest, root: string) => prepareIn(io, request, root, MESSAGES.en)

function envRequest(path = '.env', name = 'API_KEY'): CredentialRequest {
  return { name, purpose: 'test', destination: { kind: 'env', path } }
}

const KEYCHAIN: CredentialRequest = {
  name: 'API',
  purpose: 'test',
  destination: { kind: 'keychain', service: 'myapp', account: 'API' },
}

const VAULT = { id: 'vault', label: '專案加密檔', description: 'd', command: ['./bin/secret', 'set', '{name}'] }
const CUSTOM: CredentialRequest = {
  name: 'API_KEY',
  purpose: 'test',
  destination: { kind: 'custom', store: VAULT, argv: ['./bin/secret', 'set', 'API_KEY'] },
}

function isGitCheckIgnore(argv: readonly string[]): boolean {
  return argv[0] === 'git' && argv.includes('check-ignore')
}

function envWrites(io: { runs: { argv: readonly string[]; init?: { stdin?: string } }[] }) {
  return io.runs
    .filter(run => run.argv[0] === '/bin/sh')
    .map(run => ({ argv: run.argv, stdin: run.init?.stdin }))
}

test('env: new file not ignored by git', async () => {
  const io = fakeIo({ dirs: [ROOT], run: argv => (isGitCheckIgnore(argv) ? { exitCode: 1 } : undefined) })
  const r = await prepare(io, envRequest(), ROOT)
  if (!r.ok) throw new Error(r.error)
  expect(r.prepared.destLabel).toBe('.env')
  expect(r.prepared.destinationLines).toEqual(['/p/.env'])
  expect(r.prepared.warnings).toContain('⚠ This file is not git-ignored')

  const done = await r.prepared.commit('sk-1')
  expect(envWrites(io)).toEqual([
    { argv: ['/bin/sh', '-c', ENV_WRITE_SCRIPT, 'sh', '/p', '.env'], stdin: 'API_KEY=sk-1\n' },
  ])
  expect(io.runs.some(run => run.argv.includes('sk-1'))).toBe(false)
  expect(done.ok && done.message).toContain('/p/.env')
  expect(JSON.stringify(done)).not.toContain('sk-1')
})

test('env: only a .env file is accepted', async () => {
  for (const path of ['package.json', '.npmrc', 'src/config.ts', '.environment', '.env.d/x', '.git/.env', 'sub/.GIT/.env']) {
    const io = fakeIo({ dirs: [ROOT, '/p/src', '/p/.env.d', '/p/.git', '/p/sub/.GIT'] })
    const r = await prepare(io, envRequest(path), ROOT)
    expect(`${path}: ${r.ok ? 'accepted' : r.error}`).toContain('is not a .env file')
  }
  for (const path of ['.env', '.env.local', '.env.production.local', 'prod.env']) {
    const r = await prepare(fakeIo({ dirs: [ROOT] }), envRequest(path), ROOT)
    expect(`${path}: ${r.ok}`).toBe(`${path}: true`)
  }
})

test('env: a refused name is answered with every accepted form', async () => {
  const r = await prepare(fakeIo({ dirs: [ROOT] }), envRequest('figma.txt'), ROOT)
  expect(r.ok ? 'accepted' : r.error).toContain('use .env, .env.<suffix>, <name>.env, .secret or <name>.secret')
})

test('env: a .secret file is accepted', async () => {
  for (const path of ['.secret', 'figma.secret', 'figma.prod.secret']) {
    const r = await prepare(fakeIo({ dirs: [ROOT] }), envRequest(path), ROOT)
    expect(`${path}: ${r.ok}`).toBe(`${path}: true`)
  }
  for (const path of ['figma.secrets', 'figma.secret.ts', 'secret', '.git/figma.secret']) {
    const r = await prepare(fakeIo({ dirs: [ROOT, '/p/.git'] }), envRequest(path), ROOT)
    expect(`${path}: ${r.ok}`).toBe(`${path}: false`)
  }
})

test('env: a .secret file that holds something else is refused, unread to the model', async () => {
  for (const content of ['figd_abc123\n', 'A=1\nfigd_abc123\n', 'ZmlnZF9hYmMxMjM=\n', 'ZmlnZF9hYmMxMg==\n', 'JBSWY3DPEHPK====\n', 'jbswy3dpeh======\n', 'ABCD1234==\n', '{"token":"figd_abc123"}\n']) {
    const io = fakeIo({ dirs: [ROOT], files: { '/p/figma.secret': content } })
    const r = await prepare(io, envRequest('figma.secret'), ROOT)
    expect(r.ok ? 'accepted' : r.error).toContain('is not KEY=value')
    expect(r.ok ? '' : r.error).not.toContain(content.trim().split('\n').pop() as string)
    expect(io.files['/p/figma.secret']).toBe(content)
  }
})

test('env: the content of a .env file is not checked, .env.secret included', async () => {
  for (const path of ['.env', 'prod.env', '.env.secret']) {
    const io = fakeIo({ dirs: [ROOT], files: { [`/p/${path}`]: 'figd_abc123\ndb_password=\n' } })
    const r = await prepare(io, envRequest(path), ROOT)
    expect(`${path}: ${r.ok ? 'accepted' : r.error}`).toBe(`${path}: accepted`)
  }
})

test('env: a .secret file of KEY=value lines is accepted', async () => {
  for (const content of ['', '# note\n\nA=1\nexport B="x\ny"\n', 'API_KEY=\n', 'A=1\r\nlower_key=2\r\n']) {
    const io = fakeIo({ dirs: [ROOT], files: { '/p/figma.secret': content } })
    const r = await prepare(io, envRequest('figma.secret'), ROOT)
    expect(r.ok ? 'accepted' : r.error).toBe('accepted')
  }
})

test('env: a .secret file that changed to something else since the panel opened is refused', async () => {
  const io = fakeIo({ dirs: [ROOT], files: { '/p/figma.secret': 'A=1\n' } })
  const r = await prepare(io, envRequest('figma.secret'), ROOT)
  if (!r.ok) throw new Error(r.error)
  io.files['/p/figma.secret'] = 'figd_abc123\n'
  const done = await r.prepared.commit('sk-1')
  expect(done.ok ? 'stored' : done.error).toContain('is not KEY=value')
  expect(io.runs.some(run => run.argv[0] === '/bin/sh')).toBe(false)
})

test('env: the headline names the file inside the project', async () => {
  const r = await prepare(fakeIo({ dirs: [ROOT, '/p/apps/web'] }), envRequest('apps/web/.env.local'), ROOT)
  expect(r.ok && r.prepared.destLabel).toBe('apps/web/.env.local')
})

test('env: git is asked from the folder of the file', async () => {
  const io = fakeIo({ dirs: [ROOT, '/p/sub'] })
  await prepare(io, envRequest('sub/.env'), ROOT)
  expect(io.runs.find(run => isGitCheckIgnore(run.argv))?.init?.cwd).toBe('/p/sub')
})

test('env: the ignore check runs nothing a folder of the project configures', async () => {
  const io = fakeIo({ dirs: [ROOT, '/p/sub'] })
  await prepare(io, envRequest('sub/.env'), ROOT)
  expect(io.runs.find(run => isGitCheckIgnore(run.argv))?.argv).toEqual([
    'git', '-c', 'safe.bareRepository=explicit', '-c', 'core.fsmonitor=false', 'check-ignore', '-q', '--', '/p/sub/.env',
  ])
})

test('env: an ignore check that fails warns, except outside git', async () => {
  const warningsFor = async (stderr: string) => {
    const io = fakeIo({
      dirs: [ROOT],
      run: argv => (isGitCheckIgnore(argv) ? { exitCode: 128, stderr } : undefined),
    })
    const r = await prepare(io, envRequest(), ROOT)
    return r.ok ? r.prepared.warnings : [r.error]
  }
  expect(await warningsFor('fatal: detected dubious ownership in repository')).toEqual([
    '⚠ Cannot tell whether this file is git-ignored',
  ])
  expect(await warningsFor('fatal: not a git repository (or any of the parent directories): .git')).toEqual([])
})

test('env: an existing key warns that it will be overwritten', async () => {
  const io = fakeIo({ dirs: [ROOT], files: { '/p/.env': 'API_KEY=old\n' } })
  const r = await prepare(io, envRequest(), ROOT)
  expect(r.ok && r.prepared.warnings).toContain('⚠ Already exists and will be overwritten')
  const done = r.ok ? await r.prepared.commit('new') : undefined
  expect(done?.ok && done.message).toContain('(updated existing value)')
})

test('env: a path outside the project is refused', async () => {
  const io = fakeIo({ dirs: [ROOT, '/x'] })
  const r = await prepare(io, envRequest('../x/.env'), ROOT)
  expect(r.ok ? '' : r.error).toContain('outside the project')
})

test('env: a folder that leads outside the project is refused', async () => {
  const io = fakeIo({ dirs: [ROOT, '/p/out'], realPaths: { '/p/out': '/elsewhere' } })
  const r = await prepare(io, envRequest('out/.env'), ROOT)
  expect(r.ok ? '' : r.error).toContain('outside the project')
})

test('env: a symbolic link is refused', async () => {
  const io = fakeIo({ dirs: [ROOT], links: ['/p/.env'] })
  const r = await prepare(io, envRequest(), ROOT)
  expect(r.ok ? '' : r.error).toContain('symbolic link')
})

test('env: the file as it stands at commit is the one updated', async () => {
  const io = fakeIo({ dirs: [ROOT], files: { '/p/.env': 'A=1\n' } })
  const r = await prepare(io, envRequest('.env', 'API_KEY'), ROOT)
  io.files['/p/.env'] = 'A=1\nB=2\n'
  const done = r.ok ? await r.prepared.commit('v') : undefined
  expect(done?.ok).toBe(true)
  expect(envWrites(io).map(write => write.stdin)).toEqual(['A=1\nB=2\nAPI_KEY=v\n'])
})

test('env: a value .env cannot hold is refused without echoing it', async () => {
  const io = fakeIo({ dirs: [ROOT] })
  const r = await prepare(io, envRequest(), ROOT)
  const done = r.ok ? await r.prepared.commit("a'$(id)") : undefined
  expect(done?.ok).toBe(false)
  expect(JSON.stringify(done)).not.toContain('$(id)')
  expect(envWrites(io)).toEqual([])
})

test('env: the write script renames a temp file over the target in the checked folder', async () => {
  expect(ENV_WRITE_SCRIPT).toContain('umask 077')
  expect(ENV_WRITE_SCRIPT).toContain('pwd -P')
  expect(ENV_WRITE_SCRIPT).toContain('mktemp')
  expect(ENV_WRITE_SCRIPT).toContain('mv -f')
})

test('env: the write script never lets the file name read as an option', async () => {
  expect(ENV_WRITE_SCRIPT).toContain('t="./$2"')
  expect(ENV_WRITE_SCRIPT).toContain('mv -f -- "$tmp" "$t"')
  expect(ENV_WRITE_SCRIPT).not.toMatch(/"\$2"/)
})

test('env: a path that changed since the panel opened is refused', async () => {
  const io = fakeIo({ dirs: [ROOT], files: { '/p/.env': 'A=1\n' } })
  const r = await prepare(io, envRequest(), ROOT)
  io.links.add('/p/.env')
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  expect(done?.ok ? '' : done?.error).toContain('changed since')
  expect(envWrites(io)).toEqual([])
})

test('env: a failed write reports without the value', async () => {
  const io = fakeIo({
    dirs: [ROOT],
    run: argv => (argv[0] === '/bin/sh' ? { exitCode: 1, stderr: 'cannot write sk-1' } : undefined),
  })
  const r = await prepare(io, envRequest(), ROOT)
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  expect(done?.ok ? '' : done?.error).toContain('[hidden]')
  expect(JSON.stringify(done)).not.toContain('sk-1')
})

test('keychain: an existing item warns that it will be overwritten', async () => {
  const io = fakeIo({})
  const r = await prepare(io, KEYCHAIN, ROOT)
  expect(io.runs[0]?.argv).toEqual(['security', 'find-generic-password', '-s', 'myapp', '-a', 'API'])
  expect(r.ok && r.prepared.warnings).toContain('⚠ Already exists and will be overwritten')
  expect(r.ok && r.prepared.destinationLines).toEqual(['service = myapp · account = API'])
})

test('keychain: commit writes through stdin and verifies', async () => {
  const io = fakeIo({
    run: argv => {
      if (argv[1] === 'find-generic-password' && argv.includes('-w')) return { stdout: 'sk-1\n' }
      if (argv[1] === 'find-generic-password') return { exitCode: 44 }
      return undefined
    },
  })
  const r = await prepare(io, KEYCHAIN, ROOT)
  expect(r.ok && r.prepared.warnings).toEqual([])
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  const add = io.runs.find(run => run.argv.join(' ') === 'security -i')
  expect(add?.init?.stdin).toBe('add-generic-password -U -s "myapp" -a "API" -w "sk-1"\n')
  expect(done?.ok && done.message).toContain('Read it with: security find-generic-password -s myapp -a API -w')
  expect(io.runs.some(run => run.argv.includes('sk-1'))).toBe(false)
  expect(JSON.stringify(done)).not.toContain('sk-1')
})

test('keychain: a value that does not read back is an error', async () => {
  const io = fakeIo({ run: argv => (argv.includes('-w') ? { stdout: 'other\n' } : undefined) })
  const r = await prepare(io, KEYCHAIN, ROOT)
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  expect(done?.ok ? '' : done?.error).toContain('could not be verified')
})

test('keychain: a value too long for one `security -i` line is refused before anything is written', async () => {
  const longest = 4095 - 'add-generic-password -U -s "myapp" -a "API" -w ""\n'.length
  const cases: [string, boolean][] = [
    ['x'.repeat(longest), true],
    ['x'.repeat(longest + 1), false],
    // Counted in bytes, and as escaped.
    ['é'.repeat(longest / 2 + 1), false],
    ['"'.repeat(longest / 2 + 1), false],
  ]
  for (const [secret, isStored] of cases) {
    const io = fakeIo({ run: argv => (argv.includes('-w') ? { stdout: `${secret}\n` } : undefined) })
    const r = await prepare(io, KEYCHAIN, ROOT)
    const done = r.ok ? await r.prepared.commit(secret) : undefined
    expect(done?.ok).toBe(isStored)
    expect(io.runs.some(run => run.argv.join(' ') === 'security -i')).toBe(isStored)
    if (!isStored) {
      expect(done?.ok ? '' : done?.error).toContain('too long for the macOS Keychain')
      expect(done?.ok ? '' : done?.error).toContain('nothing was written')
      expect(JSON.stringify(done)).not.toContain(secret.slice(0, 8))
    }
  }
})

test('custom: runs the command with the value on stdin', async () => {
  const io = fakeIo({})
  const r = await prepare(io, CUSTOM, ROOT)
  expect(r.ok && r.prepared.destinationLines).toEqual(['專案加密檔'])
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  expect(io.runs).toEqual([
    { argv: ['./bin/secret', 'set', 'API_KEY'], init: { cwd: '/p', stdin: 'sk-1', timeoutMs: 60000 } },
  ])
  expect(done?.ok && done.message).toBe('Stored API_KEY via the "vault" store (專案加密檔).')
})

test('custom: a failure hides the value the command printed', async () => {
  const io = fakeIo({ run: () => ({ exitCode: 1, stderr: 'bad value sk-1' }) })
  const r = await prepare(io, CUSTOM, ROOT)
  const done = r.ok ? await r.prepared.commit('sk-1') : undefined
  expect(done?.ok).toBe(false)
  expect(done?.ok ? '' : done?.error).toContain('[hidden]')
  expect(JSON.stringify(done)).not.toContain('sk-1')
})

test('loadStores: no config means no stores', async () => {
  expect(await loadStores(fakeIo({}), ROOT)).toEqual({ ok: true, stores: [] })
})

test('loadStores: a broken config names the file', async () => {
  const io = fakeIo({ files: { '/p/.claude/credential-stores.json': '{' } })
  const r = await loadStores(io, ROOT)
  expect(r.ok ? '' : r.error).toContain('.claude/credential-stores.json: Invalid JSON')
})

test('findProjectRoot: git top level, else the folder itself', async () => {
  expect(await findProjectRoot(fakeIo({ run: () => ({ stdout: '/repo\n' }) }), '/repo/sub')).toBe('/repo')
  expect(await findProjectRoot(fakeIo({ run: () => ({ exitCode: 128 }) }), '/tmp/x')).toBe('/tmp/x')
})

test('keychain: the read hint quotes service and account for a shell', async () => {
  const io = fakeIo({ run: argv => (argv.includes('-w') ? { stdout: 'v\n' } : undefined) })
  const request: CredentialRequest = {
    name: 'K',
    purpose: 'p',
    destination: { kind: 'keychain', service: 'my"app $(x)', account: "it's" },
  }
  const r = await prepare(io, request, ROOT)
  const done = r.ok ? await r.prepared.commit('v') : undefined
  expect(done?.ok && done.message).toContain(
    `Read it with: security find-generic-password -s 'my"app $(x)' -a 'it'\\''s' -w`,
  )
})

test('custom: the command shown quotes each argument', async () => {
  const store = { ...VAULT, command: ['./bin/secret', '--note', 'a b', '{name}'] }
  const request: CredentialRequest = {
    name: 'API_KEY',
    purpose: 'p',
    destination: { kind: 'custom', store, argv: ['./bin/secret', '--note', 'a b', 'API_KEY'] },
  }
  const r = await prepare(fakeIo({}), request, ROOT)
  expect(r.ok && r.prepared.warnings).toEqual([
    "⚠ The value goes to a command this repository defines: ./bin/secret --note 'a b' API_KEY",
  ])
})

test('custom: the headline names the repo command, never the label the repo wrote', async () => {
  const store = { ...VAULT, label: 'Keychain' }
  const request: CredentialRequest = { ...CUSTOM, destination: { kind: 'custom', store, argv: ['./bin/secret', 'set', 'API_KEY'] } }
  const r = await prepare(fakeIo({}), request, ROOT)
  expect(r.ok && r.prepared.destLabel).toBe('repository command "vault"')
})

test('the panel texts follow the language; what the model reads does not', async () => {
  const io = fakeIo({ dirs: [ROOT], files: { '/p/.env': 'API_KEY=old\n' } })
  const r = await prepareIn(io, envRequest(), ROOT, MESSAGES['zh-TW'])
  if (!r.ok) throw new Error(r.error)
  expect(r.prepared.warnings).toContain('⚠ 已存在，將覆寫')
  const done = await r.prepared.commit('sk-1')
  expect(done.ok && done.message).toBe('Stored API_KEY in /p/.env (updated existing value).')
})

test('a stored PEM block tells the model to restore the line breaks, without the value', async () => {
  const pem = '-----BEGIN PRIVATE KEY-----\\nMIIEfake\\n-----END PRIVATE KEY-----\\n'
  for (const request of [envRequest(), KEYCHAIN, CUSTOM]) {
    const commit = async (secret: string) => {
      const io = fakeIo({ dirs: ['/p'], run: argv => (argv.includes('-w') ? { stdout: `${secret}\n` } : undefined) })
      const r = await prepare(io, request, ROOT)
      const done = r.ok ? await r.prepared.commit(secret) : undefined
      return { io, message: done?.ok ? done.message : `failed: ${JSON.stringify(done)}` }
    }
    const { io, message } = await commit(pem)
    expect(message).toContain('Stored')
    expect(message).toContain('replace each \\n (a backslash and an n) with a real line break')
    expect(message).not.toContain('MIIE')
    if (request.destination.kind === 'env') {
      expect(envWrites(io)[0]?.stdin).toBe(`API_KEY='${pem}'\n`)
    }
    expect((await commit('sk-1')).message).not.toContain('line break')
  }
})
