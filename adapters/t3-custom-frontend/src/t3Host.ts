import {
  type ApertureHostAdapter,
  type ApertureKeyEvent,
  type ApertureSelection,
  type ApertureStorage,
  type ApertureTurn,
  type ApertureTurnOverlay,
  reanchorQuote,
} from "@aperture/core";

import { extractBlockquoteCitation, formatBlockquoteCitation } from "./t3Wire";

export type T3Selection = ApertureSelection;

/** How a prompt leaves the page. T3 accepts new turns over its WebSocket RPC, not HTTP. */
export type T3Send = (prompt: string) => void;

export interface T3TurnFeed {
  readonly subscribe: (listener: (turns: ReadonlyArray<ApertureTurn>) => void) => () => void;
}

export const TURN_ATTR = "data-aperture-turn";
export const ORIGINAL_ATTR = "data-aperture-original";
export const SLOT_ATTR = "data-aperture-slot";

/** localStorage-backed key store. This adapter is the only layer allowed to touch it. */
export function createLocalStorage(storage: Storage, prefix = ""): ApertureStorage {
  const listeners = new Set<() => void>();
  return {
    get: (key) => {
      try {
        return storage.getItem(prefix + key);
      } catch {
        return null;
      }
    },
    set: (key, value) => {
      try {
        storage.setItem(prefix + key, value);
      } catch (error) {
        console.warn("[aperture] storage write failed", error);
      }
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** Builds a selection from a quote the user marked inside a turn, anchored in that turn's markdown. */
export function selectionFromQuote(input: {
  readonly turnId: string;
  readonly markdown: string;
  readonly quote: string;
  readonly context: string;
  readonly anchor?: ApertureSelection["anchor"];
}): ApertureSelection | null {
  const quote = input.quote.replace(/\s+/gu, " ").trim();
  if (!quote) return null;
  const span = reanchorQuote(input.markdown, { text: quote, start: 0, context: input.context });
  return {
    targetId: input.turnId,
    text: quote,
    start: span?.start ?? 0,
    end: span?.end ?? quote.length,
    context: input.context,
    markdown: input.markdown,
    ...(input.anchor ? { anchor: input.anchor } : {}),
  };
}

function overlaySlot(turnId: string, root: ParentNode): ApertureTurnOverlay<HTMLElement> | null {
  const turn = root.querySelector<HTMLElement>(`[${TURN_ATTR}="${CSS.escape(turnId)}"]`);
  const slot = turn?.querySelector<HTMLElement>(`[${SLOT_ATTR}]`);
  const original = turn?.querySelector<HTMLElement>(`[${ORIGINAL_ATTR}]`);
  if (!turn || !slot) return null;
  return {
    container: slot,
    setOriginalHidden: (hidden) => {
      if (original) original.hidden = hidden;
    },
    dispose: () => slot.replaceChildren(),
  };
}

/** The T3 Custom Frontend host: eight members, nothing else, and no T3 import. */
export function createT3Adapter(options: {
  readonly feed: T3TurnFeed;
  readonly send: T3Send;
  readonly root?: Document;
  readonly storage?: ApertureStorage;
}): ApertureHostAdapter<T3Selection, HTMLElement> {
  const doc = options.root ?? document;
  const turnsNow = { current: [] as ReadonlyArray<ApertureTurn> };
  return {
    subscribeTurns: (listener) => options.feed.subscribe(listener),
    subscribeSelection: (listener) => {
      const read = () => {
        const selection = doc.getSelection();
        const range = selection && !selection.isCollapsed && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
        const host = range?.commonAncestorContainer;
        const turnEl = (host instanceof Element ? host : host?.parentElement)?.closest<HTMLElement>(`[${TURN_ATTR}]`);
        const turn = turnEl ? turnsNow.current.find((entry) => entry.id === turnEl.getAttribute(TURN_ATTR)) : undefined;
        if (!range || !turnEl || !turn || turn.role !== "assistant") return listener(null);
        const rect = range.getBoundingClientRect();
        const block = (host instanceof Element ? host : host?.parentElement)?.closest("p, li, h1, h2, h3, h4, blockquote, td");
        listener(
          selectionFromQuote({
            turnId: turn.id,
            markdown: turn.text,
            quote: range.toString(),
            context: block?.textContent ?? range.toString(),
            anchor: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
          }),
        );
      };
      // The selection is resolved against the latest turns, so it follows the feed while it is watched.
      const stopFeed = options.feed.subscribe((turns) => {
        turnsNow.current = turns;
      });
      doc.addEventListener("selectionchange", read);
      return () => {
        doc.removeEventListener("selectionchange", read);
        stopFeed();
      };
    },
    send: options.send,
    mountTurnOverlay: (turnId) => overlaySlot(turnId, doc),
    subscribeKeys: (handler) => {
      const onKeyDown = (event: KeyboardEvent) => void handler(event as ApertureKeyEvent);
      doc.addEventListener("keydown", onKeyDown, true);
      return () => doc.removeEventListener("keydown", onKeyDown, true);
    },
    storage: options.storage ?? createLocalStorage(window.localStorage, "aperture-t3:"),
    formatCitation: (selection) => formatBlockquoteCitation(selection.text),
    extractCitationText: extractBlockquoteCitation,
  };
}
