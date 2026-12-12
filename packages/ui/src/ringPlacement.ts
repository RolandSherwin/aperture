export interface RingBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export type RingSide = "below" | "above";

/** The side of the selection the ring opens on: below it, unless only the space above can hold it. */
export function ringSide(anchor: RingBox, ringHeight: number, viewportHeight: number, margin: number): RingSide {
  const fitsBelow = anchor.top + anchor.height + margin + ringHeight <= viewportHeight - margin;
  const fitsAbove = anchor.top - margin - ringHeight >= margin;
  return !fitsBelow && fitsAbove ? "above" : "below";
}

/**
 * Where the ring's top-left corner goes: centred on the selection's middle and on `side` of it,
 * then pulled back inside the viewport so no control is cut off by an edge.
 */
export function placeRing(
  anchor: RingBox,
  ring: { readonly width: number; readonly height: number },
  viewport: { readonly width: number; readonly height: number },
  side: RingSide,
  margin: number,
): { readonly left: number; readonly top: number } {
  const wanted = {
    left: anchor.left + anchor.width / 2,
    top: side === "above" ? anchor.top - margin - ring.height : anchor.top + anchor.height + margin,
  };
  const within = (value: number, size: number, limit: number) => Math.max(margin, Math.min(value, limit - margin - size));
  return { left: within(wanted.left, ring.width, viewport.width), top: within(wanted.top, ring.height, viewport.height) };
}
