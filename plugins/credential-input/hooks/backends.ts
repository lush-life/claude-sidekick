import type { EngineInterface } from 'claude-code'

import { firstForeignLine, hasEnvKey, upsertEnv } from './env-file'
import type { Messages } from './i18n'
import { fitsSecurityLine, keychainAddCommand } from './keychain'
import { pemLabel } from './pem'
import { PEM_READ_NOTE } from './policy'
import type { CredentialRequest, Destination } from './request'
import { scrubSecret } from './scrub'
import { shellQuote } from './shell-quote'
import { type CustomStore, parseStoresConfig } from './stores-config'

export type IoStat = { kind: 'file' | 'dir' | 'other'; isLink: boolean; realPath?: string }
export type IoRunInit = { cwd?: string; stdin?: string; timeoutMs?: number }
export type IoRunResult = { exitCode: number; stdout: string; stderr: string }

/** What the writers need from the engine; `ioFrom($)` is the real one. */
export type Io = {
  /** null when nothing is there */
  stat: (path: string) => Promise<IoStat | null>
  /** null when the file does not exist */
  read: (path: string) => Promise<string | null>
  run: (argv: readonly string[], init?: IoRunInit) => Promise<IoRunResult>
  redact: (text: string) => Promise<string>
}

export type CommitResult = { ok: true; message: string } | { ok: false; error: string }

export type Prepared = {
  destLabel: string
  destinationLines: string[]
  warnings: string[]
  commit: (secret: string) => Promise<CommitResult>
}

export type PrepareResult = { ok: true; prepared: Prepared } | { ok: false; error: string }

export const STORES_FILE = '.claude/credential-stores.json'
/**
 * Writes stdin to "$2" inside folder "$1", run as `sh -c SCRIPT sh <folder> <name>`.
 * It refuses a folder that no longer resolves to "$1", writes an owner-only
 * temp file there and renames it over the target: a rename replaces a
 * symbolic link instead of following it, and an existing file's mode carries
 * over. The content travels on stdin, never in the arguments.
 */
export const ENV_WRITE_SCRIPT = [
  'umask 077',
  'cd "$1" || exit 4',
  '[ "$(pwd -P)" = "$1" ] || exit 4',
  't="./$2"',
  '[ -d "$t" ] && exit 3',
  'mode=600',
  'if [ -f "$t" ] && [ ! -L "$t" ]; then mode=$(stat -c %a -- "$t" 2>/dev/null || stat -f %Lp -- "$t") || exit 5; fi',
  'tmp=$(mktemp ./.credential-input.XXXXXX) || exit 5',
  "trap 'rm -f -- \"$tmp\"' EXIT",
  'cat > "$tmp" || exit 5',
  'chmod "$mode" "$tmp" || exit 5',
  'mv -f -- "$tmp" "$t" || exit 5',
  'trap - EXIT',
].join('\n')
/** `.env`, `.env.<suffix>`, `<name>.env`, `.secret` and `<name>.secret`. */
const ENV_FILE_NAME = /^(\.env(\.[\w-]+)*|[\w-][\w.-]*\.env|([\w-][\w.-]*)?\.secret)$/
/**
 * Run from the file's own folder, which a hostile repository may have shaped
 * as a bare repository whose config names a program: git must not use it.
 */
const GIT_CHECK_IGNORE = ['git', '-c', 'safe.bareRepository=explicit', '-c', 'core.fsmonitor=false', 'check-ignore', '-q', '--']
const CUSTOM_TIMEOUT_MS = 60000
const ERROR_LIMIT = 500

function isMissing(err: unknown): boolean {
  return /ENOENT/.test((err as Error)?.message ?? '')
}

/** The engine's `$` as the writers use it. */
export function ioFrom($: EngineInterface): Io {
  return {
    stat: async path => {
      try {
        return await $.fs.stat(path, { resolve: true })
      } catch (err) {
        if (isMissing(err)) return null
        throw err
      }
    },
    read: async path => {
      try {
        return await $.fs.read(path)
      } catch (err) {
        if (isMissing(err)) return null
        throw err
      }
    },
    run: async (argv, init) => {
      const { exitCode, stdout, stderr } = await $.process.run(argv, init)
      return { exitCode, stdout, stderr }
    },
    redact: text => $.session.redact(text),
  }
}

/** Folds `.` and `..` out of an absolute path, lexically. */
function normalize(path: string): string {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') out.pop()
    else out.push(part)
  }

  return `/${out.join('/')}`
}

function dirname(path: string): string {
  const cut = path.lastIndexOf('/')
  return cut <= 0 ? '/' : path.slice(0, cut)
}

function basename(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1)
}

/** An error text fit for the model: no secret, redacted, short. */
async function cleanError(io: Io, text: string, secret: string): Promise<string> {
  const redacted = await io.redact(scrubSecret(text, secret)).catch(() => '[redaction failed]')
  return scrubSecret(redacted, secret).slice(0, ERROR_LIMIT)
}

