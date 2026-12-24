# credential-input

Paste credentials into Claude Code instead of a terminal.

When Claude needs an API key, token or password from you, it usually tells you to switch to a terminal and run a command, or worse, asks you to paste the secret into the chat. With this mod Claude calls its `request_credential` tool instead: Claude Code shows an input with the credential's name, where it will be stored and what it is for, you paste the value and press Enter, and the mod stores it. Claude only gets back where it was stored, never the value.

```
╭─ Credential ────────────────────────────────────╮
│ Claude 需要一個 credential                       │
│ OPENAI_API_KEY  →  .env                         │
│ /Users/you/projects/myapp/.env                  │
│ 用途：呼叫 OpenAI API                             │
│ ⚠ 這個檔案沒被 .gitignore 排除                     │
│ 值  [ *************************************** ] │
│     已收到 51 字元，結尾 …x9Qa                     │
│                         Enter 儲存 · Esc 取消    │
╰─────────────────────────────────────────────────╯
```

The interface text is in Traditional Chinese: 用途 is the purpose, 值 the value, 已收到 51 字元，結尾 …x9Qa says 51 characters were received ending in `x9Qa`, so you can check the paste without seeing it.

## Install

```
/plugin install credential-input --marketplace lush-life/claude-sidekick
```

See the [repository README](../../README.md) for other ways to install and update.

**Requirements:** Claude Code with mod support (tested on 2.1.352). The Keychain store needs macOS; `.env` and repository stores work anywhere.

## How it works

You don't need to name the tool. The mod adds a short section to Claude's system prompt: when you need to create or update a credential, call `request_credential`; never ask for a secret in the chat; never tell you to store it with a terminal command unless the input cannot be shown; never read a stored value back. A request like "set up my OpenAI API key for this project" is enough.

Claude picks the name, the store and the location; you only paste and press Enter. Where the input goes:

- **Terminal 144 columns or wider, or the desktop app:** a pane beside the conversation, focused for you.
- **Narrower terminal:** Claude Code only places a pane a plugin opens by itself from 144 columns, so the same form appears in the band above the prompt, with a toast. Press `ctrl+x` `tab` to move into it, paste, press Enter, or press 取消 (cancel).
- **No Claude Code interface** (headless runs, chats in other apps): the tool reports that it cannot show the input, and Claude falls back to giving you a one-line terminal command.

Esc (in the pane), 取消 (in the band) or stopping the turn cancels; nothing is stored, and Claude is told so.

## Where values go

| `store` | Where | Notes |
|---|---|---|
| `keychain` | macOS Keychain generic password; Claude chooses `service` and `account` | Written through `security -i` on stdin, then read back to verify. Claude gets back a `security find-generic-password … -w` line your code can use |
| `env` | A `.env` file inside the project (default `<project root>/.env`; Claude may pick another, such as `.env.local`; only `.env`, `.env.<suffix>`, `<name>.env`, `.secret` and `<name>.secret` names are accepted; every file is written as `KEY=value` lines) | Updates the key in place or appends it; a new file is created `0600`; an existing file keeps its mode. An existing `.secret` file that holds anything but `KEY=value` lines, comments and blank lines, such as a bare token, is refused and left unchanged |
| any other id | A command your repository declares | The value goes to the command's stdin |

The panel warns before it overwrites an existing value (⚠ 已存在，將覆寫) and when the file is not git-ignored (⚠ 這個檔案沒被 .gitignore 排除) or git cannot tell (⚠ 無法確認這個檔案是否被 .gitignore 排除).

### Repository stores

If your project keeps secrets somewhere else, such as an encrypted file managed by its own CLI, declare it in `.claude/credential-stores.json`. The file holds no secrets and is safe to commit:

```json
{
  "stores": [
    {
      "id": "vault",
      "label": "Project secrets file",
      "description": "Encrypted secrets file read by ./bin/secret get <name>",
      "command": ["./bin/secret", "set", "{name}"]
    }
  ]
}
```

- `id`: what Claude passes as `store`; lowercase letters, digits, `-` and `_`, up to 32 characters. `keychain` and `env` are reserved.
- `label`, `description`: shown to Claude as data so it can choose a store, and the label is shown in the panel.
- `command`: the argv to run, without a shell. `{name}` is replaced by the credential name. It runs in the project root with the value on stdin (no trailing newline) and must exit `0` on success; it may take up to 60 seconds.

At most 10 stores. In the panel a repository store is always headlined `repo 指令「<id>」` ("repository command"), whatever its label says, and the full command it will run is shown as a warning before you press Enter.

## Security

- The value never reaches the model, the transcript, tool results, toasts, the plugin's stored state or any process's arguments. It lives in the mod's memory until it is stored or cancelled, and reaches a store only through stdin.
- Error messages are scrubbed of the value before Claude sees them.
- `.env` writes stay inside the project: the path is resolved, symbolic links are refused, and the file is replaced by renaming an owner-only temporary file in the same folder.
- Nothing is stored until you press Enter, and nothing is overwritten without a warning.
- Repository store labels and descriptions reach Claude only as quoted data, marked as written by the repository rather than instructions.

## Known limits

- **One frame of the paste is visible.** Claude Code's `Input` draws what you paste before the mod can redraw it as `*`, so the first frame after a paste shows the pasted text (its first line). The input has no masking option.
- **Single-line values only.** Line breaks (and blank space next to them) at either end of a paste are dropped. A paste with a line break inside it, such as a PEM key, is refused: the field shows `*` and a warning, and Enter clears it without storing anything.
- **`.env` refuses some values:** ones with control characters, and ones that mix `'` with `"`, `\`, `$` or a backtick, because shells and dotenv libraries would read them differently. Use the Keychain or a repository store for those.
- **The `.secret` content check can be fooled.** A file whose whole content looks like `KEY=value` lines or comments is taken as such: an all-caps token ending in one `=`, an Azure connection string, a password starting with `#`. Check the file named in the panel before you press Enter. Conversely, keys with `-` or `.` and an empty value for a key that is not UPPER_CASE are refused.
- **Keychain values with non-ASCII characters** are stored correctly, but `security` reads them back as hex, so the verification step reports a failure.
- **Other installed mods** can hook what is typed into Claude Code and what a process receives on stdin, so they could see the value. Install only mods you trust.
- **Claude can still read a stored value** if it chooses to (for example by opening `.env`). The system prompt tells it not to.

## Tested

On macOS with Claude Code 2.1.352, in a 139-column terminal (band) and inside an embedding chat app (falls back to a terminal command): `.env` (mode `0600`), Keychain with `"`, `$`, `'` and `\` in the value, a repository store, overwrite warnings, cancel and stop, multi-line refusal, a wait of over a minute before pasting, and a `--debug` session whose debug log and transcript did not contain the value.

## Developing

```sh
claude plugin validate plugins/credential-input
claude plugin test plugins/credential-input
```

`hooks/register.tsx` wires the tool, the system prompt section and the input; the stores live in `hooks/backends.ts`, with pure helpers beside it (`env-file.ts`, `keychain.ts`, `mask.ts`, `request.ts`, `stores-config.ts`, `slot.ts`).
