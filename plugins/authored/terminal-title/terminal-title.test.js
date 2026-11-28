import { expect, test } from "bun:test";
import server from "./server.ts";
import tui from "./tui.tsx";

const location = { directory: "/test" };
const completion = (sessionID, seq) => ({
  type: "session.execution.succeeded",
  data: { sessionID },
  durable: { seq },
  created: seq * 100,
  location,
});

async function mountServer(
  storage = new Map(),
  generate = async (prompt) => ({
    text: `TITLE: ${prompt.match(/USER:\n(.*)/)[1]}\nSUMMARY: Rolling summary`,
  }),
) {
  let handlers;
  const calls = [];
  const dispose = await server.setup({
    location,
    options: { model: "opencode-go/claude-haiku-5-5" },
    storage: {
      get: async (key) => storage.get(key),
      set: async (key, value) => {
        storage.set(key, value);
      },
    },
    session: {
      get: async ({ sessionID }) => ({
        location,
        ...(sessionID === "child" ? { parentID: "A" } : {}),
      }),
      context: async ({ sessionID }) => [
        { type: "user", text: sessionID, time: { created: 1 } },
        { type: "user", text: "A future turn", time: { created: 5000 } },
      ],
    },
    experimental: {
      generate: {
        text: async ({ prompt }) => {
          calls.push(prompt);
          return generate(prompt);
        },
      },
    },
    rpc: {
      register: async (_definition, api) => {
        handlers = api;
        return { dispose: async () => {} };
      },
    },
  });
  return { api: handlers, calls, dispose, storage };
}

function mountTui(api, visible, tabs = []) {
  let listen;
  let renderTitle;
  const pending = [];
  const route = { type: "session", sessionID: visible };
  const titles = [];
  const dispose = tui.setup({
    client: {
      rpc: () => ({
        complete: (input) => {
          const promise = api.complete(input);
          pending.push(promise);
          return promise;
        },
        get: (input) => {
          const promise = api.get(input);
          pending.push(promise);
          return promise;
        },
      }),
    },
    location,
    ui: {
      router: { current: () => route },
      tabs: { list: () => tabs.map((sessionID) => ({ sessionID })) },
      toast: { show() {} },
      slot: ({ render }) => {
        renderTitle = render;
        return () => {};
      },
    },
    data: {
      listen: (handler) => {
        listen = handler;
        return () => {};
      },
      session: {
        root: (id) => (id === "child" ? "A" : id),
        get: () => ({ location }),
      },
    },
    renderer: { setTerminalTitle: (title) => titles.push(title) },
  });
  return {
    titles,
    send(details) {
      listen({ details });
    },
    async flush() {
      await Promise.all(pending.splice(0));
    },
    view(sessionID) {
      route.sessionID = sessionID;
      renderTitle({ sessionID });
    },
    dispose,
  };
}

const request = (sessionID, seq) => ({
  sessionID,
  seq,
  created: seq * 100,
  outcome: "succeeded",
});

test("two attached TUIs share one summary, and background or unrelated events cannot rename their terminals", async () => {
  const { api, calls, dispose } = await mountServer();
  const a = mountTui(api, "A");
  const b = mountTui(api, "B", ["A"]);
  try {
    for (const client of [a, b]) client.send(completion("A", 2));
    await Promise.all([a.flush(), b.flush()]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).not.toContain("A future turn");
    expect(a.titles).toEqual(["A"]);
    expect(b.titles).toEqual([]);

    for (const client of [a, b]) {
      client.send(completion("unattached", 3));
      client.send(completion("child", 4));
      client.send({ type: "session.viewed", data: { sessionID: "A" } });
    }
    await Promise.all([a.flush(), b.flush()]);
    expect(calls).toHaveLength(1);
    expect(b.titles).toEqual([]);

    b.view("A");
    await b.flush();
    expect(b.titles).toEqual(["A"]);
    expect(calls).toHaveLength(1);
  } finally {
    a.dispose();
    b.dispose();
    await dispose();
  }
});

test("replayed and older completions do not rerun the model across server plugin reloads", async () => {
  const first = await mountServer();
  expect(await first.api.complete(request("A", 3))).toEqual({
    title: "A",
    seq: 3,
  });
  await first.dispose();
  const second = await mountServer(first.storage);
  try {
    expect(await second.api.complete(request("A", 3))).toEqual({
      title: "A",
      seq: 3,
    });
    expect(await second.api.complete(request("A", 2))).toEqual({
      title: "A",
      seq: 3,
    });
    expect(second.calls).toHaveLength(0);
  } finally {
    await second.dispose();
  }
});

test("a failed summary keeps the previous title and is not retried by another TUI", async () => {
  const { api, calls, dispose } = await mountServer(
    new Map(),
    async (prompt) => {
      if (prompt.includes("Previous session summary:\nRolling summary"))
        throw new Error("Model unavailable");
      return { text: "TITLE: A\nSUMMARY: Rolling summary" };
    },
  );
  try {
    await api.complete(request("A", 2));
    const responses = await Promise.all([
      api.complete(request("A", 3)),
      api.complete(request("A", 3)),
    ]);
    expect(responses).toEqual([
      { title: "A", seq: 3 },
      { title: "A", seq: 3 },
    ]);
    expect(calls).toHaveLength(2);
  } finally {
    await dispose();
  }
});
