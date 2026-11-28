# Agent notes

## Layout

This repository holds three kinds of asset, split by kind and then by
provenance:

```
skills/<authored|vendored>/<id>/SKILL.md
agents/<authored|vendored>/<id>.md
plugins/<authored|vendored>/<id>/
```

`agency.toml` (schema 2) lists every asset keyed by id, with the same
`<authored|vendored>` value in `source`. Vendored entries pin `repo`, `path`,
`branch` and `rev`; authored entries have only `source`. The Nix plugin
discovery scans both plugin source directories and names plugins by their
relative path (`authored/turn-timer`). `scripts/link-plugins.sh` and
`scripts/link-agents.sh` are fallback installers; `agency-manager install` is
the primary one.

## Plugin entry points

Most plugins are TUI-only: their `package.json` exports `./tui` and nothing
else. A plugin with server-side work exports `./server` as well, points `.` at
that server entry, and may share the RPC contract through `./rpc`. The host
loads `.` on the server and `./tui` in the TUI, so `terminal-title` keeps the
model call and its storage on the server while the TUI only reads the cached
title and applies it. The Nix check in `nix/checks.nix` still requires the
`./tui` export for every plugin directory.

## TUI plugin teardown

`context.data.on` / `context.data.listen` are **not** cleaned up by OpenCode when
`setup` throws (unlike slots, keymap layers and panels, which the host owns). A
plugin that throws after subscribing leaves a live generation behind. It shares
`storage.memory` with its replacement, keeps painting duplicate UI (for example
repeated `Brief:` rows) and keeps reacting to events.

Never let `setup` throw after registering anything. Create one disposer, use it
on both paths, and return it:

```ts
let stop: (() => void) | undefined;
const dispose = () => {
  stop?.();
  stop = undefined;
  // also detach renderables, clear timers, abort requests
};
try {
  stop = context.data.listen(handler);
  // remainder of setup
} catch (error) {
  dispose();
  throw error;
}
return dispose;
```

`/reload` cannot evict a generation that already leaked; the TUI must be
restarted.
