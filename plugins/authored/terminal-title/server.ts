import { Plugin } from "@opencode/plugin";
import type { SessionMessageInfo } from "@opencode/client";
import { TerminalTitle, readTitle } from "./rpc.js";
import type { Completion, Title } from "./rpc.js";

type Model = {
  providerID: string;
  id: string;
  variant?: string;
};

type Entry = Title & { summary: string };

// A server can load the plugin in multiple locations. Serialize by session,
// not by plugin setup instance, even when a request overlaps a reload.
const pending = new Map<string, Promise<Title>>();
const EMPTY = { seq: -1, title: "", summary: "" };

const DEFAULT_INSTRUCTION = [
  "You maintain a rolling summary and a terminal title for one OpenCode session.",
  "The summary is the session's memory: merge the latest turn into what came before and describe the whole session at a high level, not only the newest turn.",
  "Keep earlier work that still matters and drop detail that does not change the picture.",
  "The title is for a terminal tab: one short phrase or sentence fragment about the whole session, not only the newest turn.",
  "Use plain prose with no Markdown, no quotation marks and no trailing period.",
].join(" ");

const env = () => {
  const process = (
    globalThis as { process?: { env?: Record<string, string | undefined> } }
  ).process;
  return process?.env ?? {};
};

const optionString = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : undefined;

const numberOption = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

const parseModel = (value: unknown, variant: unknown): Model | undefined => {
  if (typeof value === "object" && value !== null) {
    const model = value as {
      providerID?: unknown;
      id?: unknown;
      modelID?: unknown;
    };
    const providerID = optionString(model.providerID);
    const id = optionString(model.id) ?? optionString(model.modelID);
    if (providerID && id)
      return {
        providerID,
        id,
        ...(optionString(variant) ? { variant: optionString(variant) } : {}),
      };
    return undefined;
  }

  const text = optionString(value);
  if (!text || text === "default") return undefined;
  const slash = text.indexOf("/");
  if (slash <= 0 || slash === text.length - 1) return undefined;
  return {
    providerID: text.slice(0, slash),
    id: text.slice(slash + 1),
    ...(optionString(variant) ? { variant: optionString(variant) } : {}),
  };
};

// Terminal titles are one line and must not contain escape sequences. Keep all
// printable text, including non-ASCII, but turn every control character into a
// space before collapsing the whitespace.
const stripControls = (text: string) =>
  // eslint-disable-next-line no-control-regex -- control characters are exactly what must not reach the title.
  text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, " ");

const singleLine = (text: string) =>
  stripControls(text).replace(/\s+/g, " ").trim();

