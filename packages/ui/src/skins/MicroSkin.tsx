import { useGT } from "../i18n";

import { APERTURE_ICONS } from "../apertureIcons";
import {
  RING_SIZE,
  type RingPetalShape,
  computeRingGeometry,
  outwardSide,
  outwardTranslate,
  polarPoint,
} from "@aperture/core";
import { ApertureEditPencil } from "./ApertureEditPencil";
import { ApertureOptionStack } from "./ApertureOptionStack";
import type { ApertureRingSkinProps } from "./types";

const WEDGE_OUTER = 72;
const WEDGE_INNER = 34;
const MICRO_SHAPE: RingPetalShape = {
  outer: WEDGE_OUTER,
  inner: WEDGE_INNER,
  gap: 5,
  outerCorner: 10,
  innerCorner: 5,
  labelRadius: (WEDGE_OUTER + WEDGE_INNER) / 2,
};
const HEADER_RADIUS = WEDGE_OUTER + 12;

export function MicroSkin({ ring, optics }: ApertureRingSkinProps) {
  const gt = useGT();
  const geometry = computeRingGeometry(ring.primaryPetals.length, { shape: MICRO_SHAPE });
  const activeIndex = ring.primaryPetals.findIndex((petal) => petal.id === ring.activePetal?.id);
  const active = geometry[activeIndex];
  const activePetal = ring.activePetal;
  const header = active ? polarPoint(HEADER_RADIUS, active.angle) : undefined;
  const { side, rise } = outwardSide(active?.angle ?? 0);

  return (
    <>
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        {geometry.map((wedge) => (
          <path
            key={wedge.angle}
            d={wedge.path}
            filter={optics.softShadow.url}
            className="fill-(--aperture-orbit-frost)"
          />
        ))}
        {active ? (
          <path
            d={active.path}
            fill="none"
            strokeWidth={10}
            className="stroke-(--aperture-bloom) blur-sm"
          />
        ) : null}
      </svg>
      {ring.primaryPetals.map((petal, index) => {
        const wedge = geometry[index]!;
        const Icon = APERTURE_ICONS[petal.icon];
        return (
          <button
            key={petal.id}
            type="button"
            disabled={ring.disabled}
            aria-label={petal.label}
            data-active={ring.activeId === petal.id ? "" : undefined}
            data-aperture-petal={petal.id}
            data-aperture-micro-wedge=""
            aria-keyshortcuts={petal.shortcut}
            className="group pointer-events-auto absolute inset-0 z-10 text-(--aperture-ink) outline-none transition-[color,scale] duration-150 ease-aperture active:scale-97 disabled:opacity-60 data-active:text-(--aperture-inverse-ink) motion-reduce:transition-none"
            style={{
              clipPath: `path("${wedge.path}")`,
              transformOrigin: `${wedge.label.x}px ${wedge.label.y}px`,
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
              <path d={wedge.path} fill={optics.satin.url} />
              <path
                d={wedge.path}
                className="fill-(--aperture-inverse) opacity-0 transition-opacity duration-150 group-focus-visible:opacity-100 group-data-active:opacity-100 motion-reduce:transition-none"
              />
              <path d={wedge.path} fill="none" stroke={optics.specular.url} strokeWidth={3} />
              <path d={wedge.path} fill="none" className="stroke-(--aperture-edge)" />
            </svg>
            <Icon
              aria-hidden="true"
              className="absolute size-4.5 -translate-1/2"
              strokeWidth={1.6}
              style={{ left: wedge.label.x, top: wedge.label.y }}
            />
          </button>
        );
      })}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="pointer-events-auto absolute top-1/2 left-1/2 z-20 size-2.5 -translate-1/2 rounded-full bg-(--aperture-ink-muted) opacity-40 outline-none transition-[opacity,scale] duration-150 before:absolute before:-inset-5 before:rounded-full hover:scale-150 hover:opacity-100 focus-visible:scale-150 focus-visible:opacity-100 active:scale-110 disabled:opacity-20 motion-reduce:transition-none"
        onClick={ring.openAsk}
      />
      {header && active && activePetal ? (
        <div
          className="absolute z-30"
          style={{ left: header.x, top: header.y, translate: outwardTranslate(active.angle) }}
        >
          <div
            data-aperture-micro-label=""
            className="aperture-glass pointer-events-auto flex h-7 animate-aperture-chip items-center gap-1.5 rounded-full border border-(--aperture-option-edge) bg-(--aperture-option) ps-1.5 pe-0.5 text-xs font-medium whitespace-nowrap text-(--aperture-ink) shadow-aperture-chip motion-reduce:animate-none"
            onPointerEnter={() => ring.enterPetal(activePetal)}
            onPointerLeave={() => ring.leavePetal(activePetal)}
          >
            {activePetal.shortcut ? (
              <kbd className="flex h-4.5 min-w-4.5 items-center justify-center rounded-sm border border-(--aperture-edge) px-1 font-mono text-2xs text-(--aperture-ink-muted) uppercase">
                {activePetal.shortcut}
              </kbd>
            ) : null}
            {activePetal.label}
            <ApertureEditPencil ring={ring} />
          </div>
          {ring.fanPetal?.id === activePetal.id ? (
            <ApertureOptionStack
              ring={ring}
              align={side === "left" ? "end" : "start"}
              className={`absolute ${rise ? "bottom-full -mb-0.5" : "top-full -mt-0.5"} ${side === "left" ? "right-0" : "left-0"} -mx-2`}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
