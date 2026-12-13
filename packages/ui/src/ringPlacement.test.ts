import { describe, expect, it } from "vitest";

import { dialCoversSelection, placeRing, ringScale } from "./ringPlacement";

const viewport = { width: 1440, height: 900 };
const dial = { width: 190, height: 260 };
const ring = { width: 490, height: 260 };
const line = 23;
const place = (anchor: { left: number; top: number; width: number; height: number }, view = viewport) =>
  placeRing({ anchor, focusLeft: anchor.left + anchor.width, line, dial, ring, viewport: view, margin: 12 });

describe("ring size", () => {
  it("takes a fifth of the shorter side of a wide reading column", () => {
    expect(ringScale({ width: 1100, height: 1400 })).toBeCloseTo((0.2 * 1100) / 236);
  });

  it("stops shrinking where its labels would stop being readable", () => {
    expect(ringScale({ width: 732, height: 900 })).toBe(0.8);
    expect(ringScale({ width: 320, height: 600 })).toBe(0.8);
  });

  it("is never larger than it is drawn", () => {
    expect(ringScale({ width: 4000, height: 3000 })).toBe(1);
  });
});

describe("ring placement", () => {
  it("opens below the selection, one line clear of it, centred under where it ends", () => {
    const anchor = { left: 400, top: 170, width: 300, height: 23 };
    expect(place(anchor)).toEqual({ left: 700 - 95, top: 170 + 23 + 23, side: "below" });
  });

  it("opens above a selection near the bottom edge", () => {
    const anchor = { left: 400, top: 700, width: 300, height: 46 };
    const at = place(anchor);
    expect(at.side).toBe("above");
    expect(at.top + dial.height).toBe(700 - 23);
  });

  it("opens beside a selection that leaves no room above or below", () => {
    const anchor = { left: 300, top: 150, width: 400, height: 640 };
    const at = place(anchor);
    expect(at).toMatchObject({ side: "beside", left: 300 + 400 + 23 });
  });

  it("keeps the whole ring, panel column included, inside the left and right edges", () => {
    expect(place({ left: 1300, top: 100, width: 100, height: 23 }).left).toBe(1440 - 12 - ring.width);
    expect(place({ left: 0, top: 100, width: 20, height: 23 }).left).toBe(12);
  });

  it("never covers the selection or the lines right around it when any side has room", () => {
    for (let top = 0; top <= 880; top += 20) {
      for (const height of [23, 46, 92, 230, 460]) {
        for (const left of [0, 200, 384, 700, 1100]) {
          const anchor = { left, top, width: 330, height };
          const at = place(anchor);
          const fitsSomewhere =
            top + height + line + dial.height <= 900 - 12 ||
            top - line - dial.height >= 12 ||
            left + 330 + line + ring.width <= 1440 - 12 ||
            left - line - dial.width >= 12;
          if (fitsSomewhere) expect(dialCoversSelection(at, dial, anchor, line), JSON.stringify({ anchor, at })).toBe(false);
        }
      }
    }
  });

  it("stays on screen in a window too small to hold it clear of the selection", () => {
    const small = { width: 500, height: 300 };
    const at = place({ left: 20, top: 100, width: 460, height: 92 }, small);
    expect(at.top).toBe(300 - 12 - dial.height);
    expect(at.left).toBeGreaterThanOrEqual(12);
  });
});
