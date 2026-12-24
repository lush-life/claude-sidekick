# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

A marketplace of Claude Code mods; each `plugins/<mod>/` is independent. Layout, install and how to add a mod: `README.md`. What each mod does: its own README.

## Workflow

- Before every commit, run `claude plugin validate plugins/<mod>` and `claude plugin test plugins/<mod>` for each mod you changed. The test runner takes a whole mod only: no single file, name filter or `test.only`.
- Then have a subagent review the final diff before you commit, and fix the real problems it finds. This is a standing request to spawn that subagent.
- Never commit to `main`. Every change goes through a branch and a pull request.
- Bump `version` in the mod's `.claude-plugin/plugin.json` when its behaviour changes.

## credential-input

- The secret must never reach the model, transcript, tool results, toasts, plugin state or any process's argv. It lives only in memory and reaches a store through stdin; error text that may quote it goes through `cleanError`.
- When the accepted files or stores change, update these together: `TOOL_SPEC` and `POLICY` in `hooks/policy.ts`, the errors in `hooks/backends.ts` and `hooks/request.ts`, and the README.
