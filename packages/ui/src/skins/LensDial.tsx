import { useState } from "react";

import { RING_OUTER_RADIUS, RING_SIZE, polarPoint } from "@aperture/core";
import type { ApertureOpticalIds } from "./ApertureOpticalDefs";

export const LENS_BEZEL_RADIUS = 58;
const KNURL_INNER = 54;
const KNURL_COUNT = 96;
const GROOVE_RADIUS = 48.5;
const FACE_RADIUS = 46;
const TICK_COUNT = 24;
const TICK_INNER = 34;
const TICK_OUTER = 40;
const CARDINAL_INNER = 31;
const CARDINAL_OUTER = 43;
const DOME_RADIUS = 25;
const POINTER_ARC_HALF = 15;
const C = RING_OUTER_RADIUS;

const knurls = Array.from({ length: KNURL_COUNT }, (_, index) => (index * 360) / KNURL_COUNT);
const ticks = Array.from({ length: TICK_COUNT }, (_, index) => (index * 360) / TICK_COUNT);

const radial = (angle: number, inner: number, outer: number) => {
  const from = polarPoint(inner, angle);
  const to = polarPoint(outer, angle);
  return { x1: from.x, y1: from.y, x2: to.x, y2: to.y };
};

const pointerArc = () => {
  const from = polarPoint(GROOVE_RADIUS, -POINTER_ARC_HALF);
  const to = polarPoint(GROOVE_RADIUS, POINTER_ARC_HALF);
  return `M ${from.x} ${from.y} A ${GROOVE_RADIUS} ${GROOVE_RADIUS} 0 0 1 ${to.x} ${to.y}`;
};

// Turns the pointer by the shorter way round, so Prove → Zoom in sweeps 60° instead of 300°.
function usePointerTurn(target: number | undefined) {
  const [turn, setTurn] = useState(target ?? 0);
  const nearest =
    target === undefined ? turn : turn + ((((target - turn) % 360) + 540) % 360) - 180;
  if (nearest !== turn) setTurn(nearest);
  return nearest;
}

/**
 * The machined bezel, calibration ticks, lens dome and the signal pointer that tracks a petal.
 * The pointer is its own layer so turning it is a compositor-only `rotate`.
 */
export function LensDial({
  optics,
  activeAngle,
}: {
  optics: ApertureOpticalIds;
  activeAngle: number | undefined;
}) {
  const turn = usePointerTurn(activeAngle);
  return (
    <>
      <div
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 size-29 -translate-1/2 rounded-full border border-(--aperture-edge) aperture-brushed shadow-aperture-ring"
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        <circle cx={C} cy={C} r={LENS_BEZEL_RADIUS - 1} fill="none" stroke={optics.bevel.url} />
        <g className="stroke-(--aperture-tick) opacity-40">
          {knurls.map((angle) => (
            <line key={angle} {...radial(angle, KNURL_INNER, LENS_BEZEL_RADIUS - 1.5)} />
          ))}
        </g>
        <circle
          cx={C}
          cy={C}
          r={GROOVE_RADIUS}
          fill="none"
          strokeWidth={5}
          className="stroke-(--aperture-groove)"
        />
        <circle
          cx={C}
          cy={C}
          r={FACE_RADIUS}
          className="fill-(--aperture-lens-face) stroke-(--aperture-edge)"
        />
        <circle cx={C} cy={C} r={FACE_RADIUS - 1} fill="none" stroke={optics.bevel.url} />
        <g className="stroke-(--aperture-tick)" strokeLinecap="round">
          {ticks.map((angle) => (
            <line
              key={angle}
              data-aperture-lens-tick=""
              strokeWidth={angle % 90 === 0 ? 1.4 : 0.9}
              {...(angle % 90 === 0
                ? radial(angle, CARDINAL_INNER, CARDINAL_OUTER)
                : radial(angle, TICK_INNER, TICK_OUTER))}
            />
          ))}
        </g>
        <circle
          cx={C}
          cy={C}
          r={DOME_RADIUS + 3}
          fill="none"
          strokeWidth={3}
          className="stroke-(--aperture-groove)"
        />
        <circle cx={C} cy={C} r={DOME_RADIUS} className="fill-(--aperture-lens)" />
        <circle cx={C} cy={C} r={DOME_RADIUS} fill={optics.iceWash.url} className="opacity-30" />
        <circle cx={C} cy={C} r={DOME_RADIUS - 0.5} fill="none" stroke={optics.specular.url} />
        <circle
          cx={C}
          cy={C}
          r={DOME_RADIUS - 9}
          fill="none"
          className="stroke-(--aperture-edge)"
        />
      </svg>
      <svg
        aria-hidden="true"
        data-aperture-lens-pointer=""
        data-active={activeAngle === undefined ? undefined : ""}
        className="pointer-events-none absolute inset-0 size-full overflow-visible opacity-0 transition-[opacity,rotate] duration-300 ease-aperture data-active:opacity-100 motion-reduce:transition-none"
        style={{ rotate: `${turn}deg` }}
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        <path
          d={pointerArc()}
          fill="none"
          strokeWidth={6}
          strokeLinecap="round"
          className="stroke-(--aperture-signal-glow)"
        />
        <path
          d={pointerArc()}
          fill="none"
          strokeWidth={2.5}
          strokeLinecap="round"
          className="stroke-(--aperture-signal)"
        />
        <line
          {...radial(0, CARDINAL_INNER, CARDINAL_OUTER + 1)}
          strokeWidth={2}
          strokeLinecap="round"
          className="stroke-(--aperture-signal)"
        />
        <circle
          cx={C}
          cy={C - LENS_BEZEL_RADIUS + 1.5}
          r={2.2}
          className="fill-(--aperture-signal)"
        />
      </svg>
    </>
  );
}