const titleOf = (text: string, max: number) => {
  let line = singleLine(text)
    .replace(/^[*_`#\s]+/, "")
    .replace(/^(?:title|session\s+title)\s*[:\-–]\s*/i, "")
    .replace(/^["'`*_#\s]+|["'`*_#\s]+$/g, "")
    .replace(/\.+$/, "")
    .trim();

  if (max > 0 && line.length > max)
    line = line.slice(0, max - 1).trimEnd() + "…";
  return line;
};

const summaryOf = (text: string, max: number) => {
  let line = singleLine(text);
  if (max > 0 && line.length > max)
    line = line.slice(0, max - 1).trimEnd() + "…";
  return line;
};

const TITLE_LABEL = /^[\s*_`#]*title\s*[*_`#]*\s*[:\-–]\s*(.*)$/i;
const SUMMARY_LABEL = /^[\s*_`#]*summary\s*[*_`#]*\s*[:\-–]\s*(.*)$/i;

/**
 * Read the model's `TITLE:` and `SUMMARY:` reply. A model that ignores the
 * labels still gets a usable title: its first line becomes the title and the
 * rest becomes the summary.
 */
const parseReply = (text: string) => {
  const lines = text.split(/\r?\n/);
  const before: string[] = [];
  const titleParts: string[] = [];
  const summaryParts: string[] = [];
  let mode: "before" | "title" | "summary" = "before";

  for (const raw of lines) {
    const line = raw.trim();
    const title = TITLE_LABEL.exec(line);
    if (title) {
      mode = "title";
      if (title[1].trim()) titleParts.push(title[1].trim());
      continue;
    }

    const summary = SUMMARY_LABEL.exec(line);
    if (summary) {
      mode = "summary";
      if (summary[1].trim()) summaryParts.push(summary[1].trim());
      continue;
    }

    if (mode === "title") {
      if (line) titleParts.push(line);
    } else if (mode === "summary") {
      summaryParts.push(raw);
    } else if (line) {
      before.push(line);
    }
  }

  let title = titleParts.join(" ").trim();
  let summary = summaryParts.join("\n").trim();

  if (!title && before.length) {
    title = before[0];
    if (!summary && before.length > 1) summary = before.slice(1).join("\n");
  }
  if (!title && summary) title = summary.split(/[.!?]\s/)[0] ?? summary;

  return { title, summary };
};

const shorten = (value: unknown, max: number) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  if (!text) return "";
  return text.length > max ? text.slice(0, max - 1) + "…" : text;
};

const TOOL_INPUT_KEYS = [
  "command",
  "filePath",
  "path",
  "pattern",
  "query",
  "url",
  "description",
  "prompt",
  "name",
];

const toolLine = (
  part: Extract<SessionMessageInfo, { type: "assistant" }>["content"][number],
) => {
  if (part.type !== "tool") return undefined;
  const state = part.state;
  const input =
    "input" in state && typeof state.input === "object" && state.input !== null
      ? state.input
      : {};
  const fields = TOOL_INPUT_KEYS.flatMap((key) =>
    key in input ? [`${key}=${shorten(input[key], 120)}`] : [],
  );
  const status = part.state.status === "error" ? " (failed)" : "";
  return `TOOL ${part.name}(${fields.join(", ")})${status}`;
};

const transcriptOf = (messages: SessionMessageInfo[], max: number) => {
  const start = messages.findLastIndex((message) => message.type === "user");
  if (start === -1) return "";

  const blocks: string[] = [];
  for (const message of messages.slice(start)) {
    if (message.type === "user") {
      blocks.push(`USER:\n${shorten(message.text, 1500)}`);
      continue;
    }
    if (message.type !== "assistant") continue;

    for (const part of message.content) {
      const tool = toolLine(part);
      if (tool) blocks.push(tool);
      else if (part.type === "text" && part.text.trim())
        blocks.push(`ASSISTANT:\n${shorten(part.text, 1200)}`);
    }
    if (message.error)
      blocks.push(`ERROR: ${shorten(message.error.message, 300)}`);
  }

  const text = blocks.join("\n\n");
  if (text.length <= max) return text;

  // Keep the request and the end of the turn; the middle is what the summary
  // can afford to lose when a turn was enormous.
  const head = Math.floor(max * 0.4);
  const tail = max - head - 24;
  return `${text.slice(0, head)}\n\n... (truncated) ...\n\n${text.slice(-tail)}`;
};

export default Plugin.define({
  id: "local.terminal-title",
  async setup(context) {
    const options = context.options;
    const configuredModel =
      options.model ?? env().OPENCODE_TERMINAL_TITLE_MODEL;
    const model = parseModel(configuredModel, options.variant);
    if (!model && configuredModel !== "default") return;

    const instruction = optionString(options.prompt) ?? DEFAULT_INSTRUCTION;
    const maxTitle = numberOption(options.maxTitleChars, 60);
    const maxSummary = numberOption(options.maxSummaryChars, 600);
    const maxTranscript = numberOption(options.maxTranscriptChars, 12000);
    const timeout = numberOption(options.timeout, 30_000);
    const lifetime = new AbortController();

    const key = (sessionID: string) => `session/${sessionID}`;
    const read = async (sessionID: string): Promise<Entry> => {
      const value = await context.storage.get(key(sessionID));
      const title = readTitle(value);
      if (!title) return EMPTY;
      const { summary } = value as { summary?: unknown };
      return { ...title, summary: typeof summary === "string" ? summary : "" };
    };
    const display = ({ title, seq }: Title): Title => ({ title, seq });
    const isLocalRoot = async (sessionID: string) => {
      const session = await context.session.get({ sessionID });
      return (
        !session.parentID &&
        session.location.directory === context.location.directory
      );
    };

    const summarize = async ({
      sessionID,
      seq,
      created,
      outcome,
    }: Completion): Promise<Title> => {
      if (!(await isLocalRoot(sessionID))) return display(EMPTY);
      const previous = await read(sessionID);
      if (seq <= previous.seq || lifetime.signal.aborted)
        return display(previous);

      const messages = await context.session.context({ sessionID });
      const transcript = transcriptOf(
        messages.filter((message) => message.time.created <= created),
        maxTranscript,
      );
      if (lifetime.signal.aborted) return display(previous);

      // Record the attempt before inference: if the plugin reloads, times out,
      // or loses a response, replaying the event must not spend again.
      const attempted = { ...previous, seq };
      await context.storage.set(key(sessionID), attempted);
      if (!transcript || lifetime.signal.aborted) return display(attempted);

      const signal = AbortSignal.any([
        lifetime.signal,
        AbortSignal.timeout(timeout),
      ]);
      const prompt = [
        instruction,
        `Keep the summary under ${maxSummary} characters.`,
        `Keep the title under ${maxTitle} characters.`,
        `The latest turn ended as: ${outcome}.`,
        "",
        "Previous session summary:",
        previous.summary || "(none; this is the first completed turn)",
        "",
        "Latest turn transcript:",
        transcript,
        "",
        "Reply in exactly this format and nothing else:",
        "TITLE: <title>",
        "SUMMARY: <summary>",
      ].join("\n");

      try {
        const { text } = await context.experimental.generate.text(
          { prompt, model },
          { signal },
        );
        if (signal.aborted) return display(attempted);
        const parsed = parseReply(text);
        const result = {
          seq,
          title: titleOf(parsed.title, maxTitle) || previous.title,
          summary: summaryOf(parsed.summary, maxSummary) || previous.summary,
        };
        await context.storage.set(key(sessionID), result);
        return display(result);
      } catch {
        return display(attempted);
      }
    };

    const registration = await context.rpc.register(TerminalTitle, {
      async get(input) {
        const { sessionID } = input as Pick<Completion, "sessionID">;
        if (!(await isLocalRoot(sessionID))) return display(EMPTY);
        return pending.get(sessionID) ?? display(await read(sessionID));
      },
      async complete(input) {
        const completion = input as Completion;
        const { sessionID } = completion;
        const job: Promise<Title> = Promise.resolve(pending.get(sessionID))
          .catch(() => undefined)
          .then(() => summarize(completion))
          .finally(() => {
            if (pending.get(sessionID) === job) pending.delete(sessionID);
          });
        pending.set(sessionID, job);
        return job;
      },
    });
    return async () => {
      lifetime.abort();
      await registration.dispose();
    };
  },
});
