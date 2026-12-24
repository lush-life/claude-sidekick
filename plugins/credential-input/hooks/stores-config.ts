/** A store a repository declares in `.claude/credential-stores.json`. */
export type CustomStore = {
  id: string
  label: string
  description: string
  command: string[]
}

export type StoresConfigResult =
  | { ok: true; stores: CustomStore[] }
  | { ok: false; error: string }

const ID = /^[a-z0-9][a-z0-9_-]{0,31}$/
const RESERVED = new Set(['keychain', 'env'])
/** Line breaks, control and format characters: nothing that could redraw the panel. */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u
const MAX_LABEL = 60
const MAX_DESCRIPTION = 300
const MAX_ARG = 200
const MAX_ARGS = 20
const MAX_STORES = 10

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== ''
}

/** A non-empty, single-line, printable string of at most `max` characters. */
function isShowable(value: unknown, max: number): value is string {
  return isNonEmptyString(value) && value.length <= max && !CONTROL.test(value)
}

function parseStore(
  raw: unknown,
  at: string,
  seen: Set<string>,
): { ok: true; store: CustomStore } | { ok: false; error: string } {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: `${at}: must be an object` }
  }
  const { id, label, description, command } = raw as Record<string, unknown>

  if (typeof id !== 'string' || !ID.test(id)) {
    return { ok: false, error: `${at}.id: must match ${ID.source}` }
  }
  if (RESERVED.has(id)) {
    return { ok: false, error: `${at}.id: "${id}" is reserved` }
  }
  if (seen.has(id)) {
    return { ok: false, error: `${at}.id: duplicate id "${id}"` }
  }
  if (!isShowable(label, MAX_LABEL)) {
    return { ok: false, error: `${at}.label: must be one printable line of at most ${MAX_LABEL} characters` }
  }
  if (!isShowable(description, MAX_DESCRIPTION)) {
    return {
      ok: false,
      error: `${at}.description: must be one printable line of at most ${MAX_DESCRIPTION} characters`,
    }
  }
  if (
    !Array.isArray(command) ||
    command.length === 0 ||
    command.length > MAX_ARGS ||
    !command.every(arg => isShowable(arg, MAX_ARG))
  ) {
    return {
      ok: false,
      error: `${at}.command: must be 1 to ${MAX_ARGS} printable arguments of at most ${MAX_ARG} characters`,
    }
  }

  return { ok: true, store: { id, label, description, command: [...command] } }
}

/** Parses the text of `.claude/credential-stores.json`. */
export function parseStoresConfig(text: string): StoresConfigResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${(err as Error).message}` }
  }

  const stores = (parsed as { stores?: unknown } | null)?.stores
  if (!Array.isArray(stores)) {
    return { ok: false, error: 'stores: must be an array' }
  }
  if (stores.length > MAX_STORES) {
    return { ok: false, error: `stores: at most ${MAX_STORES} stores` }
  }

  const seen = new Set<string>()
  const out: CustomStore[] = []
  for (const [i, raw] of stores.entries()) {
    const one = parseStore(raw, `stores[${i}]`, seen)
    if (!one.ok) {
      return one
    }
    seen.add(one.store.id)
    out.push(one.store)
  }

  return { ok: true, stores: out }
}

/** Replaces every `{name}` in each argument with `name`. */
export function expandCommand(command: readonly string[], name: string): string[] {
  return command.map(arg => arg.split('{name}').join(name))
}
