# Terminal title

A rolling summary of the whole [OpenCode](https://opencode.ai/) session in the
terminal title.

```text
$ tmux display -p '#{pane_title}'
Fixing the terminal title plugin
```

- When a turn ends in a root session displayed in a TUI or open in one of its
  tabs, that TUI asks the shared OpenCode server to update its summary and title.
  Several TUIs attached to the same session can request the update, but the
  server runs the model at most once per completion event. Sessions without an
  attached TUI and subagent sessions do not trigger generation.
- Only the TUI displaying that session can apply its title. A background tab
  still gets its summary; switching to it retrieves the cached title.
- The title is one line, with control characters and extra whitespace removed,
  and is capped at 60 characters by default.
- The server stores the latest title, rolling summary, and completion sequence
  in plugin storage. They survive a TUI restart or `/reload`. A model failure
  keeps the last good title and is not retried for the same completion.

Like [`turn-brief`](../turn-brief), the plugin deliberately does nothing until
you name a model. There is no default, to avoid spending money on every turn by
accident.

## Configure a model

Configure the plugin and a small, fast model in `opencode.json(c)` on the
OpenCode server. This also loads its TUI part into connected clients. If you
used the earlier TUI-only version, remove its entry from `cli.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/home/me/agency/plugins/authored/terminal-title",
      "options": {
        "model": "opencode-go/claude-haiku-5-5",
      },
    },
  ],
}
```

`model` is `providerID/modelID`, matching the IDs that `opencode models` lists.
`model: "default"` lets OpenCode pick the default model instead.
`OPENCODE_TERMINAL_TITLE_MODEL` in the server's environment is a fallback when
no option is set. Without a model the plugin makes no calls and leaves the
terminal title unchanged.

The call goes through OpenCode's stateless `generate.text` endpoint, so it uses
the providers and credentials already configured for OpenCode. It is resolved
against the global configuration, not a project's provider overrides. No session
is created and nothing is added to your conversation.

## Options

| Option               | Default  | Meaning                                                      |
| -------------------- | -------- | ------------------------------------------------------------ |
| `model`              | none     | `providerID/modelID`, or `"default"`                         |
| `variant`            | none     | Model variant to request                                     |
| `prompt`             | built in | Instruction sent before the previous summary and latest turn |
| `maxTitleChars`      | `60`     | Title character cap; `0` disables it                         |
| `maxSummaryChars`    | `600`    | Rolling summary budget; `0` disables it                      |
| `maxTranscriptChars` | `12000`  | Latest-turn transcript budget; the middle is dropped past it |
| `timeout`            | `30000`  | Milliseconds before the request is aborted                   |

## How the terminal title is set

The plugin calls `context.renderer.setTerminalTitle(title)` on the host's
OpenTUI `CliRenderer`. That is the supported renderer API, and it sends the
terminal's title sequence (OSC 0, which sets both the window title and the icon
name) through the same native session that paints the TUI. There is no escape
sequence composed by the plugin.

Some terminals and multiplexers intercept titles. tmux keeps the sequence as the
pane title unless its own title reporting is enabled (`set-titles on` with a
`set-titles-string`, for example). OpenCode can also write its own title when it
starts; this plugin only changes it after a turn ends. The plugin leaves the
title untouched on unload rather than guessing what the terminal had before.

## Privacy

The user prompt for the turn, the assistant's text, and the inputs of tool calls
(for example commands and file paths) are sent to the model you configure. The
rolling summary is sent back on every call. Set `maxTranscriptChars` lower if
that is too much.
