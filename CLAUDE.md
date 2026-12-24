# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A Claude Code plugin marketplace (`lush-life`) of mods: plugins whose hooks module changes Claude Code's own interface and behaviour. Each `plugins/<mod>/` is independent. There is no package.json, build step or linter; Claude Code loads the TypeScript directly.

## Commands

```sh
claude plugin validate plugins/<mod>   # what the engine will load, and what it would refuse
claude plugin test plugins/<mod>       # every *.test.ts(x) under the mod
```

The test runner takes only a mod folder: no single file, no name filter, no `test.only`. To look at one test, filter the output:

```sh
claude plugin test plugins/credential-input 2>&1 | grep -A8 '^(fail)'
```

To try a mod live, add the clone as the marketplace (`claude plugin marketplace add /path/to/claude-sidekick`), install the mod, and run `/reload-plugins` after each edit. A mod installed from GitHub runs from a versioned copy in `~/.claude/plugins/cache/`, so edits here do not affect it.

## How a mod is wired

`hooks/hooks.json` names `hooks/register.tsx`, which exports `register: Register`. It subscribes with `on(event, matcher?, handler)`; a handler gets the engine `$`, the event `e` and `next`, and passes the event on with `next(e)` unless it answers it itself. Types come from `claude-code`, the test kit from `claude-code/testing`. Claude Code generates the API types into `plugins/<mod>/.claude-plugin/types/` (git-ignored) when it loads the mod.

## credential-input

The invariant everything serves: the secret never reaches the model, transcript, tool results, toasts, plugin state or any process's argv. It lives only in `mask.real` in memory and reaches a store through stdin. Error text that may quote it goes through `cleanError` (scrub, then redact).

A `request_credential` call flows through:

1. `register.tsx` takes the single slot (`slot.ts`); a second concurrent request is denied.
2. `request.ts` validates the model's input into a `Destination` (`env`, `keychain` or a repository store from `stores-config.ts`).
3. `backends.ts` `prepare()` checks the destination and returns the warnings to show plus a `commit(secret)` closure. The env `commit` checks again, since the file may change while the panel is open.
4. The form (`form.tsx`) is drawn in a pane, or in the band above the prompt when the terminal is too narrow for one. `mask.ts` keeps the real value apart from the `*` that is drawn.
5. The slot's ticket settles once: stored, cancelled or error. A cancel during a store waits for the store's answer, so "nothing was stored" is never said of a stored value.

Things that look odd but are deliberate:

- `holdWhile` keeps an idle `cat` read in flight, because a hook times out at 40 s unless a `$` call is pending.
- Warnings appear only in the panel; the tool result does not repeat them.
- `git check-ignore` runs with config overrides so a hostile repository cannot make git run a program.

`backends.ts` reaches the engine only through the `Io` type; tests replace it with `tests/fake-io.ts`. `flow.test.tsx` covers the whole request through the hooks.

When the accepted files or stores change, keep three texts in step: the tool description in `policy.ts` (what Claude reads), the error messages in `backends.ts`, and the mod's README. The panel text is Traditional Chinese; what the model reads is English.

## tool-history

A single `register.tsx` records `tool.call`, `skill.prompt`, `agent.offer`, `agent.spawn` and `turn.complete` events and prints them for `/tool-history`. Unlike credential-input it keeps its data in `$.state` through an `atom`, whose type is declared in `types/index.d.ts`; entries are tied to the session id and capped at 500.

## Releasing

Bump `version` in the mod's `.claude-plugin/plugin.json` when its behaviour changes. A new mod also needs an entry in `.claude-plugin/marketplace.json` and a row in the root README's table.
