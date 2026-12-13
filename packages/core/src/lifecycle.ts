import { apertureBlockquote, type ApertureEditRequest, encodeApertureInPlacePrompt } from "./codec.ts";
import { locateCitedSpan } from "./markdownSpans.ts";
import type { ApertureProjectedEffect } from "./projection.ts";

/**
 * The ring and a passage have one written lifecycle. The ring belongs to the page's one selection;
 * each edit on a passage moves through its own phases. Every case the UI meets is a row here.
 *
 * Ring:    none ──select──▶ selected ──open──▶ open
 *          selected|open ──escape | clickAway | scrollOut | blur | act──▶ none (that passage is put away)
 *          any ──deselect──▶ none          any ──select(another passage)──▶ selected
 * A passage put away stays away while it is still the selection; selecting anything else brings the
 * ring back. The ring is never open without a selection, and never shown for a passage put away.
 */
export type ApertureRingKind = "none" | "selected" | "open";

export type ApertureRingState =
  | { readonly kind: "none"; readonly putAway: string | null }
  | { readonly kind: "selected"; readonly passage: string }
  | { readonly kind: "open"; readonly passage: string; readonly fromHandle: boolean };

export type ApertureRingEvent =
  | { readonly type: "select"; readonly passage: string }
  | { readonly type: "deselect" }
  | { readonly type: "open"; readonly fromHandle: boolean }
  | { readonly type: "escape" }
  | { readonly type: "clickAway" }
  | { readonly type: "scrollOut" }
  | { readonly type: "blur" }
  | { readonly type: "act" };

export type ApertureRingEventType = ApertureRingEvent["type"];

/**
 * Where each event takes a ring that stands at a selection. With nothing standing (`none`) every event
 * but a selection changes nothing; selecting and deselecting are decided before this table, in `ringNext`.
 */
export type ApertureRingMove = "keep" | "open" | "putAway" | "none";
export const APERTURE_RING_TRANSITIONS: Readonly<
  Record<"selected" | "open", Readonly<Record<Exclude<ApertureRingEventType, "select" | "deselect">, ApertureRingMove>>>
> = {
  selected: { open: "open", escape: "putAway", clickAway: "putAway", scrollOut: "putAway", blur: "putAway", act: "putAway" },
  open: { open: "keep", escape: "putAway", clickAway: "putAway", scrollOut: "putAway", blur: "putAway", act: "putAway" },
};

export const APERTURE_RING_START: ApertureRingState = { kind: "none", putAway: null };

const passageOf = (state: ApertureRingState) => (state.kind === "none" ? null : state.passage);

export function ringNext(
  state: ApertureRingState,
  event: ApertureRingEvent,
  transitions: typeof APERTURE_RING_TRANSITIONS = APERTURE_RING_TRANSITIONS,
): ApertureRingState {
  if (event.type === "select") {
    // The same selection read again (it moved with a scroll) changes nothing, nor does one put away.
    if (passageOf(state) === event.passage) return state;
    if (state.kind === "none" && state.putAway === event.passage) return state;
    return { kind: "selected", passage: event.passage };
  }
  // Nothing selected forgets what was put away: selecting that passage again is a new selection.
  if (event.type === "deselect") return APERTURE_RING_START;
  if (state.kind === "none") return state;
  const move = transitions[state.kind][event.type];
  if (move === "putAway") return { kind: "none", putAway: state.passage };
  if (move === "none") return APERTURE_RING_START;
  if (move === "open" && event.type === "open" && state.kind === "selected") {
    return { kind: "open", passage: state.passage, fromHandle: event.fromHandle };
  }
  return state;
}

/**
 * One edit's phase on its passage:
 *   held ──the passage frees──▶ working ──reply ends well──▶ landed ──settle──▶ settled
 *                               working ──fails or ends empty──▶ failed
 *   landed | settled | failed ──undo──▶ undone ──redo──▶ back
 * `held` belongs to an edit not sent yet, waiting behind another on the same passage.
 */
export type AperturePassagePhase = "working" | "landed" | "settled" | "failed" | "undone";

/** How long a landed edit shows its settle before it becomes the quiet bar. */
export const APERTURE_LANDED_MS = 450;

export function passagePhase(
  effect: Pick<ApertureProjectedEffect, "streaming" | "undone" | "notice" | "replyText">,
  landedAgoMs: number | null,
): AperturePassagePhase {
  if (effect.undone) return "undone";
  if (effect.streaming) return "working";
  if (!effect.replyText.trim()) return "failed";
  return landedAgoMs !== null && landedAgoMs < APERTURE_LANDED_MS ? "landed" : "settled";
}

/** A second edit on a passage that is still working waits behind it; this finds what it waits on. */
export function workingEditOn(
  effects: ReadonlyArray<ApertureProjectedEffect>,
  edit: { readonly targetId: string; readonly citedText: string },
): ApertureProjectedEffect | null {
  const quote = edit.citedText.replace(/\s+/gu, " ").trim();
  const overlaps = (effect: ApertureProjectedEffect) => {
    const cited = effect.citedText.replace(/\s+/gu, " ").trim();
    const reply = effect.replyText.replace(/\s+/gu, " ").trim();
    return (
      cited.includes(quote) ||
      quote.includes(cited) ||
      (reply.length > 0 && (reply.includes(quote) || quote.includes(reply)))
    );
  };
  return (
    effects.find(
      (effect) => effect.target === edit.targetId && effect.streaming && !effect.undone && effect.mode === "replace" && overlaps(effect),
    ) ?? null
  );
}

/**
 * A held edit goes once the edit it waited for has landed. If that edit rewrote the very text the held
 * one quotes, the held one now acts on what was written in its place, in the passage's current version.
 * It is unchanged when its quote is still there, and null when neither can be found (it is then shown
 * as failed rather than sent to rewrite the wrong text).
 */
export function recitedEdit(edit: ApertureEditRequest, current: string, written: string): ApertureEditRequest | null {
  const still = locateCitedSpan(current, edit.citedText, edit.marker.start);
  if (still) return edit;
  const text = written.trim();
  const span = text ? locateCitedSpan(current, text, edit.marker.start) : null;
  if (!span) return null;
  const citedText = current.slice(span.start, span.end);
  const marker = { ...edit.marker, start: span.start, end: span.end };
  const instruction = edit.note ? `${edit.instruction}\n\n${edit.note}` : edit.instruction;
  return {
    ...edit,
    marker,
    citedText,
    prompt: encodeApertureInPlacePrompt({ marker, citation: `${apertureBlockquote(citedText)}\n\n`, citedText, instruction }),
  };
}

/**
 * What of a reply stands in the passage while its run goes on. Before a tool step starts, an agent's
 * preamble looks like any message, so only finished paragraphs show: an answer grows a paragraph at a
 * time and a one-line preamble never shows. Once the run has ended, the whole reply shows.
 */
export function shownWhileStreaming(text: string, ended: boolean): string {
  if (ended) return text.trim();
  const finished = text.lastIndexOf("\n\n");
  return finished === -1 ? "" : text.slice(0, finished).trim();
}
