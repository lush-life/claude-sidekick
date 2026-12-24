const SAFE_VALUE = /^[A-Za-z0-9_\-.\/+=:@%,~]+$/
const CONTROL = /\p{Cc}/u
/** What a shell or dotenv-expand would still read inside double quotes. */
const LIVE_IN_DOUBLE_QUOTES = /["\\$`]/
const QUOTES = new Set(['"', "'", '`'])

export type FormatResult = { ok: true; text: string } | { ok: false; error: string }

export type UpsertResult =
  | { ok: true; content: string; existed: boolean }
  | { ok: false; error: string }

type Line = { text: string; eol: string }

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Matches a `KEY=` line, capturing its indent and any `export `. */
function keyLine(key: string): RegExp {
  return new RegExp(`^(\\s*)(export\\s+)?${escapeRegExp(key)}\\s*=`)
}

/**
 * Writes a value so that shells (`source .env`), dotenv and python-dotenv all
 * read it back unchanged, or says why it cannot. Errors never echo the value.
 */
export function formatEnvValue(value: string): FormatResult {
  if (CONTROL.test(value)) {
    return {
      ok: false,
      error: 'the value contains line breaks or control characters, which a .env file cannot hold reliably; use another store',
    }
  }
  if (SAFE_VALUE.test(value)) {
    return { ok: true, text: value }
  }
  if (!value.includes("'")) {
    return { ok: true, text: `'${value}'` }
  }
  if (LIVE_IN_DOUBLE_QUOTES.test(value)) {
    return {
      ok: false,
      error: 'the value mixes a single quote with " \\ $ or `, which .env loaders read differently; use another store',
    }
  }

  return { ok: true, text: `"${value}"` }
}

/** Splits text into lines, each keeping its own terminator. */
function splitLines(content: string): Line[] {
  const parts = content.split(/(\r?\n)/)
  const lines: Line[] = []
  for (let i = 0; i < parts.length; i += 2) {
    lines.push({ text: parts[i] ?? '', eol: parts[i + 1] ?? '' })
  }
  if (lines.length > 1 && lines[lines.length - 1]?.text === '') {
    lines.pop()
  }

  return lines
}

/** Index just past the closing `quote` in `text` from `from`, or -1. */
function closingQuote(text: string, quote: string, from: number): number {
  for (let i = from; i < text.length; i += 1) {
    if (quote === '"' && text[i] === '\\') {
      i += 1
    } else if (text[i] === quote) {
      return i + 1
    }
  }

  return -1
}

/**
 * The index of the last line of the assignment starting at `lines[start]`,
 * whose value begins after `valueAt`; -1 when its quote never closes.
 */
function assignmentEnd(lines: Line[], start: number, valueAt: number): number {
  const first = lines[start]?.text ?? ''
  const rest = first.slice(valueAt).trimStart()
  const quote = rest[0]
  if (quote === undefined || !QUOTES.has(quote)) {
    return start
  }
  if (closingQuote(rest, quote, 1) !== -1) {
    return start
  }
  for (let j = start + 1; j < lines.length; j += 1) {
    if (closingQuote(lines[j]?.text ?? '', quote, 0) !== -1) {
      return j
    }
  }

  return -1
}

/**
 * The number of the first line of `content` that is no assignment, comment or
 * blank line, or null. A base64 or base32 token may end in `=` signs and so
 * look like an assignment: a value of nothing but `=` signs is foreign, and so
 * is an empty value unless its key is UPPER_CASE.
 */
export function firstForeignLine(content: string): number | null {
  const lines = splitLines(content)
  for (let i = 0; i < lines.length; i += 1) {
    const text = lines[i]?.text ?? ''
    if (/^\s*(#|$)/.test(text)) {
      continue
    }
    const match = /^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/.exec(text)
    if (match === null) {
      return i + 1
    }
    const rest = text.slice(match[0].length).trim()
    if (/^=+$/.test(rest) || (rest === '' && !/^[A-Z_][A-Z0-9_]*$/.test(match[1] ?? ''))) {
      return i + 1
    }
    const end = assignmentEnd(lines, i, match[0].length)
    if (end === -1) {
      return i + 1
    }
    i = end
  }

  return null
}

/** True when a line of `content` sets `key`. */
export function hasEnvKey(content: string, key: string): boolean {
  const pattern = keyLine(key)

  return splitLines(content).some(line => pattern.test(line.text))
}

/**
 * Sets `key` in a .env file's content: every assignment of it (a quoted
 * value over several lines included) is replaced in place, indent and
 * `export` kept, else a line is appended. `null` content is a new file.
 */
export function upsertEnv(content: string | null, key: string, value: string): UpsertResult {
  const formatted = formatEnvValue(value)
  if (!formatted.ok) {
    return formatted
  }
  const assignment = `${key}=${formatted.text}`
  if (content === null || content === '') {
    return { ok: true, content: `${assignment}\n`, existed: false }
  }

  const pattern = keyLine(key)
  const lines = splitLines(content)
  const out: Line[] = []
  let existed = false
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] as Line
    const match = pattern.exec(line.text)
    if (match === null) {
      out.push(line)
      continue
    }
    const end = assignmentEnd(lines, i, match[0].length)
    if (end === -1) {
      return {
        ok: false,
        error: `line ${i + 1} sets ${key} to a quoted value that is never closed (unterminated); fix the file by hand first`,
      }
    }
    existed = true
    out.push({
      text: `${match[1] ?? ''}${match[2] ?? ''}${assignment}`,
      eol: lines[end]?.eol ?? '',
    })
    i = end
  }

  if (!existed) {
    const eols = content.match(/\r?\n/g)
    const eol = eols?.[eols.length - 1] ?? '\n'
    const last = out[out.length - 1]
    if (last !== undefined && last.eol === '') {
      last.eol = eol
    }
    out.push({ text: assignment, eol })
  }

  return { ok: true, content: out.map(line => line.text + line.eol).join(''), existed }
}
