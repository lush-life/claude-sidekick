/**
 * Whether closing the panel cancels the waiting request: the person's close
 * (Esc, the close mark) and the engine's (an unload) do; the plugin's own
 * close comes after it already answered.
 */
export function cancelsOnClose(originKind: 'plugin' | 'person' | 'unload'): boolean {
  return originKind !== 'plugin'
}
