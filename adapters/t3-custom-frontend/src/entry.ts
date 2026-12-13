import { type ApertureTurn, extractBlockquoteCitation, projectApertureTurns } from "@aperture/core";

export { apertureReplaceDirective, shownWhileStreaming, splitAperturePrompt } from "@aperture/core";
import { apertureTrail, createDomHostAdapter, createDomStorage, createMermaidRenderer, mountAperture } from "@aperture/ui";

/** The commit this bundle was built at, baked in by its vite config; `dev` when nothing stamped it. */
declare const __APERTURE_BUILD__: string | undefined;
const BUILD = typeof __APERTURE_BUILD__ === "string" ? __APERTURE_BUILD__ : "dev";

const renderMermaid = createMermaidRenderer(() => import("mermaid").then((m) => m.default));

export interface ApertureT3Mount {
  /** The thread's user and assistant messages, oldest first; call again on every change. */
  readonly setTurns: (turns: ReadonlyArray<ApertureTurn>) => void;
  /** The ids of the edits the reader has undone in this thread (an edit's id is its request turn's id). */
  readonly undoneIds: () => ReadonlySet<string>;
  /** Calls back whenever Aperture's stored state changes, an undo or a redo among it. */
  readonly subscribeStored: (listener: () => void) => () => void;
  /** What this timeline can do now, for the trail: whether it knows its thread (without one, edits cannot start). */
  readonly noteHost: (host: { readonly threadKnown: boolean }) => void;
  readonly dispose: () => void;
}

/**
 * Mounts Aperture over T3 Code's own timeline. T3 keeps rendering every message; it marks each
 * assistant message with `data-aperture-turn`, its text with `data-aperture-original` and an empty
 * `data-aperture-slot` beside it, and sends prompts through its own send path.
 */
export function mountApertureInT3(options: {
  readonly threadKey: string;
  /** Absent in a read-only timeline: edits already made still show, and the page says the ring is off. */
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
    // A read-only view reads selections only to say the ring is off; it paints nothing on the page.
    highlightScope: send !== undefined,
  });
  const mount = mountAperture(host, { threadKey: options.threadKey, renderMermaid, canSend: send !== undefined, build: BUILD });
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
    noteHost: ({ threadKnown }) =>
      apertureTrail.record({
        kind: "host",
        step: "capabilities",
        detail: `can send: ${send ? "yes" : "no"}; thread known: ${threadKnown ? "yes" : "no, so edits cannot start"}`,
      }),
    dispose: mount.dispose,
  };
}

/** The messages that fold into the turn they edit, so T3 gives them no row of their own. */
export function foldedTurnIds(turns: ReadonlyArray<ApertureTurn>): ReadonlySet<string> {
  return projectApertureTurns(turns, new Set(), extractBlockquoteCitation).hiddenTurnIds;
}
