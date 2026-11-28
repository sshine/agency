# agency

One managed repository for the three kinds of asset that an agentic workspace
installs: **skills**, **agents** and **plugins**. Everything is tracked in git,
listed in [`agency.toml`](agency.toml), and installed as symlinks by
[`agency-manager`](https://github.com/sshine/agency-manager).

- **Skills** are directories with a `SKILL.md`.
- **Agents** are single Markdown files with V2 frontmatter.
- **Plugins** are directories with a `package.json` that exports `./tui`.
  A plugin with server-side work also exports `./server`, points `.` at that
  entry, and can share an RPC contract through `./rpc`; `terminal-title` does
  this.

## Layout

Type first, provenance second. `authored/` holds assets that live here;
`vendored/` holds copies pinned from an upstream repository.

```
agency/
├── agency.toml
├── README.md
├── AGENTS.md
├── .envrc
├── .gitignore
├── bun.lock
├── flake.nix
├── flake.lock
├── justfile
├── package.json
├── tsconfig.json
├── nix/
│   ├── checks.nix
│   ├── devshell.nix
│   ├── hooks.nix
│   ├── packages.nix
│   ├── plugins.nix
│   ├── systems.nix
│   └── treefmt.nix
├── scripts/
│   ├── link-agents.sh
│   └── link-plugins.sh
├── skills/
│   ├── authored/<id>/...
│   └── vendored/<id>/...
├── agents/
│   ├── authored/<id>.md
│   └── vendored/<id>.md
└── plugins/
    ├── authored/<id>/...
    └── vendored/<id>/...
```

`agency.toml` is schema 2, sectioned by kind. The section key is the asset id;
`source` names the directory below the kind. A vendored entry also has `repo`,
`path`, `branch` and `rev`; an authored entry has only `source`. See the
[`agency-manager`](https://github.com/sshine/agency-manager) documentation for
the full registry format.

## Install

`agency-manager` is the primary installer. It reads `agency.toml` and links every
asset into its linkfarm:

```sh
agency-manager install            # skills, agents and plugins
agency-manager install --kind plugin
```

| Kind   | Linkfarm                                                    |
| ------ | ----------------------------------------------------------- |
| skill  | `~/.agents/skills/<id>`                                     |
| agent  | `${XDG_CONFIG_HOME:-$HOME/.config}/opencode/agents/<id>.md` |
| plugin | `${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/<id>`   |

`--prune` removes links whose target is gone, and install never replaces a file
or a foreign symlink.

### Fallback scripts

Without `agency-manager`, a plain checkout can link the plugins and agents
directly. These scripts are a convenience fallback; they iterate both source
directories and refuse to replace anything that is not their own symlink.

```sh
git clone git@github.com:sshine/agency.git
cd agency
./scripts/link-plugins.sh # or: just link-plugins
./scripts/link-agents.sh  # or: just link-agents
```

The plugin script symlinks every `plugins/<source>/<name>` into
`${XDG_CONFIG_HOME:-$HOME/.config}/opencode/plugins/<name>`. The agent script
symlinks every `agents/<source>/<name>.md` into
`${XDG_CONFIG_HOME:-$HOME/.config}/opencode/agents/<name>.md`. Set
`OPENCODE_PLUGINS_DIR` or `OPENCODE_AGENTS_DIR` to link somewhere else.

Remove the links again with `./scripts/link-plugins.sh --remove` (or
`just unlink-plugins`) and `./scripts/link-agents.sh --remove` (or
`just unlink-agents`).

## Plugins

| Plugin                                                  | What it does                                                          |
| ------------------------------------------------------- | --------------------------------------------------------------------- |
| [`cut-paste`](plugins/authored/cut-paste)               | Cut and paste with `ctrl+u` / `ctrl+k` / `ctrl+y` in the TUI          |
| [`turn-timer`](plugins/authored/turn-timer)             | A live timer for the current turn, plus how long it took              |
| [`turn-brief`](plugins/authored/turn-brief)             | A model-written brief per turn, plus `/brief` for the session         |
| [`terminal-title`](plugins/authored/terminal-title)     | A rolling whole-session summary in the terminal title                 |
| [`session-location`](plugins/authored/session-location) | Keeps the working directory visible on the start screen and in a turn |
| [`session-activity`](plugins/authored/session-activity) | The running turn's current action in the composer's model line        |
| [`spinner-blips`](plugins/authored/spinner-blips)       | A red Knight Rider blip that sweeps three times each way              |

## Agents

| Agent                               | What it does                                                               |
| ----------------------------------- | -------------------------------------------------------------------------- |
| [`think`](agents/authored/think.md) | Answers questions and searches the web, keeping notes in its own directory |

## Adding an asset

Every asset is registered by its section in `agency.toml` and placed under the
matching `skills/`, `agents/` or `plugins/` directory. `agency-manager new`
scaffolds one, or do it by hand:

- **Skill**: create `skills/authored/<id>/SKILL.md` with `name` and
  `description` frontmatter, then add `[skills.<id>] source = "authored"`.
- **Agent**: create `agents/authored/<id>.md` with V2 frontmatter
  (`description`, `mode`, `permissions`) and the system prompt as the body. See
  [Agents][opencode-agents]. Add `[agents.<id>] source = "authored"`.
- **Plugin**: create `plugins/authored/<id>/` with a `package.json` that exports
  `./tui`, and a `tui.ts` or `tui.tsx` beside it. See the [TUI plugin API][tui-plugin-api].
  Add `[plugins.<id>] source = "authored"`. Git-track the directory: flakes only
  see tracked files.

Vendored assets are copied in and pinned, not linked from upstream.

[opencode-agents]: https://opencode.ai/docs/agents
[tui-plugin-api]: https://opencode.ai/docs/build/plugins/cli

## Development

```sh
nix develop     # bun, just, treefmt, deadnix, oxlint, hk
just typecheck  # tsc over every plugin
just lint       # deadnix over Nix, oxlint over TypeScript
just fmt        # treefmt: nixfmt, prettier, shfmt
just check      # nix flake check
just ci         # fmt-check, lint, typecheck and check
```

The Nix side is a [dendritic flake](https://github.com/vic/import-tree): every
file under [`nix/`](nix) is a flake-parts module, discovered with `import-tree`,
so a concern lives in one file and adding one is adding a file. The plugin list
itself is discovered once in [`nix/plugins.nix`](nix/plugins.nix), which scans
`plugins/authored/` and `plugins/vendored/`, and is read by the package and check
modules. Plugins are addressed by their relative path, for example
`nix build .#"authored/turn-timer"`.

### `opencode plugin add`

OpenCode V2 can install a plugin from an npm or Git package specifier:

```sh
opencode plugin add opencode-turn-timer-plugin
```

That records the plugin in the global config and keeps it updated. It needs one
published npm package per plugin, which this repository is laid out for but does
not do yet. Until the packages are published, installing through
`agency-manager` or the symlink scripts is the shortest path.

## Compatibility

Built for OpenCode `2.3.x`'s TUI plugin API.
