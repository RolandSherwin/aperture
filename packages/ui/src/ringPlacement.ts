import { RING_SIZE } from "@aperture/core";

export interface RingBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

export type RingSide = "below" | "above" | "beside";

/** The dial takes at most this share of the shorter side of the column the selection is read in. */
export const RING_COLUMN_SHARE = 0.2;
/** Below this the petals' 12px labels stop being readable, so the dial stops shrinking here. */
export const RING_MIN_SCALE = 0.8;

/**
 * How much the dial is scaled down from its drawn size: a fifth of the reading column's shorter
 * side, never larger than drawn and never so small that its labels cannot be read.
 */
export function ringScale(column: Size): number {
  const wanted = (RING_COLUMN_SHARE * Math.min(column.width, column.height)) / RING_SIZE;
  return Math.max(RING_MIN_SCALE, Math.min(1, wanted));
}

const overlaps = (a: RingBox, b: RingBox) =>
  a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;

/** The selection with the lines right around it: the ring's dial never covers this. */
export const keepClear = (anchor: RingBox, line: number): RingBox => ({
  left: anchor.left,
  top: anchor.top - line,
  width: anchor.width,
  height: anchor.height + line * 2,
});

/**
 * Where the ring's top-left corner goes. The dial (its first column) sits below the selection with
 * one line left clear, centred under the point the selection ends at; above it when only that side
 * has room; beside it when neither has. `ring` is the whole box, panel column included, and stays
 * inside the viewport. Only a window too small to hold the dial anywhere lets it touch the selection.
 */
export function placeRing(input: {
  readonly anchor: RingBox;
  /** The x the selection ends at; the dial is centred on it. */
  readonly focusLeft: number;
  /** The height of one line of the selected text. */
  readonly line: number;
  readonly dial: Size;
  readonly ring: Size;
  readonly viewport: Size;
  readonly margin: number;
}): { readonly left: number; readonly top: number; readonly side: RingSide } {
  const { anchor, line, dial, ring, viewport, margin } = input;
  const within = (value: number, size: number, limit: number) => Math.max(margin, Math.min(value, limit - margin - size));
  const left = within(input.focusLeft - dial.width / 2, ring.width, viewport.width);
  const below = anchor.top + anchor.height + line;
  if (below + dial.height <= viewport.height - margin) return { left, top: below, side: "below" };
  const above = anchor.top - line - dial.height;
  if (above >= margin) return { left, top: above, side: "above" };
  const top = within(anchor.top + anchor.height / 2 - dial.height / 2, dial.height, viewport.height);
  const right = anchor.left + anchor.width + line;
  if (right + ring.width <= viewport.width - margin) return { left: right, top, side: "beside" };
  const before = anchor.left - line - dial.width;
  if (before >= margin) return { left: before, top, side: "beside" };
  return { left, top: within(below, dial.height, viewport.height), side: "below" };
}

/** True when the dial at `at` covers the selection or the lines right around it. */
export const dialCoversSelection = (at: { readonly left: number; readonly top: number }, dial: Size, anchor: RingBox, line: number) =>
  overlaps({ left: at.left, top: at.top, ...dial }, keepClear(anchor, line - 0.5));
