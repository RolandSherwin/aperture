import { describe, expect, it } from "vitest";

import { placeRing, ringSide } from "./ringPlacement";

const viewport = { width: 1440, height: 900 };
const ring = { width: 240, height: 300 };

describe("ring placement", () => {
  it("opens below a selection with room under it", () => {
    const anchor = { left: 400, top: 170, width: 300, height: 40 };
    expect(ringSide(anchor, ring.height, viewport.height, 12)).toBe("below");
    expect(placeRing(anchor, ring, viewport, "below", 12)).toEqual({ left: 550, top: 222 });
  });

  it("opens above a selection near the bottom edge, so no petal falls off the window", () => {
    const anchor = { left: 400, top: 650, width: 300, height: 45 };
    expect(ringSide(anchor, ring.height, viewport.height, 12)).toBe("above");
    const at = placeRing(anchor, ring, viewport, "above", 12);
    expect(at.top + ring.height).toBe(638);
    expect(at.top).toBeGreaterThanOrEqual(12);
  });

  it("stays below and slides up when neither side can hold it", () => {
    const anchor = { left: 400, top: 200, width: 300, height: 600 };
    expect(ringSide(anchor, ring.height, viewport.height, 12)).toBe("below");
    expect(placeRing(anchor, ring, viewport, "below", 12).top).toBe(900 - 12 - 300);
  });

  it("keeps the ring inside the right and left edges", () => {
    expect(placeRing({ left: 1380, top: 100, width: 40, height: 20 }, ring, viewport, "below", 12).left).toBe(1440 - 12 - 240);
    expect(placeRing({ left: -80, top: 100, width: 40, height: 20 }, ring, viewport, "below", 12).left).toBe(12);
  });
});
