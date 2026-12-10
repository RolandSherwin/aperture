import { useGT } from "../i18n";

import { APERTURE_ICONS } from "../apertureIcons";
import {
  type Point,
  RING_OUTER_RADIUS,
  RING_SIZE,
  computeRingGeometry,
  outwardSide,
  outwardTranslate,
  polarPoint,
  ringBandPath,
} from "@aperture/core";
import { ApertureEditPencil } from "./ApertureEditPencil";
import { ApertureOptionStack } from "./ApertureOptionStack";
import type { ApertureRingSkinProps } from "./types";

const TRACK_RADIUS = 99;
const NODE_SIZE = 52;
const NODE_CORNER = 17;
const ARC_MAX_HALF_SPAN = 33;
const ARC_INNER = TRACK_RADIUS - 30;
const ARC_OUTER = TRACK_RADIUS + 30;
const PEARL_INSET = 16;
const OPTIONS_RADIUS = ARC_OUTER + 18;
const C = RING_OUTER_RADIUS;

function squirclePath({ x, y }: Point): string {
  const h = NODE_SIZE / 2;
  const r = NODE_CORNER;
  const [left, right, top, bottom] = [x - h, x + h, y - h, y + h];
  return [
    `M ${left + r} ${top}`,
    `H ${right - r}`,
    `C ${right - r / 3} ${top} ${right} ${top + r / 3} ${right} ${top + r}`,
    `V ${bottom - r}`,
    `C ${right} ${bottom - r / 3} ${right - r / 3} ${bottom} ${right - r} ${bottom}`,
    `H ${left + r}`,
    `C ${left + r / 3} ${bottom} ${left} ${bottom - r / 3} ${left} ${bottom - r}`,
    `V ${top + r}`,
    `C ${left} ${top + r / 3} ${left + r / 3} ${top} ${left + r} ${top}`,
    "Z",
  ].join(" ");
}

// The arc ends at most midway to each neighbour, so even eight tiles clear its caps.
function orbitNode(angle: number, span: number) {
  const center = polarPoint(TRACK_RADIUS, angle);
  const halfSpan = Math.min(ARC_MAX_HALF_SPAN, span / 2);
  const arcBand = {
    start: angle - halfSpan,
    end: angle + halfSpan,
    inner: ARC_INNER,
    outer: ARC_OUTER,
  };
  const half = (ARC_OUTER - ARC_INNER) / 2;
  // The status pearl sits just inside the arc's upper rounded cap, clear of the icon.
  const pearlTurn = ((PEARL_INSET / TRACK_RADIUS) * 180) / Math.PI;
  const ends = [arcBand.start + pearlTurn, arcBand.end - pearlTurn];
  const upper = ends.reduce((best, end) =>
    Math.cos((end * Math.PI) / 180) > Math.cos((best * Math.PI) / 180) ? end : best,
  );
  return {
    center,
    squircle: squirclePath(center),
    arc: ringBandPath(arcBand, [half, half]),
    pearl: polarPoint(TRACK_RADIUS, upper),
  };
}

