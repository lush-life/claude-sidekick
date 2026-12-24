/** Replaces every occurrence of `secret` in `text` with `[hidden]`. */
export function scrubSecret(text: string, secret: string): string {
  return secret === '' ? text : text.split(secret).join('[hidden]')
}
