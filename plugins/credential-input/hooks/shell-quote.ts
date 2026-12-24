const PLAIN = /^[A-Za-z0-9_\-.\/=:@%+,]+$/

/** One argument as a POSIX shell reads it literally. */
export function shellQuote(arg: string): string {
  return PLAIN.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`
}
