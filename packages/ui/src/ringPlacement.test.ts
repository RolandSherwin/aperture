import { describe, expect, it } from "vitest";

import { dialAt, dialCoversSelection, placeRing } from "./ringPlacement";
import { DIAL_PX } from "./skins/optical";

const viewport = { width: 1440, height: 900 };
const column = { left: 384, top: 150, width: 732, height: 220 };
const dial = { width: DIAL_PX, height: DIAL_PX + 50 };
const ring = { width: dial.width + 12 + 288, height: dial.height };
const line = 17;
const selection = (top: number, left = 500, width = 300) => ({
  anchor: { left, top, width, height: line },
  focus: { left: left + width, top, height: line },
});
/** A page whose only text is the reading column, the whole height of the window. */
const columnText = (box: { left: number; top: number; width: number; height: number }) => {
  const from = Math.max(box.left, column.left);
  const to = Math.min(box.left + box.width, column.left + column.width);
  return Math.max(0, to - from) / box.width;
};
/** A page whose text is the reply alone: the column is empty above and below it. */
const replyText = (box: { left: number; top: number; width: number; height: number }) => {
  const from = Math.max(box.top, column.top);
  const to = Math.min(box.top + box.height, column.top + column.height);
  return columnText(box) * (Math.max(0, to - from) / box.height);
};

describe("ring placement", () => {
  it("goes after the reply's end when that is empty and near", () => {
    const at = placeRing({ ...selection(330), column, dial, ring, viewport, margin: 12, covered: replyText });

    expect(at.side).toBe("after");
    expect(at.top).toBeGreaterThanOrEqual(column.top + column.height);
    expect(replyText({ ...dialAt(at, dial, ring), ...dial })).toBe(0);
  });

  it("goes into the margin beside the column, level with the selection's end, when the column is all text", () => {
    const at = placeRing({ ...selection(400), column: { ...column, top: -400, height: 2000 }, dial, ring, viewport, margin: 12, covered: columnText });
    const spot = dialAt(at, dial, ring);

    expect(at.side).toBe("margin");
    expect(spot.left).toBeGreaterThanOrEqual(column.left + column.width);
    expect(spot.top + dial.height / 2).toBeCloseTo(400 + line / 2);
    // The panel has no room after the dial there, so it opens before it and the dial keeps its spot.
    expect(at.panel).toBe("before");
    expect(at.left + ring.width).toBeLessThanOrEqual(viewport.width - 12);
  });

  it("covers text only when the window has no empty spot, and then stays clear of the selection", () => {
    const narrow = { width: 760, height: 900 };
    const wide = { left: 12, top: -400, width: 736, height: 2000 };
    const at = placeRing({ ...selection(400, 100, 300), column: wide, dial, ring, viewport: narrow, margin: 12, covered: () => 1 });

    expect(at.side).toBe("below");
    expect(dialCoversSelection(dialAt(at, dial, ring), dial, selection(400, 100, 300).anchor, line)).toBe(false);
  });

  it("stays inside the host's pane: a sidebar's empty space is not the reader's margin", () => {
    const pane = { left: 256, top: 52, width: 1184, height: 700 };
    const all = { ...column, top: -400, height: 2000 };
    // The selection ends near the column's left edge, so the left margin is the nearer one.
    const at = placeRing({ ...selection(400, 384, 60), column: all, pane, dial, ring, viewport, margin: 12, covered: columnText });
    const spot = dialAt(at, dial, ring);

    expect(at.side).toBe("margin");
    expect(spot.left).toBeGreaterThanOrEqual(column.left + column.width);
    expect(placeRing({ ...selection(400, 384, 60), column: all, dial, ring, viewport, margin: 12, covered: columnText }).left).toBeLessThan(column.left);
  });

  it("takes the nearer of two spots that cover the same", () => {
    const at = placeRing({ ...selection(400), column, dial, ring, viewport, margin: 12 });

    expect(at.side).toBe("below");
    expect(at.top).toBe(400 + line + line);
  });

  it("keeps the outer arc's reach off the selection and the text above it", () => {
    const reach = 36;
    const picked = selection(400);
    const at = placeRing({ ...picked, column, dial, ring, viewport, margin: 12, reach });
    const spot = dialAt(at, dial, ring);

    expect(at.side).toBe("below");
    expect(spot.top - reach).toBeGreaterThanOrEqual(picked.anchor.top + line + line);
    // With room only above, the arc stays a reach clear of the selection's line there too.
    const low = selection(900 - 12 - line - 5);
    const up = dialAt(placeRing({ ...low, dial, ring, viewport, margin: 12, reach }), dial, ring);
    expect(up.top + dial.height + reach).toBeLessThanOrEqual(low.anchor.top - line);
  });

  it("never covers the selection or the lines around it, and stays in the window, wherever a spot fits", () => {
    for (let top = 20; top < 860; top += 37) {
      for (let left = 384; left < 1000; left += 97) {
        const picked = selection(top, left, 110);
        const at = placeRing({ ...picked, column, dial, ring, viewport, margin: 12, covered: columnText });
        const spot = dialAt(at, dial, ring);
        expect(dialCoversSelection(spot, dial, picked.anchor, line)).toBe(false);
        expect(spot.left).toBeGreaterThanOrEqual(12);
        expect(spot.top).toBeGreaterThanOrEqual(12);
        expect(spot.left + dial.width).toBeLessThanOrEqual(viewport.width - 12);
        expect(spot.top + dial.height).toBeLessThanOrEqual(viewport.height - 12);
      }
    }
  });
});
