import { useGT } from "../i18n";
import { MicIcon } from "lucide-react";

import { APERTURE_ICONS } from "../apertureIcons";
import {
  RING_OUTER_RADIUS,
  RING_SIZE,
  type RingPetalShape,
  computeRingGeometry,
  polarPoint,
} from "@aperture/core";
import { ApertureEditPencil } from "./ApertureEditPencil";
import { HALO_ARC_INNER, HaloOptionArc, haloArcLayout } from "./HaloOptionArc";
import type { ApertureRingSkinProps } from "./types";

const SECTOR_OUTER = 110;
const SECTOR_INNER = 50;
const HUB_RADIUS = 45;
const HALO_SHAPE: RingPetalShape = {
  outer: SECTOR_OUTER,
  inner: SECTOR_INNER,
  gap: 7,
  outerCorner: 13,
  innerCorner: 7,
  labelRadius: (SECTOR_OUTER + SECTOR_INNER) / 2,
};
const PENCIL_RADIUS = HALO_ARC_INNER + 12;
const C = RING_OUTER_RADIUS;

export function HaloSkin({ ring, optics }: ApertureRingSkinProps) {
  const gt = useGT();
  const geometry = computeRingGeometry(ring.primaryPetals.length, {
    offset: 0.5,
    shape: HALO_SHAPE,
  });
  const geometryOf = (id: string | undefined) =>
    geometry[ring.primaryPetals.findIndex((petal) => petal.id === id)];
  const active = ring.activePetal ? geometryOf(ring.activePetal.id) : undefined;
  const fanAngle = ring.fanPetal ? geometryOf(ring.fanPetal.id)?.angle : undefined;
  const arc = fanAngle === undefined ? undefined : haloArcLayout(fanAngle, ring.fanItems);
  const pencil = !active
    ? undefined
    : ring.activeFanItems.length > 0
      ? haloArcLayout(active.angle, ring.activeFanItems).pencil
      : polarPoint(PENCIL_RADIUS, active.angle);

  return (
    <>
      <div
        aria-hidden="true"
        className="aperture-glass absolute inset-0 rounded-full shadow-aperture-ring"
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        <circle
          cx={C}
          cy={C}
          r={C - 0.75}
          className="fill-(--aperture-plate) stroke-(--aperture-plate-rim)"
          strokeWidth={1.5}
        />
        <circle
          cx={C}
          cy={C}
          r={C - 2.5}
          fill="none"
          stroke={optics.specular.url}
          strokeWidth={2}
        />
        {geometry.map((petal) => (
          <path
            key={petal.angle}
            d={petal.path}
            filter={optics.softShadow.url}
            className="fill-(--aperture-plate)"
          />
        ))}
        <circle
          cx={C}
          cy={C}
          r={HUB_RADIUS}
          className="fill-(--aperture-hub) stroke-(--aperture-plate-rim)"
        />
        <circle cx={C} cy={C} r={HUB_RADIUS - 1.5} fill="none" stroke={optics.specular.url} />
        {active ? (
          <g className="pointer-events-none">
            <path
              d={active.path}
              fill="none"
              strokeWidth={14}
              className="stroke-(--aperture-bloom) blur-md"
            />
            <path
              d={active.path}
              fill="none"
              strokeWidth={5}
              className="stroke-(--aperture-ice-rim) opacity-70 blur-xs"
            />
          </g>
        ) : null}
      </svg>
      {ring.primaryPetals.map((petal, index) => {
        const sector = geometry[index]!;
        const Icon = APERTURE_ICONS[petal.icon];
        return (
          <button
            key={petal.id}
            type="button"
            disabled={ring.disabled}
            data-active={ring.activeId === petal.id ? "" : undefined}
            data-aperture-petal={petal.id}
            aria-keyshortcuts={petal.shortcut}
            className="group pointer-events-auto absolute inset-0 z-10 text-(--aperture-ink) outline-none transition-[scale] duration-200 ease-aperture active:scale-98 disabled:opacity-60 motion-reduce:transition-none"
            style={{
              clipPath: `path("${sector.path}")`,
              transformOrigin: `${sector.label.x}px ${sector.label.y}px`,
            }}
            onPointerEnter={() => ring.enterPetal(petal)}
            onPointerLeave={() => ring.leavePetal(petal)}
            onFocus={() => ring.enterPetal(petal)}
            onBlur={() => ring.leavePetal(petal)}
            onClick={() => ring.pressPetal(petal)}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 size-full"
              viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
            >
              <path d={sector.path} fill={optics.sector.url} />
              <path
                d={sector.path}
                fill={optics.iceWash.url}
                className="opacity-0 transition-opacity duration-200 group-focus-visible:opacity-100 group-data-active:opacity-100 motion-reduce:transition-none"
              />
              <path d={sector.path} fill="none" stroke={optics.specular.url} strokeWidth={4} />
              <path
                d={sector.path}
                fill="none"
                stroke={optics.bevel.url}
                strokeWidth={6}
                className="opacity-0 transition-opacity duration-200 group-data-active:opacity-100 motion-reduce:transition-none"
              />
              <path
                d={sector.path}
                fill="none"
                strokeWidth={1.5}
                className="stroke-(--aperture-edge) group-data-active:stroke-(--aperture-ice-rim) group-data-active:[stroke-width:3.5]"
              />
            </svg>
            <span
              className="absolute flex max-w-22 -translate-1/2 flex-col items-center gap-1 text-xs"
              style={{ left: sector.label.x, top: sector.label.y }}
            >
              <Icon aria-hidden="true" className="size-5" strokeWidth={1.4} />
              <span className="max-w-full truncate">{petal.label}</span>
            </span>
          </button>
        );
      })}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="pointer-events-auto absolute top-1/2 left-1/2 z-20 flex size-22.5 -translate-1/2 items-center justify-center rounded-full text-(--aperture-ink-muted) outline-none transition-[color,scale] duration-150 hover:text-(--aperture-ink) focus-visible:text-(--aperture-ink) active:scale-95 disabled:opacity-60 motion-reduce:transition-none"
        onClick={ring.openAsk}
      >
        <MicIcon aria-hidden="true" className="size-6" strokeWidth={1.4} />
      </button>
      {arc ? <HaloOptionArc ring={ring} optics={optics} layout={arc} /> : null}
      {pencil ? <ApertureEditPencil ring={ring} at={pencil} /> : null}
    </>
  );
}
