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

/** Where the dial went: in the margin beside the column, after the reply's end, or below or above the selection. */
export type RingSide = "margin" | "after" | "below" | "above";

/** The dial takes at most this share of the shorter side of the column the selection is read in. */
export const RING_COLUMN_SHARE = 0.2;
/** Below this the petals' 12px labels stop being readable, so the labelled dial is not drawn smaller. */
export const RING_MIN_SCALE = 0.8;
/** The compact dial: icons only, an action named beside its petal on hover or focus. */
export const RING_COMPACT_SIZE = 146;

/**
 * How the dial is drawn for a reading column. It may take a fifth of the column's shorter side. Where
 * that still leaves the labels readable the labelled dial is scaled to it; where it does not, the
 * compact dial is drawn at its own size instead of shrinking the labels past reading.
 */
export function ringFit(column: Size): { readonly compact: boolean; readonly scale: number } {
  const wanted = (RING_COLUMN_SHARE * Math.min(column.width, column.height)) / RING_SIZE;
  return wanted < RING_MIN_SCALE ? { compact: true, scale: RING_MIN_SCALE } : { compact: false, scale: Math.min(1, wanted) };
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

/** How much a spot's distance from the selection's end weighs against the text it would cover. */
const DISTANCE_WEIGHT = 0.25;

/**
 * Where the ring goes. The dial looks for the spot that covers the least of the page: the margin
 * beside the reading column level with the selection's end, the space after the reply's end, or
 * below or above the selection with one line left clear. Among spots that cover the same, the one
 * nearest the selection's end wins, so the ring stays attached to what it acts on. The dial never
 * covers the selection or the lines right around it unless the window holds it nowhere else.
 *
 * `ring` is the whole box: the dial and the panel column beside it. The panel opens after the dial
 * when the window has room there and before it when not, so the dial keeps its spot.
 */
export function placeRing(input: {
  readonly anchor: RingBox;
  /** The end of the selection: the handle stands here and the dial stays near it. */
  readonly focus: { readonly left: number; readonly top: number; readonly height: number };
  /** The reading column the selection is in. */
  readonly column?: RingBox | undefined;
  /** The pane of the host the column scrolls in; the dial stays inside it. */
  readonly pane?: RingBox | undefined;
  readonly dial: Size;
  readonly ring: Size;
  readonly viewport: Size;
  readonly margin: number;
  /** The share of a box, 0 to 1, that text or controls of the page stand under. */
  readonly covered?: ((box: RingBox) => number) | undefined;
}): { readonly left: number; readonly top: number; readonly side: RingSide; readonly panel: "after" | "before" } {
  const { anchor, focus, column, dial, ring, viewport, margin } = input;
  const line = focus.height;
  const within = (value: number, size: number, limit: number, from = 0) => Math.max(from + margin, Math.min(value, limit - margin - size));
  // The dial's room: the window, and inside it the host's pane when the host has one.
  const pane = input.pane ?? { left: 0, top: 0, ...viewport };
  const room = {
    left: Math.max(0, pane.left),
    top: Math.max(0, pane.top),
    right: Math.min(viewport.width, pane.left + pane.width),
    bottom: Math.min(viewport.height, pane.top + pane.height),
  };
  const under = within(focus.left - dial.width / 2, dial.width, room.right, room.left);
  const level = within(focus.top + line / 2 - dial.height / 2, dial.height, room.bottom, room.top);
  const below = anchor.top + anchor.height + line;
  const spots: Array<{ readonly left: number; readonly top: number; readonly side: RingSide }> = [
    { left: under, top: below, side: "below" },
    { left: under, top: anchor.top - line - dial.height, side: "above" },
  ];
  if (column) {
    spots.push(
      { left: under, top: column.top + column.height + line, side: "after" },
      { left: column.left + column.width + line, top: level, side: "margin" },
      { left: column.left - line - dial.width, top: level, side: "margin" },
    );
  }
  const clear = keepClear(anchor, line - 0.5);
  const diagonal = Math.hypot(viewport.width, viewport.height) || 1;
  let best: { readonly spot: (typeof spots)[number]; readonly cost: number } | null = null;
  for (const spot of spots) {
    const box = { left: spot.left, top: spot.top, ...dial };
    const inside =
      box.left >= room.left + margin && box.top >= room.top + margin && box.left + box.width <= room.right - margin && box.top + box.height <= room.bottom - margin;
    if (!inside || overlaps(box, clear)) continue;
    const away = Math.hypot(box.left + box.width / 2 - focus.left, box.top + box.height / 2 - (focus.top + line / 2));
    const cost = (input.covered?.(box) ?? 0) + (DISTANCE_WEIGHT * away) / diagonal;
    if (!best || cost < best.cost) best = { spot, cost };
  }
  // A window that holds the dial nowhere clear keeps it inside the window, under the selection's end.
  const spot = best?.spot ?? { left: under, top: within(below, dial.height, room.bottom, room.top), side: "below" as const };
  const panel = ring.width - dial.width;
  if (spot.left + ring.width <= viewport.width - margin) return { ...spot, panel: "after" };
  if (spot.left - panel >= margin) return { ...spot, left: spot.left - panel, panel: "before" };
  return { ...spot, left: within(spot.left, ring.width, viewport.width), panel: "after" };
}

/** The dial's own corner for a placed ring box. */
export const dialAt = (at: { readonly left: number; readonly top: number; readonly panel: "after" | "before" }, dial: Size, ring: Size) => ({
  left: at.panel === "before" ? at.left + ring.width - dial.width : at.left,
  top: at.top,
});

/** True when the dial at `at` covers the selection or the lines right around it. */
export const dialCoversSelection = (at: { readonly left: number; readonly top: number }, dial: Size, anchor: RingBox, line: number) =>
  overlaps({ left: at.left, top: at.top, ...dial }, keepClear(anchor, line - 0.5));
