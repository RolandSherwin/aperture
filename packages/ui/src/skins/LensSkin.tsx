import { useGT } from "../i18n";

import { APERTURE_ICONS } from "../apertureIcons";
import {
  RING_SIZE,
  computeRingGeometry,
  outwardSide,
  outwardTranslate,
  polarPoint,
} from "@aperture/core";
import { ApertureEditPencil } from "./ApertureEditPencil";
import { ApertureOptionStack } from "./ApertureOptionStack";
import { LENS_BEZEL_RADIUS, LensDial } from "./LensDial";
import type { ApertureRingSkinProps } from "./types";

const SPOKE_FROM = LENS_BEZEL_RADIUS + 1;
const PILL_RADIUS = LENS_BEZEL_RADIUS + 18;

export function LensSkin({ ring, optics }: ApertureRingSkinProps) {
  const gt = useGT();
  const angles = computeRingGeometry(ring.primaryPetals.length).map((petal) => petal.angle);
  const activeIndex = ring.primaryPetals.findIndex((petal) => petal.id === ring.activePetal?.id);

  return (
    <>
      <LensDial optics={optics} activeAngle={angles[activeIndex]} />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        {angles.map((angle, index) => {
          const from = polarPoint(SPOKE_FROM, angle);
          const to = polarPoint(PILL_RADIUS, angle);
          const isActive = index === activeIndex;
          return (
            <g
              key={angle}
              data-active={isActive ? "" : undefined}
              className="stroke-(--aperture-tick) data-active:stroke-(--aperture-signal)"
            >
              <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} className="opacity-70" />
              <circle
                cx={from.x}
                cy={from.y}
                r={2}
                className="fill-(--aperture-bezel-hi) stroke-(--aperture-edge)"
              />
              {isActive ? (
                <rect
                  x={to.x - 2}
                  y={to.y - 2}
                  width={4}
                  height={4}
                  stroke="none"
                  className="fill-(--aperture-signal)"
                />
              ) : null}
            </g>
          );
        })}
      </svg>
      {ring.primaryPetals.map((petal, index) => {
        const angle = angles[index]!;
        const at = polarPoint(PILL_RADIUS, angle);
        const { side, rise } = outwardSide(angle);
        const isActive = ring.activeId === petal.id;
        const isFan = ring.fanPetal?.id === petal.id;
        const Icon = APERTURE_ICONS[petal.icon];
        return (
          <div
            key={petal.id}
            className="absolute z-10"
            style={{ left: at.x, top: at.y, translate: outwardTranslate(angle) }}
          >
            <button
              type="button"
              disabled={ring.disabled}
              data-active={isActive ? "" : undefined}
              data-aperture-petal={petal.id}
              data-aperture-lens-pill=""
              aria-keyshortcuts={petal.shortcut}
              className="aperture-glass pointer-events-auto flex h-7 items-center gap-1.5 rounded-lg border border-(--aperture-edge) bg-(--aperture-option) px-2.5 text-xs whitespace-nowrap text-(--aperture-ink) shadow-aperture-chip outline-none transition-[background-color,border-color,color,box-shadow,scale] duration-200 ease-aperture focus-visible:border-(--aperture-signal) active:scale-97 disabled:opacity-60 data-active:border-(--aperture-signal) data-active:bg-(--aperture-signal-wash) data-active:text-(--aperture-signal-ink) data-active:shadow-aperture-signal motion-reduce:transition-none"
              onPointerEnter={() => ring.enterPetal(petal)}
              onPointerLeave={() => ring.leavePetal(petal)}
              onFocus={() => ring.enterPetal(petal)}
              onBlur={() => ring.leavePetal(petal)}
              onClick={() => ring.pressPetal(petal)}
            >
              <Icon aria-hidden="true" className="size-3.5 shrink-0" strokeWidth={1.6} />
              {petal.label}
            </button>
            {isActive || isFan ? (
              <div
                data-side={side}
                data-rise={rise ? "" : undefined}
                className="absolute top-0 left-full z-30 flex flex-col items-start ps-1.5 data-rise:top-auto data-rise:bottom-0 data-rise:flex-col-reverse data-[side=left]:right-full data-[side=left]:left-auto data-[side=left]:items-end data-[side=left]:ps-0 data-[side=left]:pe-1.5"
              >
                {isActive ? (
                  <div className="flex h-7 items-center">
                    <ApertureEditPencil ring={ring} />
                  </div>
                ) : null}
                {isFan ? (
                  <ApertureOptionStack
                    ring={ring}
                    align={side === "left" ? "end" : "start"}
                    className="-mx-2"
                  />
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="pointer-events-auto absolute top-1/2 left-1/2 z-20 flex size-12.5 -translate-1/2 items-center justify-center rounded-full text-(--aperture-tick) outline-none transition-[color,scale] duration-150 hover:text-(--aperture-signal-ink) focus-visible:text-(--aperture-signal-ink) active:scale-95 disabled:opacity-60 motion-reduce:transition-none"
        onClick={ring.openAsk}
      >
        <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 stroke-current">
          <path d="M8 1.5v4M8 10.5v4M1.5 8h4M10.5 8h4" strokeWidth={1} strokeLinecap="round" />
        </svg>
      </button>
    </>
  );
}