function updated(message: string, existed: boolean): string {
  return existed ? `${message} (updated existing value).` : `${message}.`
}

/** The git top level of `cwd`, else `cwd` itself. */
export async function findProjectRoot(io: Io, cwd: string): Promise<string> {
  try {
    const result = await io.run(['git', 'rev-parse', '--show-toplevel'], { cwd })
    const top = result.stdout.trim()
    return result.exitCode === 0 && top !== '' ? top : cwd
  } catch {
    return cwd
  }
}

/** The repo's declared stores; none when the file does not exist. */
export async function loadStores(
  io: Io,
  root: string,
): Promise<{ ok: true; stores: CustomStore[] } | { ok: false; error: string }> {
  const text = await io.read(`${root}/${STORES_FILE}`)
  if (text === null) {
    return { ok: true, stores: [] }
  }
  const parsed = parseStoresConfig(text)

  return parsed.ok ? parsed : { ok: false, error: `${STORES_FILE}: ${parsed.error}` }
}

/** Where the .env file lands, checked to be a regular file inside the project. */
async function placeEnvFile(
  io: Io,
  path: string,
  root: string,
): Promise<{ ok: true; real: string; label: string } | { ok: false; error: string }> {
  const rootReal = (await io.stat(root))?.realPath ?? root
  const abs = normalize(path.startsWith('/') ? path : `${root}/${path}`)
  const own = await io.stat(abs)
  let real: string
  if (own !== null) {
    if (own.isLink) {
      return { ok: false, error: `${abs} is a symbolic link; give the path of a regular file` }
    }
    if (own.kind !== 'file') {
      return { ok: false, error: `${abs} is not a regular file` }
    }
    real = own.realPath ?? abs
  } else {
    const folder = await io.stat(dirname(abs))
    if (folder === null || folder.kind !== 'dir') {
      return { ok: false, error: `the folder ${dirname(abs)} does not exist` }
    }
    real = `${(folder.realPath ?? dirname(abs)).replace(/\/$/, '')}/${basename(abs)}`
  }
  const prefix = `${rootReal.replace(/\/$/, '')}/`
  if (!real.startsWith(prefix)) {
    return { ok: false, error: `${abs} is outside the project (${rootReal})` }
  }
  const label = real.slice(prefix.length)
  // Compared in lower case: `.GIT` is the same folder on a case-insensitive disk.
  if (!ENV_FILE_NAME.test(basename(real)) || label.toLowerCase().split('/').includes('.git')) {
    return { ok: false, error: `${abs} is not a .env file; use .env, .env.<suffix>, <name>.env, .secret or <name>.secret` }
  }

  return { ok: true, real, label }
}

/**
 * Why `content` must not get a KEY=value line, or null. A .secret file often
 * holds a bare token, which an added line would break for whatever reads it.
 * `.env.secret` is a .env file.
 */
function foreignContent(real: string, content: string | null): string | null {
  const isSecretFile = real.endsWith('.secret') && !basename(real).startsWith('.env.')
  const line = content === null || !isSecretFile ? null : firstForeignLine(content)

  return line === null
    ? null
    : `line ${line} of ${real} is not KEY=value, so the file may be read as a whole; it was left unchanged. Use another file or store`
}

/** The warning for a file git may pick up; none when it is ignored or in no repository. */
async function ignoreWarning(io: Io, real: string, t: Messages): Promise<string[]> {
  const ignore = await io.run([...GIT_CHECK_IGNORE, real], { cwd: dirname(real) }).catch(() => undefined)
  if (ignore?.exitCode === 0 || /not a git repository/.test(ignore?.stderr ?? '')) {
    return []
  }

  return [ignore?.exitCode === 1 ? t.notIgnored : t.ignoreUnknown]
}

async function prepareEnv(io: Io, request: CredentialRequest, path: string, root: string, t: Messages): Promise<PrepareResult> {
  const placed = await placeEnvFile(io, path, root)
  if (!placed.ok) {
    return placed
  }
  const { real, label } = placed
  const current = await io.read(real)
  const foreign = foreignContent(real, current)
  if (foreign !== null) {
    return { ok: false, error: foreign }
  }
  const existed = current !== null && hasEnvKey(current, request.name)
  const warnings = [
    ...(await ignoreWarning(io, real, t)),
    ...(existed ? [t.overwrite] : []),
  ]

  const commit = async (secret: string): Promise<CommitResult> => {
    try {
      const again = await placeEnvFile(io, path, root)
      if (!again.ok || again.real !== real) {
        return { ok: false, error: `${real} changed since the panel opened; nothing was written. Ask again.` }
      }
      const latest = await io.read(real)
      const nowForeign = foreignContent(real, latest)
      if (nowForeign !== null) {
        return { ok: false, error: nowForeign }
      }
      const next = upsertEnv(latest, request.name, secret)
      if (!next.ok) {
        return { ok: false, error: `Could not store ${request.name} in ${real}: ${next.error}` }
      }
      const wrote = await io.run(['/bin/sh', '-c', ENV_WRITE_SCRIPT, 'sh', dirname(real), basename(real)], {
        stdin: next.content,
      })
      if (wrote.exitCode !== 0) {
        const why =
          wrote.exitCode === 3
            ? 'it is a folder'
            : wrote.exitCode === 4
              ? 'its folder changed since the panel opened'
              : wrote.stderr.trim()
        return { ok: false, error: await cleanError(io, `Could not write ${real}: ${why}`, secret) }
      }

      return { ok: true, message: updated(`Stored ${request.name} in ${real}`, next.existed) }
    } catch (err) {
      return { ok: false, error: await cleanError(io, `Could not write ${real}: ${(err as Error).message}`, secret) }
    }
  }

  return { ok: true, prepared: { destLabel: label, destinationLines: [real], warnings, commit } }
}