export function OrbitSkin({ ring, optics }: ApertureRingSkinProps) {
  const gt = useGT();
  const geometry = computeRingGeometry(ring.primaryPetals.length, { offset: 0.5 });
  const nodes = geometry.map((petal) => orbitNode(petal.angle, petal.span));
  const indexOf = (id: string | undefined) =>
    ring.primaryPetals.findIndex((petal) => petal.id === id);
  const active = ring.activePetal ? geometry[indexOf(ring.activePetal.id)] : undefined;
  const fanAngle = ring.fanPetal ? geometry[indexOf(ring.fanPetal.id)]?.angle : undefined;
  const fanAt = fanAngle === undefined ? undefined : polarPoint(OPTIONS_RADIUS, fanAngle);
  const fanIsActive = active !== undefined && active.angle === fanAngle;
  const fanSide = fanAngle === undefined ? undefined : outwardSide(fanAngle);
  const pencil = active && !fanIsActive ? polarPoint(OPTIONS_RADIUS + 12, active.angle) : undefined;

  return (
    <>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        <circle
          cx={C}
          cy={C}
          r={TRACK_RADIUS}
          fill="none"
          strokeWidth={4}
          filter={optics.softShadow.url}
          className="stroke-(--aperture-track)"
        />
        <circle
          cx={C}
          cy={C}
          r={TRACK_RADIUS + 2}
          fill="none"
          className="stroke-(--aperture-edge)"
        />
        <circle cx={C} cy={C} r={TRACK_RADIUS - 2} fill="none" stroke={optics.specular.url} />
        {ring.primaryPetals.map((petal, index) => {
          const isActive = ring.activeId === petal.id;
          return (
            <g
              key={petal.id}
              filter={optics.softShadow.url}
              className="fill-(--aperture-orbit-frost)"
            >
              <path
                d={nodes[index]!.squircle}
                className="transition-opacity duration-200 data-active:opacity-0 motion-reduce:transition-none"
                data-active={isActive ? "" : undefined}
              />
              <path
                d={nodes[index]!.arc}
                className="opacity-0 transition-opacity duration-200 data-active:opacity-100 motion-reduce:transition-none"
                data-active={isActive ? "" : undefined}
              />
            </g>
          );
        })}
      </svg>
      {ring.primaryPetals.map((petal, index) => {
        const node = nodes[index]!;
        const isActive = ring.activeId === petal.id;
        const Icon = APERTURE_ICONS[petal.icon];
        return (
          <button
            key={petal.id}
            type="button"
            disabled={ring.disabled}
            data-active={isActive ? "" : undefined}
            data-aperture-petal={petal.id}
            data-aperture-orbit-node=""
            aria-keyshortcuts={petal.shortcut}
            className="group pointer-events-auto absolute inset-0 z-10 text-(--aperture-ink-muted) outline-none transition-[scale] duration-200 ease-aperture active:scale-97 disabled:opacity-60 data-active:text-(--aperture-ink) motion-reduce:transition-none"
            style={{
              clipPath: `path("${isActive ? `${node.squircle} ${node.arc}` : node.squircle}")`,
              transformOrigin: `${node.center.x}px ${node.center.y}px`,
            }}
            onPointerEnter={() => ring.enterPetal(petal)}
            onPointerLeave={() => ring.leavePetal(petal)}
            onFocus={() => ring.enterPetal(petal)}
            onBlur={() => ring.leavePetal(petal)}
            onClick={() => ring.pressPetal(petal)}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full overflow-visible"
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            >
              <g className="origin-center transition-[opacity,scale] duration-300 ease-aperture [transform-box:fill-box] group-data-active:scale-60 group-data-active:opacity-0 motion-reduce:transition-none">
                <path d={node.squircle} fill={optics.satin.url} />
                <path d={node.squircle} fill="none" stroke={optics.specular.url} strokeWidth={3} />
                <path d={node.squircle} fill="none" stroke={optics.bevel.url} strokeWidth={2.5} />
                <path d={node.squircle} fill="none" className="stroke-(--aperture-edge)" />
              </g>
              <g
                data-aperture-orbit-arc=""
                className="origin-center scale-60 opacity-0 transition-[opacity,scale] duration-300 ease-aperture [transform-box:fill-box] group-data-active:scale-100 group-data-active:opacity-100 motion-reduce:transition-none"
              >
                <path d={node.arc} fill={optics.satin.url} />
                <path d={node.arc} fill="none" stroke={optics.specular.url} strokeWidth={3} />
                <path d={node.arc} fill="none" stroke={optics.bevel.url} strokeWidth={2.5} />
                <path d={node.arc} fill="none" className="stroke-(--aperture-edge)" />
                <circle
                  cx={node.pearl.x}
                  cy={node.pearl.y}
                  r={7}
                  className="fill-(--aperture-bloom)"
                />
                <circle
                  cx={node.pearl.x}
                  cy={node.pearl.y}
                  r={4.5}
                  className="fill-(--aperture-pearl) stroke-(--aperture-edge)"
                  filter={optics.softShadow.url}
                />
              </g>
            </svg>
            <span
              className="absolute flex w-13 -translate-1/2 flex-col items-center gap-0.5 text-2xs tracking-tight"
              style={{ left: node.center.x, top: node.center.y }}
            >
              <Icon aria-hidden="true" className="size-4.5" strokeWidth={1.5} />
              <span className="max-w-full truncate">{petal.label}</span>
            </span>
          </button>
        );
      })}
      {fanAt && fanAngle !== undefined && fanSide ? (
        <ApertureOptionStack
          ring={ring}
          align={fanSide.side === "left" ? "end" : "start"}
          className="absolute z-20"
          style={{
            left: fanAt.x,
            top: fanAt.y,
            translate: fanSide.rise
              ? `${fanSide.side === "left" ? "-100%" : "0%"} -100%`
              : outwardTranslate(fanAngle),
          }}
        >
          {fanIsActive ? <ApertureEditPencil ring={ring} /> : null}
        </ApertureOptionStack>
      ) : null}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="pointer-events-auto absolute top-1/2 left-1/2 z-20 size-3.5 -translate-1/2 rounded-full border border-(--aperture-edge) bg-(--aperture-hub) shadow-aperture-chip outline-none transition-[scale] duration-150 before:absolute before:-inset-3 before:rounded-full hover:scale-125 focus-visible:scale-125 active:scale-95 disabled:opacity-60 motion-reduce:transition-none"
        onClick={ring.openAsk}
      />
      {pencil ? <ApertureEditPencil ring={ring} at={pencil} /> : null}
    </>
  );
}
