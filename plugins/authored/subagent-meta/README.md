# Subagent metadata

Adds the useful missing columns to the composer's **Subagents** tab, so each
row says more than `General: task title` and a right-aligned `Running`:

```
General: Fix the parser   Bash · deepseek-v4.1-flash/high · 42.1K/1M (4%) · 1m04s   Running
General: Review the diff   Reading · deepseek-v4.1-flash/high · 18.7K/1M (2%) · 12s   Running
General: Write the test    succeeded · deepseek-v4.1-flash/high · 31.2K/1M · 2m18s   done
```

The metadata is a table. The variable action/outcome column comes first, then
model, context, elapsed and cost; every column is padded to the widest value
among the visible rows, and the whole block is right-anchored before the
status. A wider `Thinking…`, a `14m02s` somewhere in the list, or a longer
model name therefore widens its own column rather than shifting the columns
after it.

Per row the plugin adds, when there is space:

- **last action** — for a running subagent, the last tool or phase
  (`Bash`, `Reading`, `Editing`, `Thinking…`, `Composing…`);
- **model** — model id and variant, e.g. `deepseek-v4.1-flash/high`;
- **context** — current fill over the model's window, with percent, e.g.
  `42.1K/1M (4%)`; a leading `~` marks a fallback to cumulative session
  totals when message history is not loaded; the text turns warning/error
  colour at 80%/95%;
- **elapsed** — the current run's duration, or the finished run's duration;
- **outcome** — `succeeded`, `failed` or `interrupted` (in the first column for
  a finished row), in the matching colour;
- **cost** — only when every visible row has a non-trivial cost.

Fields are dropped by column across the whole table on a narrow terminal, so
alignment is preserved. The context column degrades to a bare percentage
before it is dropped. The built-in keyboard and mouse behaviour is unchanged:
enter opens a subagent, `ctrl+d` interrupts, `ctrl+a` toggles active/inactive,
and arrow keys move.

## How it works, and the cost of that

OpenCode 2.4 has no plugin slot inside the composer or its Subagents tab, so
the plugin does what `session-activity` does for the composer model line: it
walks the rendered tree, recognises the tab's rows by their label and shape,
and inserts text nodes between the label and the status.

That makes it dependent on the row layout. The plugin only annotates a row
when the rendered label and the running/idle split identify its session
unambiguously; if the host changes the markup it draws nothing rather than
showing another subagent's numbers. Rows that are active only because a
background job is running (idle status, no `Running` marker) may stay
unannotated until their state is unambiguous.

The once-per-second refresh only walks the tree; the per-session message reads
and the one-off history sync happen only while the tab is actually on screen.
The model window and session fields come from the host's data store; message
history is synced on demand and cached by the store.