async function prepareKeychain(
  io: Io,
  request: CredentialRequest,
  service: string,
  account: string,
  t: Messages,
): Promise<PrepareResult> {
  const find = ['security', 'find-generic-password', '-s', service, '-a', account]
  const found = await io.run(find).catch(() => undefined)
  const existed = found?.exitCode === 0

  const commit = async (secret: string): Promise<CommitResult> => {
    const command = keychainAddCommand(service, account, secret)
    if (!fitsSecurityLine(command)) {
      return {
        ok: false,
        error: `The value for ${request.name} is too long for the macOS Keychain store (about 4,000 bytes); nothing was written. Use another store, or keep the value in a file of its own.`,
      }
    }
    try {
      const added = await io.run(['security', '-i'], { stdin: command })
      const readBack = await io.run([...find, '-w'])
      if (added.exitCode !== 0 || readBack.exitCode !== 0 || readBack.stdout.replace(/\r?\n$/, '') !== secret) {
        return {
          ok: false,
          error: `The Keychain write for ${request.name} could not be verified (service "${service}", account "${account}").`,
        }
      }
      const read = `security find-generic-password -s ${shellQuote(service)} -a ${shellQuote(account)} -w`
      const stored = updated(
        `Stored ${request.name} in the macOS Keychain (service "${service}", account "${account}")`,
        existed,
      )

      return { ok: true, message: `${stored} Read it with: ${read}` }
    } catch (err) {
      return { ok: false, error: await cleanError(io, `Keychain write failed: ${(err as Error).message}`, secret) }
    }
  }

  return {
    ok: true,
    prepared: {
      destLabel: 'Keychain',
      destinationLines: [`service = ${service} · account = ${account}`],
      warnings: existed ? [t.overwrite] : [],
      commit,
    },
  }
}

function prepareCustom(
  io: Io,
  request: CredentialRequest,
  store: CustomStore,
  argv: string[],
  root: string,
  t: Messages,
): PrepareResult {
  const commit = async (secret: string): Promise<CommitResult> => {
    try {
      const ran = await io.run(argv, { cwd: root, stdin: secret, timeoutMs: CUSTOM_TIMEOUT_MS })
      if (ran.exitCode !== 0) {
        const detail = ran.stderr.trim() || ran.stdout.trim()
        return {
          ok: false,
          error: await cleanError(io, `The "${store.id}" store command exited with ${ran.exitCode}: ${detail}`, secret),
        }
      }

      return { ok: true, message: `Stored ${request.name} via the "${store.id}" store (${store.label}).` }
    } catch (err) {
      return { ok: false, error: await cleanError(io, `The "${store.id}" store command failed: ${(err as Error).message}`, secret) }
    }
  }

  return {
    ok: true,
    prepared: {
      // The headline is fixed text: the label is the repository's, so it may pose as a built-in store.
      destLabel: t.repoCommand(store.id),
      destinationLines: [store.label],
      warnings: [t.repoCommandWarning(argv.map(shellQuote).join(' '))],
      commit,
    },
  }
}

/** Checks the destination and says, in `t`'s language, what the panel shows; nothing is written until `commit`. */
export async function prepare(io: Io, request: CredentialRequest, root: string, t: Messages): Promise<PrepareResult> {
  const result = await prepareStore(io, request, root, t)
  if (!result.ok) {
    return result
  }
  const { commit } = result.prepared

  return {
    ok: true,
    prepared: {
      ...result.prepared,
      commit: async secret => {
        const done = await commit(secret)
        return done.ok && pemLabel(secret) !== null
          ? { ok: true, message: `${done.message}\nIt is a PEM block stored on one line: ${PEM_READ_NOTE}.` }
          : done
      },
    },
  }
}

async function prepareStore(io: Io, request: CredentialRequest, root: string, t: Messages): Promise<PrepareResult> {
  const destination: Destination = request.destination
  switch (destination.kind) {
    case 'env':
      return prepareEnv(io, request, destination.path, root, t)
    case 'keychain':
      return prepareKeychain(io, request, destination.service, destination.account, t)
    case 'custom':
      return prepareCustom(io, request, destination.store, destination.argv, root, t)
  }
}
