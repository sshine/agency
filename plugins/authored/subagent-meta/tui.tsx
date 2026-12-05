import { Plugin } from "@opencode/plugin/tui";
import type {
  ModelInfo,
  SessionInfo,
  SessionMessageInfo,
} from "@opencode/client";
import {
  ScrollBoxRenderable,
  TextRenderable,
  type RGBA,
  type Renderable,
} from "@opentui/core";

/**
 * Put each subagent's model, context usage, elapsed time and last action on
 * its row in the composer's Subagents tab:
 *
 *   General: Fix the parser   Bash · deepseek-v4.1-flash/high · 42.1K/200K (21%) · 1m04s   Running
 *
 * The columns are a table: the variable action column comes first, then model,
 * context, elapsed and cost, each padded to the widest value in the visible
 * rows. The block is right-anchored before the status, so a wider action or
 * elapsed value widens its own column without moving the later columns.
 *
 * OpenCode renders that tab itself and exposes no slot inside it, so this
 * finds the rendered rows, maps them back to their sessions, and inserts text
 * nodes between the label and the right-aligned status. The same technique
 * `session-activity` uses for the composer model line. The built-in keys,
 * mouse handling, interrupt and active/inactive toggle stay untouched.
 *
 * Injection is deliberately conservative: a row is only annotated when the
 * rendered label and the running/idle split let us identify its session
 * unambiguously. If the host changes the row layout, the plugin draws nothing
 * instead of drawing a different subagent's numbers.
 */

const FIELD_ORDER = ["detail", "model", "context", "elapsed", "cost"] as const;
type Field = (typeof FIELD_ORDER)[number];

type FieldValue = {
  key: Field;
  value: string;
  fg: RGBA;
};

type Entry = {
  id: string;
  label: string;
  running: boolean;
  session: SessionInfo;
};

type Painted = {
  row: Renderable;
  labelNode: TextRenderable;
  label: string;
  sessionID: string;
  running: boolean;
  nodes: Record<Field, TextRenderable>;
};

type Plan = {
  record: Painted;
  fields: FieldValue[];
};

type FoundRow = {
  row: Renderable;
  labelNode: TextRenderable;
  label: string;
  running: boolean;
};

const RUNNING = "Running";
const SEPARATOR = " · ";
const REFRESH_MS = 1000;
const SYNC_MS = 30_000;

const textOf = (node: Renderable): string =>
  node instanceof TextRenderable ? String(node.plainText ?? "") : "";

/** The number of terminal cells a string occupies, near enough for fitting. */
const widthOf = (value: string): number => [...value].length;

const titlecase = (value: string): string =>
  value.replace(/\b\w/g, (character) => character.toUpperCase());

const fallbackTitle = (session: SessionInfo): string =>
  `${session.parentID ? "Child" : "New"} session - ${new Date(session.time.created).toISOString()}`;

/** Mirrors OpenCode's subagent row label: prefix, capitalized agent, title. */
const labelOf = (session: SessionInfo, prefix: string): string => {
  const title = session.title ?? fallbackTitle(session);
  const match = title.match(/@(\w+) subagent/);
  const agent = session.agent
    ? titlecase(session.agent)
    : match
      ? titlecase(match[1])
      : "Subagent";
  const display = match ? title.replace(match[0], "").trim() || title : title;
  return `${prefix}${agent}: ${display}`;
};

/**
 * The host walks the root session's descendants depth-first and draws tree
 * prefixes. Reproduce it so labels and ordering match the rendered rows.
 */
const familyOf = (
  sessions: readonly SessionInfo[],
  sessionID: string,
): Array<{ session: SessionInfo; prefix: string }> => {
  const byID = new Map(sessions.map((session) => [session.id, session]));
  const current = byID.get(sessionID);
  if (!current) return [];

  const children = new Map<string, SessionInfo[]>();
  for (const session of sessions) {
    if (!session.parentID) continue;
    const group = children.get(session.parentID);
    if (group) group.push(session);
    else children.set(session.parentID, [session]);
  }

  const root = (session: SessionInfo): SessionInfo => {
    const parent = session.parentID ? byID.get(session.parentID) : undefined;
    return parent ? root(parent) : session;
  };

  const walk = (
    parentID: string,
    ancestors: boolean[],
  ): Array<{ session: SessionInfo; prefix: string }> => {
    const group = children.get(parentID) ?? [];
    return group.flatMap((session, index) => {
      const last = index === group.length - 1;
      const prefix =
        ancestors.length === 0
          ? ""
          : ancestors
              .slice(1)
              .map((ancestor) => (ancestor ? "   " : "│  "))
              .join("") + (last ? "└─ " : "├─ ");
      return [{ session, prefix }, ...walk(session.id, [...ancestors, last])];
    });
  };

  return walk(root(current).id, []);
};

