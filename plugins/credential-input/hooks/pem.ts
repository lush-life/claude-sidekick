const BEGIN = /^-----BEGIN ([A-Z0-9][A-Z0-9 ]*)-----$/
/** Base64 (PGP's `=` checksum line included), or a blank line. */
const BODY = /^[A-Za-z0-9+/=]*$/
/** A `Name: value` header, such as `Proc-Type: 4,ENCRYPTED`; no backslash, which could read as `\n`. */
const HEADER = /^[A-Za-z][\w-]*:( [\x20-\x5b\x5d-\x7e]*)?$/
/** Shorter pieces of a key say little, and hiding them would garble the text around them. */
const PIECE_MIN = 8

/** The label of the last block when `lines` are whole PEM blocks and nothing else, or null. */
function lastLabel(lines: string[]): string | null {
  let last: string | null = null
  let open: string | null = null
  let hasBody = false
  for (const line of lines) {
    if (open === null) {
      const label = BEGIN.exec(line)?.[1]
      if (label !== undefined) {
        open = label
        hasBody = false
      } else if (line !== '') {
        return null
      }
    } else if (line === `-----END ${open}-----`) {
      if (!hasBody) return null
      last = open
      open = null
    } else if (BODY.test(line)) {
      hasBody ||= line !== ''
    } else if (!HEADER.test(line)) {
      return null
    }
  }

  return open === null ? last : null
}

/**
 * Whole PEM blocks as one line, each line break written as the two characters
 * `\n`, or null when `text` is anything else. It ends in one, as a PEM file
 * does: OpenSSH refuses a key without it. Blank space around a line is dropped.
 */
export function pemToOneLine(text: string): string | null {
  const lines = text.trim().split(/\r\n|\r|\n/).map(line => line.trim())

  return lastLabel(lines) === null ? null : lines.map(line => `${line}\\n`).join('')
}

/** What a one-line PEM value holds, such as `RSA PRIVATE KEY`; null for any other value. */
export function pemLabel(value: string): string | null {
  return /[\r\n]/.test(value) ? null : lastLabel(value.split('\\n'))
}

/**
 * The other forms a value with `\n` in it may be printed in: with real line breaks,
 * or a line of it alone. A damaged PEM block counts: a store is likely to complain of one.
 */
export function escapedPieces(value: string): string[] {
  if (!value.includes('\\n')) {
    return []
  }
  const lines = value.split('\\n')

  return [lines.join('\n').trim(), ...lines.filter(line => line.length >= PIECE_MIN && !line.startsWith('-----'))]
}
