import { describe, expect, it } from "vitest";

import { opticalArcLayout } from "./OpticalArc";
import { DIAL_R, aimsAtArc, ringZone } from "./OpticalRing";
import { DIAL_PX } from "./optical";

const R = DIAL_PX / 2;
const at = (radius: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return { dx: radius * Math.sin(angle), dy: -radius * Math.cos(angle) };
};
// Diagram sits at 240 degrees on the six-key dial; its options fan clockwise from there.
const layout = opticalArcLayout(240, "Diagram · S", ["Flow", "Sequence", "Table", "Mind map"]);
const optionAngle = (index: number) => (layout.segments[index]!.from + layout.segments[index]!.to) / 2;

describe("the optical ring's pointer zones", () => {
  it("ends the dial at its bezel: one pixel past it is the arc corridor", () => {
    expect(DIAL_R).toBe(R);
    expect(ringZone(0, -(R - 1), 6).zone.kind).toBe("key");
    expect(ringZone(0, -(R + 1), 6).zone.kind).toBe("arc");
  });

  it("aims at the arc wherever a straight line from the key out to one of its options crosses another key", () => {
    const fans = [
      { angle: 240, layout },
      { angle: 120, layout: opticalArcLayout(120, "Redirect · E", ["Fewer moving parts", "Riskiest step first", "Smallest shippable slice"]) },
      { angle: 120, layout: opticalArcLayout(120, "Redirect · E", ["Fewer steps", "Riskiest first"]) },
    ];
    let crossings = 0;
    for (const fan of fans) {
      for (const { from: a, to: b } of fan.layout.segments) {
        const from = at(45, fan.angle);
        const to = at(90, (a + b) / 2);
        let prev = from;
        for (let t = 0.02; t <= 1; t += 0.02) {
          const point = { dx: from.dx + (to.dx - from.dx) * t, dy: from.dy + (to.dy - from.dy) * t };
          const { zone } = ringZone(point.dx, point.dy, 6);
          if (zone.kind === "key" && zone.index * 60 !== fan.angle) {
            crossings += 1;
            expect(aimsAtArc(prev, point, fan.layout), `${fan.angle} -> ${((a + b) / 2).toFixed(0)} at t=${t.toFixed(2)}`).toBe(true);
          }
          prev = point;
        }
      }
    }
    expect(crossings).toBeGreaterThan(10);
  });

  it("does not aim when the pointer sweeps round the dial, heads inward, or heads away from the arc", () => {
    // Round the outer band, as a sweep from key to key goes.
    expect(aimsAtArc(at(62, 230), at(62, 240), layout)).toBe(false);
    expect(aimsAtArc(at(60, 280), at(60, 290), layout)).toBe(false);
    expect(aimsAtArc(at(62, 300), at(50, 300), layout)).toBe(false);
    // Straight out at five o'clock, in the gap the arc leaves (it runs from about 190 degrees round past twelve).
    expect(layout.span.from).toBeGreaterThan(170);
    expect(aimsAtArc(at(30, 150), at(40, 150), layout)).toBe(false);
  });
});