const walkRenderables = (
  node: Renderable,
  visit: (node: Renderable) => void,
): void => {
  visit(node);
  for (const child of node.getChildren()) walkRenderables(child, visit);
};

/**
 * A Subagents tab row is a flex row whose first child is a box whose only
 * child is the label text. Running rows add a "Running" text after it.
 * Anything else (a transcript card, a quote in a message) is left alone.
 */
const rowOf = (
  text: TextRenderable,
): { row: Renderable; running: boolean } | undefined => {
  const left = text.parent;
  const row = left?.parent;
  if (!left || !row) return;

  if (left.getChildren().length !== 1 || left.getChildren()[0] !== text) return;

  const children = row.getChildren();
  if (children.length === 0 || children[0] !== left) return;

  const running = children.some(
    (child) => child instanceof TextRenderable && textOf(child) === RUNNING,
  );
  return { row, running };
};

const compactNumber = (value: number): string => {
  const scaled = (divisor: number) => {
    const result = value / divisor;
    return Number.isInteger(result) ? String(result) : result.toFixed(1);
  };
  if (value >= 999_950) return `${scaled(1_000_000)}M`;
  if (value >= 1000) return `${scaled(1000)}K`;
  return String(Math.round(value));
};

const compactDuration = (milliseconds: number): string => {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return `${minutes}m${String(rest).padStart(2, "0")}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h${String(minutes % 60).padStart(2, "0")}m`;
};

const TOOL_LABELS: Record<string, string> = {
  apply_patch: "Patching",
  bash: "Bash",
  edit: "Editing",
  execute: "Running code",
  glob: "Globbing",
  grep: "Grep",
  list: "Listing",
  ls: "Listing",
  patch: "Patching",
  read: "Reading",
  task: "Delegating",
  todoread: "Planning",
  todowrite: "Planning",
  webfetch: "Fetching",
  websearch: "Web search",
  write: "Writing",
};

const toolLabel = (name: string): string =>
  TOOL_LABELS[name.toLowerCase()] ?? titlecase(name);

/** The last thing the running turn touched, read from the latest assistant message. */
const activityOf = (
  messages: readonly SessionMessageInfo[],
): string | undefined => {
  const message = messages.findLast((item) => item.type === "assistant");
  if (!message || message.type !== "assistant") return;

  for (let index = message.content.length - 1; index >= 0; index--) {
    const part = message.content[index];
    if (part.type === "tool") return toolLabel(part.name);
    if (part.type === "reasoning" && !part.time?.completed) return "Thinking…";
    if (part.type === "text" && !message.time.completed && part.text.trim())
      return "Composing…";
  }
};

const tokenSum = (tokens: {
  input: number;
  output: number;
  reasoning: number;
  cache: { read: number; write: number };
}): number =>
  tokens.input +
  tokens.output +
  tokens.reasoning +
  tokens.cache.read +
  tokens.cache.write;

/**
 * Current context fill comes from the last assistant message, like the
 * footer's own context readout. Session totals only serve as a marked
 * fallback when message history is not loaded.
 */
const usageOf = (
  messages: readonly SessionMessageInfo[],
  session: SessionInfo,
): { tokens: number; approximate: boolean } | undefined => {
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    if (message.type !== "assistant" || !message.tokens) continue;
    const tokens = tokenSum(message.tokens);
    if (tokens > 0) return { tokens, approximate: false };
  }

  const tokens = tokenSum(session.tokens);
  return tokens > 0 ? { tokens, approximate: true } : undefined;
};

