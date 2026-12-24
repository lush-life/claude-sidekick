/** Quotes one argument for `security -i`, which reads \" and \\ inside double quotes. */
function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/**
 * The `security -i` line that adds or updates a generic password, sent on
 * stdin so the secret never appears in a process's arguments.
 */
export function keychainAddCommand(service: string, account: string, secret: string): string {
  return `add-generic-password -U -s ${quote(service)} -a ${quote(account)} -w ${quote(secret)}\n`
}

/**
 * `security -i` reads a line in pieces of about 4096 bytes (4097 with the line
 * break still worked on macOS 27.2): of a longer one it stores a cut value over
 * the old one and runs the rest as further commands.
 */
const MAX_LINE_BYTES = 4095

/** Whether `security -i` reads this command as one line. */
export function fitsSecurityLine(command: string): boolean {
  return new TextEncoder().encode(command).length <= MAX_LINE_BYTES
}
