import { type ApertureTurn, type ApertureTurnOverlay, extractBlockquoteCitation, projectApertureTurns } from "@aperture/core";
import { APERTURE_SLOT_ATTR, APERTURE_TURN_ATTR, type ApertureTurnFeed, matchHostText } from "@aperture/ui";

import { messageMarkdown, messageText } from "./messageMarkdown";

/** Hermes Desktop's transcript marks each message with its id, its role and, while it streams, a flag. */
export const HERMES_MESSAGE_SELECTOR = "[data-message-id]";
const STREAMING = '[data-message-streaming]:not([data-message-streaming="false"])';
/** The message's own text, without the host's toolbar beside it. */
const CONTENT = '[data-slot="aui_assistant-message-content"], [data-slot="aui_user-message-text"]';

/** On a message Aperture shows an edited copy of: the host's own children are hidden. */
const HIDE_ORIGINAL_ATTR = "data-aperture-hide-original";
/** On a message the Projection folds into the turn it edits (an In-place edit and its reply). */
const FOLDED_ATTR = "data-aperture-folded";
const STYLE_ID = "aperture-hermes-transcript";
const STYLE = `[${HIDE_ORIGINAL_ATTR}] > :not([${APERTURE_SLOT_ATTR}]) { display: none !important; }
[${FOLDED_ATTR}] { display: none !important; }`;

const ROLES: Readonly<Record<string, ApertureTurn["role"]>> = { user: "user", assistant: "assistant" };

function roleOf(message: Element): ApertureTurn["role"] {
  const role = message.getAttribute("data-role") ?? message.closest("[data-role]")?.getAttribute("data-role") ?? "";
  return ROLES[role] ?? "activity";
}

const isSlot = (element: Element) => element.hasAttribute(APERTURE_SLOT_ATTR);

/** The turns the transcript shows now, oldest first, each message marked as an Aperture turn. */
export function readTranscript(root: ParentNode): ApertureTurn[] {
  return [...root.querySelectorAll<HTMLElement>(HERMES_MESSAGE_SELECTOR)].map((message) => {
    const id = message.getAttribute("data-message-id")!;
    if (message.getAttribute(APERTURE_TURN_ATTR) !== id) message.setAttribute(APERTURE_TURN_ATTR, id);
    const content = message.querySelector(CONTENT) ?? message;
    const streaming = message.matches(STREAMING) || message.querySelector(STREAMING) !== null;
    const role = roleOf(message);
    // A user's message shows as typed, so its text is read line for line; a reply is read back to its Markdown.
    const text = role === "user" ? messageText(content, isSlot) : messageMarkdown(content, isSlot);
    return { id, role, text, streaming, meta: { messageId: id } };
  });
}

const sameTurns = (a: ReadonlyArray<ApertureTurn>, b: ReadonlyArray<ApertureTurn>) =>
  a.length === b.length && a.every((turn, index) => {
    const other = b[index]!;
    return turn.id === other.id && turn.role === other.role && turn.text === other.text && turn.streaming === other.streaming;
  });

export interface HermesTranscript {
  readonly feed: ApertureTurnFeed;
  /** Reads the transcript again now (a turn ended, the focused chat changed). */
  readonly refresh: () => void;
  readonly mountTurnOverlay: (turnId: string) => ApertureTurnOverlay<HTMLElement> | null;
  /** The visible conversation up to and including `turnId`, as plain role-labelled text. */
  readonly contextUpTo: (turnId: string | null) => string;
  readonly dispose: () => void;
}

/**
 * The Turn feed over Hermes's rendered transcript. A MutationObserver (not a poll) re-reads it once a
 * frame while messages arrive or stream; listeners hear only real changes. Messages the Projection
 * folds into the turn they edit are hidden, so the thread reads as the edited answer alone.
 */
export function createHermesTranscript(doc: Document, undoneIds: () => ReadonlySet<string>): HermesTranscript {
  const listeners = new Set<(turns: ReadonlyArray<ApertureTurn>) => void>();
  let turns: ReadonlyArray<ApertureTurn> = [];
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    style.textContent = STYLE;
    doc.head.append(style);
  }
  const fold = () => {
    const hidden = projectApertureTurns(turns, undoneIds(), extractBlockquoteCitation).hiddenTurnIds;
    for (const message of doc.querySelectorAll(HERMES_MESSAGE_SELECTOR)) {
      message.toggleAttribute(FOLDED_ATTR, hidden.has(message.getAttribute("data-message-id")!));
    }
  };
  const refresh = () => {
    const next = readTranscript(doc);
    if (sameTurns(turns, next)) return;
    turns = next;
    fold();
    for (const listener of listeners) listener(turns);
  };
  let frame = 0;
  const observer = new MutationObserver(() => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      refresh();
    });
  });
  observer.observe(doc.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-message-id", "data-message-streaming", "data-role"] });
  refresh();
  return {
    feed: {
      subscribe: (listener) => {
        listeners.add(listener);
        listener(turns);
        return () => void listeners.delete(listener);
      },
    },
    refresh,
    mountTurnOverlay: (turnId) => {
      const message = doc.querySelector<HTMLElement>(`[${APERTURE_TURN_ATTR}="${CSS.escape(turnId)}"]`);
      if (!message) return null;
      const slot = [...message.children].find(isSlot) as HTMLElement | undefined ?? doc.createElement("div");
      if (!slot.isConnected) {
        slot.setAttribute(APERTURE_SLOT_ATTR, "");
        message.append(slot);
      }
      // The edited copy takes the host's type (font, size, leading, block gap), measured on its own copy.
      const content = message.querySelector(CONTENT);
      if (content) matchHostText(slot, content);
      return {
        container: slot,
        setOriginalHidden: (hidden) => message.toggleAttribute(HIDE_ORIGINAL_ATTR, hidden),
        dispose: () => {
          message.removeAttribute(HIDE_ORIGINAL_ATTR);
          slot.remove();
        },
      };
    },
    contextUpTo: (turnId) => {
      const end = turnId ? turns.findIndex((turn) => turn.id === turnId) : turns.length - 1;
      return turns
        .slice(0, end === -1 ? turns.length : end + 1)
        .filter((turn) => turn.role !== "activity")
        .map((turn) => `${turn.role === "user" ? "User" : "Assistant"}:\n${turn.text}`)
        .join("\n\n");
    },
    dispose: () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      listeners.clear();
      doc.getElementById(STYLE_ID)?.remove();
      for (const message of doc.querySelectorAll(`[${FOLDED_ATTR}], [${HIDE_ORIGINAL_ATTR}]`)) {
        message.removeAttribute(FOLDED_ATTR);
        message.removeAttribute(HIDE_ORIGINAL_ATTR);
      }
    },
  };
}