export default Plugin.define({
  id: "local.subagent-meta",
  setup(context) {
    const painted = new Map<Renderable, Painted>();
    const lastSync = new Map<string, number>();
    let disposed = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let stopListening: (() => void) | undefined;

    const sessionID = () => {
      const route = context.ui.router.current();
      return route.type === "session" ? route.sessionID : undefined;
    };

    const entriesFor = (currentID: string): Entry[] => {
      const sessions = context.data.session.list();
      return familyOf(sessions, currentID).map(({ session, prefix }) => ({
        id: session.id,
        label: labelOf(session, prefix),
        running: context.data.session.status(session.id) === "running",
        session,
      }));
    };

    const findRows = (entries: readonly Entry[]): FoundRow[] => {
      const labels = new Set(entries.map((entry) => entry.label));
      const found: FoundRow[] = [];
      walkRenderables(context.renderer.root, (node) => {
        if (!(node instanceof TextRenderable)) return;
        const label = textOf(node);
        if (!label || !labels.has(label)) return;
        const shape = rowOf(node);
        if (!shape) return;
        found.push({
          row: shape.row,
          labelNode: node,
          label,
          running: shape.running,
        });
      });
      return found;
    };

    /**
     * Map rendered rows to sessions. Running rows carry a "Running" marker, so
     * the two classes are matched separately; a strict count-and-label match
     * wins, and only globally unique labels are accepted otherwise.
     */
    const pairRows = (
      entries: readonly Entry[],
      rows: readonly FoundRow[],
    ): Array<{ row: FoundRow; entry: Entry }> => {
      const pair = (filtered: Entry[], candidates: FoundRow[]) => {
        if (candidates.length === 0) return [];
        if (
          candidates.length === filtered.length &&
          candidates.every((row, index) => row.label === filtered[index].label)
        )
          return candidates.map((row, index) => ({
            row,
            entry: filtered[index],
          }));

        const rowCounts = new Map<string, number>();
        for (const row of candidates)
          rowCounts.set(row.label, (rowCounts.get(row.label) ?? 0) + 1);

        return candidates.flatMap((row) => {
          const matches = filtered.filter((entry) => entry.label === row.label);
          if (matches.length !== 1 || rowCounts.get(row.label) !== 1) return [];
          return [{ row, entry: matches[0] }];
        });
      };

      return [
        ...pair(
          entries.filter((entry) => entry.running),
          rows.filter((row) => row.running),
        ),
        ...pair(
          entries.filter((entry) => !entry.running),
          rows.filter((row) => !row.running),
        ),
      ];
    };

    const messagesFor = (sessionID: string): readonly SessionMessageInfo[] => {
      const messages = context.data.session.message.list(sessionID);
      if (messages.length > 0) return messages;

      const now = Date.now();
      if (now - (lastSync.get(sessionID) ?? 0) < SYNC_MS) return messages;
      lastSync.set(sessionID, now);
      void context.data.session.message.sync(sessionID).catch(() => {});
      return messages;
    };

    const fieldsFor = (entry: Entry): FieldValue[] => {
      const { session } = entry;
      const messages = messagesFor(entry.id);
      const modelRef = session.model;
      const models =
        (context.data.location.model.list(session.location) as
          readonly ModelInfo[] | undefined) ?? [];
      const model = modelRef
        ? models.find(
            (candidate) =>
              candidate.providerID === modelRef.providerID &&
              candidate.id === modelRef.id,
          )
        : undefined;

      const fields: FieldValue[] = [];

      const modelName = modelRef
        ? `${modelRef.id}${modelRef.variant ? `/${modelRef.variant}` : ""}`
        : undefined;
      if (modelName)
        fields.push({
          key: "model",
          value: modelName,
          fg: context.theme.text.muted,
        });

      const usage = usageOf(messages, session);
      if (usage) {
        const window = model?.limit.context;
        const marker = usage.approximate ? "~" : "";
        const value = window
          ? `${marker}${compactNumber(usage.tokens)}/${compactNumber(window)} (${Math.round(
              (usage.tokens / window) * 100,
            )}%)`
          : `${marker}${compactNumber(usage.tokens)}`;
        const percent = window ? (usage.tokens / window) * 100 : 0;
        fields.push({
          key: "context",
          value,
          fg:
            percent >= 95
              ? context.theme.text.feedback.error.base
              : percent >= 80
                ? context.theme.text.feedback.warning.base
                : context.theme.text.muted,
        });
      } else if (model?.limit.context) {
        fields.push({
          key: "context",
          value: `${compactNumber(model.limit.context)} window`,
          fg: context.theme.text.muted,
        });
      }

      const start = session.time.busy ?? session.time.created;
      const end = entry.running
        ? Date.now()
        : (session.time.idle ?? session.time.updated);
      if (end > start)
        fields.push({
          key: "elapsed",
          value: compactDuration(end - start),
          fg: context.theme.text.faint,
        });

      if (entry.running) {
        fields.push({
          key: "detail",
          value: activityOf(messages) ?? "Working…",
          fg: context.theme.text.faint,
        });
      } else if (session.outcome) {
        const fg =
          session.outcome === "succeeded"
            ? context.theme.text.feedback.success.base
            : session.outcome === "failed"
              ? context.theme.text.feedback.error.base
              : context.theme.text.feedback.warning.base;
        fields.push({ key: "detail", value: session.outcome, fg });
      }

      const cost = Number(session.cost);
      if (Number.isFinite(cost) && cost >= 0.005)
        fields.push({
          key: "cost",
          value: `$${cost.toFixed(2)}`,
          fg: context.theme.text.faint,
        });

      return fields;
    };

    const fieldOf = (
      fields: readonly FieldValue[],
      key: Field,
    ): FieldValue | undefined => fields.find((field) => field.key === key);

    /** Left-align a value in its column; columns are measured in cells. */
    const pad = (value: string, width: number): string =>
      value + " ".repeat(Math.max(0, width - widthOf(value)));

    /**
     * Lay out one table across every visible row. The block is right-anchored
     * before the status, so a column only grows to the left of the columns
     * after it. Putting the variable action column first therefore keeps
     * model, context and elapsed fixed when `Shell` becomes `Thinking…`.
     */
    const layout = (plans: Plan[]) => {
      if (plans.length === 0) return;

      // If any row carries the built-in marker, reserve its width everywhere
      // so idle rows in a mixed view still line up with running ones.
      const statusWidth = plans.some((plan) => plan.record.running)
        ? RUNNING.length
        : 0;
      const budget = Math.min(
        ...plans.map(
          (plan) =>
            rowWidthOf(plan.record.row) -
            2 -
            widthOf(plan.record.label) -
            statusWidth,
        ),
      );

      // A column appears when at least one visible row has a value. Cost is
      // all-or-none so a single paid subagent does not leave blank columns.
      let keys = FIELD_ORDER.filter((key) => {
        const present = plans.filter((plan) =>
          fieldOf(plan.fields, key),
        ).length;
        return present > 0 && (key !== "cost" || present === plans.length);
      });

      const widths = new Map<Field, number>();
      const measure = () => {
        for (const key of keys) {
          widths.set(
            key,
            plans.reduce(
              (max, plan) =>
                Math.max(max, widthOf(fieldOf(plan.fields, key)?.value ?? "")),
              0,
            ),
          );
        }
      };
      const blockWidth = () =>
        4 +
        keys.reduce((sum, key) => sum + (widths.get(key) ?? 0), 0) +
        SEPARATOR.length * Math.max(0, keys.length - 1);

      measure();

      // Drop the least important columns until the block fits the narrowest
      // row. Context stays longest and degrades to a bare percentage first.
      const drop: Field[] = ["cost", "model", "elapsed", "detail", "context"];
      for (const key of drop) {
        if (blockWidth() <= budget) break;
        if (key === "context" && keys.includes("context")) {
          let shrunk = false;
          for (const plan of plans) {
            const field = fieldOf(plan.fields, "context");
            const percent = field?.value.match(/\((\d+)%\)$/);
            if (field && percent) {
              field.value = `${percent[1]}%`;
              shrunk = true;
            }
          }
          if (shrunk) {
            measure();
            if (blockWidth() <= budget) break;
          }
        }
        keys = keys.filter((candidate) => candidate !== key);
        measure();
      }

      if (keys.length === 0 || blockWidth() > budget) {
        for (const plan of plans)
          for (const key of FIELD_ORDER) plan.record.nodes[key].visible = false;
        return;
      }

      for (const plan of plans) {
        for (const key of FIELD_ORDER) {
          const node = plan.record.nodes[key];
          const index = keys.indexOf(key);
          if (index === -1) {
            node.visible = false;
            continue;
          }
          const field = fieldOf(plan.fields, key);
          const value = pad(field?.value ?? "", widths.get(key) ?? 0);
          const prefix = index === 0 ? "  " : SEPARATOR;
          const trailing =
            index === keys.length - 1
              ? "  " +
                (statusWidth > 0 && !plan.record.running
                  ? " ".repeat(statusWidth)
                  : "")
              : "";
          node.visible = true;
          node.fg = field?.fg ?? context.theme.text.muted;
          node.content = `${prefix}${value}${trailing}`;
        }
      }
    };

    const paint = () => {
      if (disposed) return;
      const currentID = sessionID();
      if (!currentID) {
        detachAll();
        return;
      }

      const entries = entriesFor(currentID);
      if (entries.length === 0) {
        detachAll();
        return;
      }

      const pairs = pairRows(entries, findRows(entries));
      const seen = new Set<Renderable>();
      const plans: Plan[] = [];

      for (const { row, entry } of pairs) {
        seen.add(row.row);
        const label = row.label;
        const existing = painted.get(row.row);
        const attached =
          existing &&
          existing.sessionID === entry.id &&
          existing.label === label &&
          isAttached(existing) &&
          labelMatches(existing);

        if (attached) {
          plans.push({ record: existing, fields: fieldsFor(entry) });
          continue;
        }

        if (existing) detach(existing);
        const created = create(
          row.row,
          row.labelNode,
          label,
          entry.id,
          entry.running,
        );
        if (!created) continue;
        painted.set(row.row, created);
        plans.push({ record: created, fields: fieldsFor(entry) });
      }

      layout(plans);

      for (const [row, record] of painted) {
        if (seen.has(row)) continue;
        if (isAttached(record) && labelMatches(record)) continue;
        detach(record);
        painted.delete(row);
      }
    };

    const isAttached = (record: Painted): boolean => {
      try {
        return record.row.getChildren().includes(record.nodes.model);
      } catch {
        return false;
      }
    };

    const labelMatches = (record: Painted): boolean => {
      try {
        return textOf(record.labelNode) === record.label;
      } catch {
        return false;
      }
    };

    const rowWidthOf = (row: Renderable): number => {
      for (let node: Renderable | null = row.parent; node; node = node.parent) {
        if (node instanceof ScrollBoxRenderable) {
          const width = node.viewport.width || node.width;
          if (width > 0) return width;
        }
      }
      return context.renderer.width;
    };

    const create = (
      row: Renderable,
      labelNode: TextRenderable,
      label: string,
      sessionID: string,
      running: boolean,
    ): Painted | undefined => {
      const nodes = {} as Record<Field, TextRenderable>;
      try {
        for (let index = 0; index < FIELD_ORDER.length; index++) {
          const node = new TextRenderable(context.renderer, {
            content: "",
            fg: context.theme.text.muted,
            wrapMode: "none",
            truncate: true,
          });
          row.add(node, index + 1);
          nodes[FIELD_ORDER[index]] = node;
        }
      } catch {
        for (const node of Object.values(nodes)) {
          try {
            node.destroy();
          } catch {}
        }
        return;
      }
      return { row, labelNode, label, sessionID, running, nodes };
    };

    const detach = (record: Painted) => {
      for (const node of Object.values(record.nodes)) {
        try {
          record.row.remove(node);
        } catch {}
        try {
          node.destroy();
        } catch {}
      }
      painted.delete(record.row);
    };

    const detachAll = () => {
      // Deleting the current entry is safe while iterating a Map.
      for (const record of painted.values()) detach(record);
      painted.clear();
    };

    const schedule = (delay = 80) => {
      // Coalesce bursts (streaming produces many events) without starving the
      // update: an already queued paint is not pushed further into the future.
      if (disposed || debounce !== undefined) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        try {
          paint();
        } catch {}
      }, delay);
    };

    let interval: ReturnType<typeof setInterval> | undefined;
    const dispose = () => {
      if (disposed) return;
      disposed = true;
      stopListening?.();
      stopListening = undefined;
      clearTimeout(debounce);
      debounce = undefined;
      clearInterval(interval);
      interval = undefined;
      detachAll();
    };

    try {
      stopListening = context.data.listen(() => schedule(100));

      // The composer mounts after setup; the interval and data events catch it.
      schedule(0);
      // This tick only walks the render tree. Session reads, message scans and
      // on-demand history syncs happen only when an open tab produced rows.
      interval = setInterval(() => {
        try {
          paint();
        } catch {}
      }, REFRESH_MS);
    } catch (error) {
      dispose();
      throw error;
    }

    return dispose;
  },
});
