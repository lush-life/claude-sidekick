import { escapedPieces } from './pem'

/** Replaces every occurrence of `secret` in `text`, or of a line of it when it holds `\n`s as a PEM block does, with `[hidden]`. */
export function scrubSecret(text: string, secret: string): string {
  if (secret === '') {
    return text
  }

  return [secret, ...escapedPieces(secret)].reduce((out, piece) => out.split(piece).join('[hidden]'), text)
}
