import { describe, expect, it } from "vitest";

import {
  RING_INNER_RADIUS,
  RING_OUTER_RADIUS,
  RING_PENCIL_LABEL_CLEARANCE,
  computeRingGeometry,
} from "./ringGeometry.ts";

const CENTER = { x: RING_OUTER_RADIUS, y: RING_OUTER_RADIUS };
const PENCIL_HALF = 12;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

describe("computeRingGeometry", () => {
  it.each([4, 5, 6, 7, 8])(
    "spaces %i petals evenly from the top with every pencil outside the rim",
    (count) => {
      const petals = computeRingGeometry(count);

      expect(petals).toHaveLength(count);
      expect(petals.map((petal) => petal.angle)).toEqual(
        Array.from({ length: count }, (_, index) => (index * 360) / count),
      );
      expect(petals[0]!.label.x).toBeCloseTo(CENTER.x);
      expect(petals[0]!.label.y).toBeLessThan(CENTER.y);
      for (const petal of petals) {
        const labelRadius = distance(petal.label, CENTER);
        expect(labelRadius).toBeGreaterThan(RING_INNER_RADIUS);
        expect(labelRadius).toBeLessThan(RING_OUTER_RADIUS);
        for (const pencil of [petal.pencil, petal.fan(3).pencil, petal.fan(4).pencil]) {
          expect(distance(pencil, CENTER) - PENCIL_HALF).toBeGreaterThanOrEqual(RING_OUTER_RADIUS);
          for (const other of petals) {
            expect(distance(pencil, other.label)).toBeGreaterThanOrEqual(
              RING_PENCIL_LABEL_CLEARANCE,
            );
          }
        }
      }
    },
  );

  it("fans chips outside the rim and keeps the fan pencil off every chip anchor", () => {
    for (const count of [4, 5, 6, 7, 8]) {
      for (const petal of computeRingGeometry(count)) {
        const fan = petal.fan(4);
        for (const chip of fan.chips) {
          expect(distance(chip, CENTER)).toBeGreaterThan(RING_OUTER_RADIUS);
          expect(distance(fan.pencil, chip)).toBeGreaterThan(PENCIL_HALF * 2);
          expect(chip.side).toBe(chip.x >= CENTER.x - 1e-9 ? "start" : "end");
        }
      }
    }
  });

  it("caps the ring at eight petals", () => {
    expect(computeRingGeometry(11)).toHaveLength(8);
  });
});
