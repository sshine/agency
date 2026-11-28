import { Rpc } from "@opencode/plugin/rpc";

export type Title = { title: string; seq: number };
export type Completion = {
  sessionID: string;
  seq: number;
  created: number;
  outcome: "succeeded" | "failed" | "interrupted";
};

const title = {
  type: "object",
  properties: { title: { type: "string" }, seq: { type: "integer" } },
  required: ["title", "seq"],
  additionalProperties: false,
};

const sessionID = { type: "string", minLength: 1 } as const;

export const TerminalTitle = Rpc.define({
  id: "terminal-title",
  methods: {
    get: {
      input: {
        type: "object",
        properties: { sessionID },
        required: ["sessionID"],
        additionalProperties: false,
      },
      output: title,
    },
    complete: {
      input: {
        type: "object",
        properties: {
          sessionID,
          seq: { type: "integer", minimum: 0 },
          created: { type: "number" },
          outcome: { enum: ["succeeded", "failed", "interrupted"] },
        },
        required: ["sessionID", "seq", "created", "outcome"],
        additionalProperties: false,
      },
      output: title,
    },
  },
  events: {},
});

export function readTitle(value: unknown): Title | undefined {
  if (!value || typeof value !== "object") return;
  const { title, seq } = value as Partial<Title>;
  if (
    typeof title === "string" &&
    typeof seq === "number" &&
    Number.isSafeInteger(seq)
  )
    return { title, seq };
}
