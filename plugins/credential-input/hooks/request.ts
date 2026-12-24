import { type CustomStore, expandCommand } from './stores-config'

/** Where a credential goes. */
export type Destination =
  | { kind: 'keychain'; service: string; account: string }
  | { kind: 'env'; path: string }
  | { kind: 'custom'; store: CustomStore; argv: string[] }

/** A validated `request_credential` call. */
export type CredentialRequest = {
  name: string
  purpose: string
  destination: Destination
}

export type ParseRequestResult =
  | { ok: true; request: CredentialRequest }
  | { ok: false; error: string }

export const ENV_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/

/** A name a repo's command takes as one plain argument: no flag, path or space. */
export const CUSTOM_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/

/** Line breaks, control and format characters (ESC, NUL, bidi overrides). */
const CONTROL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u

const MAX_LENGTH = 200

/** Reads one text field: undefined when absent, an error text when malformed. */
function textField(
  input: Record<string, unknown>,
  field: string,
  isRequired: boolean,
): { value?: string; error?: string } {
  const value = input[field]
  if (value === undefined) {
    return isRequired ? { error: `${field} is required` } : {}
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return { error: `${field} must be a non-empty string` }
  }
  if (value.length > MAX_LENGTH) {
    return { error: `${field} must be at most ${MAX_LENGTH} characters` }
  }
  if (CONTROL.test(value)) {
    return { error: `${field} must not contain line breaks or control characters` }
  }

  return { value }
}

/** Validates the model's input to `request_credential`. */
export function parseRequest(
  input: Record<string, unknown>,
  stores: CustomStore[],
  platform: string | undefined,
): ParseRequestResult {
  const fields = {
    name: textField(input, 'name', true),
    purpose: textField(input, 'purpose', true),
    store: textField(input, 'store', true),
    envFile: textField(input, 'envFile', false),
    keychainService: textField(input, 'keychainService', false),
    keychainAccount: textField(input, 'keychainAccount', false),
  }
  for (const field of Object.values(fields)) {
    if (field.error !== undefined) {
      return { ok: false, error: field.error }
    }
  }

  const name = fields.name.value as string
  const purpose = fields.purpose.value as string
  const store = fields.store.value as string

  if (store === 'env') {
    if (!ENV_KEY.test(name)) {
      return {
        ok: false,
        error: `name "${name}" is not a valid .env key: use letters A-Z, digits and _, not starting with a digit`,
      }
    }

    return {
      ok: true,
      request: { name, purpose, destination: { kind: 'env', path: fields.envFile.value ?? '.env' } },
    }
  }

  if (store === 'keychain') {
    if (platform !== 'macos') {
      return { ok: false, error: 'store "keychain" is only available on macOS' }
    }
    const service = fields.keychainService.value
    if (service === undefined) {
      return { ok: false, error: 'keychainService is required for store "keychain"' }
    }

    return {
      ok: true,
      request: {
        name,
        purpose,
        destination: {
          kind: 'keychain',
          service,
          account: fields.keychainAccount.value ?? name,
        },
      },
    }
  }

  const custom = stores.find(one => one.id === store)
  if (custom === undefined) {
    const known = ['keychain', 'env', ...stores.map(one => one.id)].join(', ')

    return { ok: false, error: `unknown store "${store}"; use one of: ${known}` }
  }
  if (!CUSTOM_NAME.test(name) || name.includes('..')) {
    return {
      ok: false,
      error: `name "${name}" is not allowed for store "${store}": use letters, digits, _, . and -, not starting with - or .`,
    }
  }

  return {
    ok: true,
    request: {
      name,
      purpose,
      destination: { kind: 'custom', store: custom, argv: expandCommand(custom.command, name) },
    },
  }
}
