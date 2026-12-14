import { describe, expect, it } from "vitest";

import { opticalArcLayout, pickSegment } from "./OpticalArc";
import { CORRIDOR_R, DIAL_R, FAN_OUTER_R, aimsAtArc, ringZone } from "./OpticalRing";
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

  // Every point on a straight line, with the zone it reads as and whether the step into it aims.
  const walk = (from: { dx: number; dy: number }, to: { dx: number; dy: number }, aims: (prev: typeof from, point: typeof from) => boolean) => {
    const steps: { zone: string; index?: number; aims: boolean }[] = [];
    let prev = from;
    for (let t = 0.02; t <= 1; t += 0.02) {
      const point = { dx: from.dx + (to.dx - from.dx) * t, dy: from.dy + (to.dy - from.dy) * t };
      const { zone } = ringZone(point.dx, point.dy, 6);
      steps.push({ zone: zone.kind, ...(zone.kind === "key" ? { index: zone.index } : {}), aims: aims(prev, point) });
      prev = point;
    }
    return steps;
  };
  // The footer under the dial, 32px below its rim, as the replay page lays it out (Queue and the settings button).
  const footer = { left: -52, top: DIAL_R + 32, right: 52, bottom: DIAL_R + 62 };

  it("keeps a fanned key's arc past the corridor, so an overshoot still lights the option it is aligned with", () => {
    const table = optionAngle(2);
    const over = at(CORRIDOR_R + 30, table);
    expect(ringZone(over.dx, over.dy, 6).zone.kind).toBe("out");
    expect(ringZone(over.dx, over.dy, 6, { fan: layout }).zone.kind).toBe("arc");
    expect(pickSegment(layout.segments, ringZone(over.dx, over.dy, 6, { fan: layout }).theta)).toBe(2);
    // The band ends, and it covers only the way the arc runs: not the gap at five o'clock.
    const beyond = at(FAN_OUTER_R + 4, table);
    expect(ringZone(beyond.dx, beyond.dy, 6, { fan: layout }).zone.kind).toBe("out");
    const gap = at(CORRIDOR_R + 10, 150);
    expect(ringZone(gap.dx, gap.dy, 6, { fan: layout }).zone.kind).toBe("out");
  });

  it("reads the footer as its own zone, wherever it reaches past the corridor", () => {
    expect(ringZone(0, DIAL_R + 40, 6, { footer }).zone.kind).toBe("footer");
    expect(ringZone(50, DIAL_R + 55, 6, { footer }).zone.kind).toBe("footer");
    expect(ringZone(50, DIAL_R + 55, 6).zone.kind).toBe("out");
  });

  it("holds the fanned key on a straight line from its well down to the footer", () => {
    const steps = walk(at(45, 240), { dx: 40, dy: DIAL_R + 42 }, (prev, point) => aimsAtArc(prev, point, layout, { footer }));
    const crossed = steps.filter((step) => step.zone === "key" && step.index !== 4);
    expect(crossed.length).toBeGreaterThan(3);
    expect(crossed.every((step) => step.aims)).toBe(true);
  });

  it("holds the fanned key on a straight line from any of its options, above the dial or beside it, down across the dial to the footer", () => {
    let crossings = 0;
    const fans = [
      { key: 4, layout },
      { key: 2, layout: opticalArcLayout(120, "Redirect · E", ["Fewer moving parts", "Riskiest step first", "Smallest shippable slice"]) },
    ];
    for (const fan of fans) {
      for (const { from: a, to: b } of fan.layout.segments) {
        for (const x of [-48, -24, 0, 24, 48]) {
          const from = at(90, (a + b) / 2);
          const steps = walk(from, { dx: x, dy: DIAL_R + 44 }, (prev, point) => aimsAtArc(prev, point, fan.layout, { footer, entered: from }));
          const crossed = steps.filter((step) => step.zone === "key" && step.index !== fan.key);
          crossings += crossed.length;
          expect(crossed.every((step) => step.aims), `key ${fan.key}, option at ${((a + b) / 2).toFixed(0)} -> footer at x=${x}`).toBe(true);
        }
      }
    }
    expect(crossings).toBeGreaterThan(20);
    // A sweep round the dial's outer band near the bottom keys still switches keys, though its line runs on into the footer.
    expect(aimsAtArc(at(62, 150), at(62, 160), layout, { footer })).toBe(false);
    expect(aimsAtArc(at(62, 210), at(62, 200), layout, { footer })).toBe(false);
    // Nor once it turns along the band after coming in off the arc: the line it entered on no longer leads it.
    expect(aimsAtArc(at(62, 150), at(62, 160), layout, { footer, entered: at(80, 120) })).toBe(false);
    expect(aimsAtArc(at(62, 210), at(62, 200), layout, { footer, entered: at(80, 240) })).toBe(false);
  });

  it("holds the fanned key on a straight line from the footer back up across the dial to an option", () => {
    const from = { dx: 0, dy: DIAL_R + 42 };
    const to = at(90, optionAngle(2));
    const returning = walk(from, to, (prev, point) => aimsAtArc(prev, point, layout, { inward: true })).filter((step) => step.zone === "key" && step.index !== 4);
    expect(returning.length).toBeGreaterThan(5);
    expect(returning.every((step) => step.aims)).toBe(true);
    // Without knowing it came from the footer, the first keys it crosses heading inward would take over.
    const plain = walk(from, to, (prev, point) => aimsAtArc(prev, point, layout)).filter((step) => step.zone === "key" && step.index !== 4);
    expect(plain.some((step) => !step.aims)).toBe(true);
  });
});
