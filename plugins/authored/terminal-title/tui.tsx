import { Plugin } from "@opencode/plugin/tui";
import { TerminalTitle, readTitle } from "./rpc.js";
import type { Completion } from "./rpc.js";

export default Plugin.define({
  id: "local.terminal-title",
  setup(context) {
    const lifetime = new AbortController();
    let painted: { sessionID: string; seq: number; title: string } | undefined;

    const activeSession = () => {
      const route = context.ui.router.current();
      return route.type === "session" ? route.sessionID : undefined;
    };
    const applyTitle = (sessionID: string, result: unknown) => {
      if (lifetime.signal.aborted || activeSession() !== sessionID) return;
      const title = readTitle(result);
      if (!title?.title) return;
      if (painted?.sessionID === sessionID && painted.seq >= title.seq) return;
      try {
        context.renderer.setTerminalTitle(title.title);
        painted = { sessionID, ...title };
      } catch {
        // The renderer may have shut down while the request was in flight.
      }
    };
    const requestOptions = (sessionID: string) => ({
      signal: lifetime.signal,
      location:
        context.data.session.get(sessionID)?.location ?? context.location,
    });
    const restore = async (sessionID: string) => {
      if (activeSession() !== sessionID) return;
      const result = await context.client
        .rpc(TerminalTitle)
        .get({ sessionID }, requestOptions(sessionID));
      applyTitle(sessionID, result);
    };

    let stop: (() => void) | undefined;
    let removeSlot: (() => void) | undefined;
    const dispose = () => {
      lifetime.abort();
      stop?.();
      removeSlot?.();
      stop = removeSlot = undefined;
    };
    try {
      // Mounting a composer also covers returning to an already-read session,
      // where the server may not send another session.viewed event.
      removeSlot = context.ui.slot({
        append: "session.composer.top",
        render: ({ sessionID }) => {
          if (painted?.sessionID !== sessionID) painted = undefined;
          void restore(sessionID).catch(() => {});
          return null;
        },
      });
      stop = context.data.listen(({ details }) => {
        if (details.type === "session.viewed") {
          void restore(details.data.sessionID).catch(() => {});
          return;
        }

        let outcome: Completion["outcome"];
        switch (details.type) {
          case "session.execution.succeeded":
            outcome = "succeeded";
            break;
          case "session.execution.failed":
            outcome = "failed";
            break;
          case "session.execution.interrupted":
            outcome = "interrupted";
            break;
          default:
            return;
        }
        const { sessionID } = details.data;
        if (
          activeSession() !== sessionID &&
          !context.ui.tabs.list().some((tab) => tab.sessionID === sessionID)
        )
          return;
        if (context.data.session.root(sessionID) !== sessionID) return;

        // A completion event alone is not an opt-in: only attached TUIs
        // request work, and they pass no transcript or model options.
        const options = requestOptions(sessionID);
        void context.client
          .rpc(TerminalTitle)
          .complete(
            {
              sessionID,
              seq: details.durable.seq,
              created: details.created,
              outcome,
            },
            { ...options, location: details.location ?? options.location },
          )
          .then((result) => applyTitle(sessionID, result))
          .catch(() => {});
      });
    } catch (error) {
      dispose();
      throw error;
    }
    return dispose;
  },
});
