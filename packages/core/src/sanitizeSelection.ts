/**
 * Selected text is untrusted: a page can hide instructions where the reader cannot see them and the
 * model can. Before selected text goes into a prompt this keeps only what the reader saw:
 * - segments the host found hidden (`display: none`, `aria-hidden`, zero size, off-screen, clipped);
 * - invisible characters: zero-width spaces, word joiners, soft hyphens, byte-order marks, bidi
 *   embeddings, overrides and isolates, Unicode tag characters and the supplementary variation
 *   selectors that smuggle bytes, and C0 controls other than tab and newline;
 * - HTML comments, so a page cannot forge an Aperture Marker inside a cited passage.
 * Joiners that shape visible text (ZWJ, ZWNJ, LRM, RLM, emoji variation selectors) are kept.
 * Pure: the host reads the DOM and passes segments; this reads no DOM.
 */
export interface ApertureTextSegment {
  readonly text: string;
  readonly hidden: boolean;
}

export interface ApertureSanitizedText {
  readonly text: string;
  /** How many UTF-16 units each rule removed, for the Trail: counts only, never the text. */
  readonly removed: { readonly hidden: number; readonly invisible: number; readonly comments: number };
}

const INVISIBLE =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u00AD\u180E\u200B\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu;
/** An unclosed comment runs to the end, as a browser would read it. */
const COMMENT = /<!--[\s\S]*?(?:-->|$)/gu;

export function sanitizeApertureText(input: string | ReadonlyArray<ApertureTextSegment>): ApertureSanitizedText {
  const segments = typeof input === "string" ? [{ text: input, hidden: false }] : input;
  const shown = segments.filter((segment) => !segment.hidden).map((segment) => segment.text).join("");
  const hidden = segments.reduce((total, segment) => total + (segment.hidden ? segment.text.length : 0), 0);
  const visible = shown.replace(INVISIBLE, "");
  const text = visible.replace(COMMENT, "");
  return {
    text,
    removed: { hidden, invisible: shown.length - visible.length, comments: visible.length - text.length },
  };
}
