import { type ApertureTurn, extractBlockquoteCitation, projectApertureTurns } from "@aperture/core";

export { shownWhileStreaming, splitAperturePrompt } from "@aperture/core";
import { createDomHostAdapter, createDomStorage, createMermaidRenderer, mountAperture } from "@aperture/ui";

const renderMermaid = createMermaidRenderer(() => import("mermaid").then((m) => m.default));

export interface ApertureT3Mount {
  /** The thread's user and assistant messages, oldest first; call again on every change. */
  readonly setTurns: (turns: ReadonlyArray<ApertureTurn>) => void;
  /** The ids of the edits the reader has undone in this thread (an edit's id is its request turn's id). */
  readonly undoneIds: () => ReadonlySet<string>;
  /** Calls back whenever Aperture's stored state changes, an undo or a redo among it. */
  readonly subscribeStored: (listener: () => void) => () => void;
  readonly dispose: () => void;
}

/**
 * Mounts Aperture over T3 Code's own timeline. T3 keeps rendering every message; it marks each
 * assistant message with `data-aperture-turn`, its text with `data-aperture-original` and an empty
 * `data-aperture-slot` beside it, and sends prompts through its own send path.
 */
export function mountApertureInT3(options: {
  readonly threadKey: string;
  /** Absent in a read-only timeline: edits already made still show, and no ring opens. */
  readonly send: ((prompt: string) => void) | undefined;
}): ApertureT3Mount {
  const listeners = new Set<(turns: ReadonlyArray<ApertureTurn>) => void>();
  const now = { turns: [] as ReadonlyArray<ApertureTurn> };
  const send = options.send;
  const storage = createDomStorage(window.localStorage, "aperture-t3:");
  const host = createDomHostAdapter({
    feed: {
      subscribe: (listener) => {
        listeners.add(listener);
        listener(now.turns);
        return () => void listeners.delete(listener);
      },
    },
    send: send ?? (() => {}),
    storage,
  });
  const adapter = send ? host : { ...host, subscribeSelection: () => () => {} };
  const mount = mountAperture(adapter, { threadKey: options.threadKey, renderMermaid });
  return {
    setTurns: (turns) => {
      now.turns = turns;
      for (const listener of listeners) listener(turns);
    },
    undoneIds: () => {
      try {
        const ids: unknown = JSON.parse(storage.get(`aperture:undone:v1:${options.threadKey}`) ?? "[]");
        return new Set(Array.isArray(ids) ? ids.filter((id): id is string => typeof id === "string") : []);
      } catch {
        return new Set();
      }
    },
    subscribeStored: storage.subscribe,
    dispose: mount.dispose,
  };
}

/** The messages that fold into the turn they edit, so T3 gives them no row of their own. */
export function foldedTurnIds(turns: ReadonlyArray<ApertureTurn>): ReadonlySet<string> {
  return projectApertureTurns(turns, new Set(), extractBlockquoteCitation).hiddenTurnIds;
}
