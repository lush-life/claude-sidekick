# claude-sidekick

Mods for [Claude Code](https://claude.com/claude-code): plugins that change Claude Code's own interface and behaviour, such as panels, prompt bands and tools Claude can call. This repository is a plugin marketplace; install the whole set once, then pick the mods you want.

## Mods

| Mod | What it does |
|---|---|
| [credential-input](plugins/credential-input/) | When Claude needs an API key, token or password, it opens an input inside Claude Code. You paste the value and press Enter; it goes to the macOS Keychain, a `.env` file or a store your repository defines, and Claude never sees it. |
| [tool-history](plugins/tool-history/) | `/tool-history` lists the skills, MCP tools and subagents the agent actually used in this session, with timing, source and failures, so a capability that never loaded is easy to spot. |

## Install

At the prompt of a terminal Claude Code session:

```
/plugin install credential-input --marketplace lush-life/claude-sidekick
```

Answer `y` to add the marketplace, then pick a scope (`user` makes the mod available in every project). Use the same line with `tool-history` for the other mod; once the marketplace is added, `/plugin install <mod>@lush-life` is enough.

Or from a shell:

```sh
claude plugin marketplace add lush-life/claude-sidekick
claude plugin install credential-input@lush-life
claude plugin install tool-history@lush-life
```

In the desktop app, where `/plugin` does not run: click + next to the prompt box, then Plugins, Add marketplace with `lush-life/claude-sidekick`, then Add plugin.

To update later, run `claude plugin marketplace update lush-life` and restart the session or run `/reload-plugins`. `claude plugin disable credential-input@lush-life` turns a mod off.

**Requirements:** a Claude Code build with mod support (these were built and tested on 2.1.352). Each mod's README lists what else it needs.

## Repository layout

```
.claude-plugin/marketplace.json   the marketplace: one entry per mod
plugins/<mod>/
  .claude-plugin/plugin.json      the mod's manifest (name, version, description)
  hooks/hooks.json                points at the hooks module
  hooks/register.tsx              the hooks module and the code it imports
  *.test.ts(x)                    tests run by `claude plugin test` (in tests/ or beside the hooks)
  types/index.d.ts                optional: the values the mod keeps in $.state
  README.md                       what the mod does and how to use it
```

## Adding a mod

1. Create `plugins/<name>/` with `.claude-plugin/plugin.json` (`{ "name": "<name>", "version": "0.1.0", "description": "…" }`), `hooks/hooks.json` (`{ "modules": ["./register.tsx"] }`) and `hooks/register.tsx`.
2. Add an entry to `.claude-plugin/marketplace.json`: `{ "name": "<name>", "source": "./plugins/<name>", "description": "…" }`.
3. Write `plugins/<name>/README.md` and add a row to the table above.

## Developing

Point Claude Code at your clone, so it reads the mods straight from your working tree:

```sh
claude plugin marketplace add /path/to/claude-sidekick
claude plugin install <mod>@lush-life
```

After an edit, run `/reload-plugins` in a session; no reinstall is needed.

```sh
claude plugin validate plugins/<mod>   # what the engine will load, and what it would refuse
claude plugin test plugins/<mod>       # the mod's tests
```

Claude Code writes the API types for a loaded mod to `plugins/<mod>/.claude-plugin/types/` (git-ignored).

## License

[MIT](LICENSE)
