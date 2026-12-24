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
