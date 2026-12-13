import { useId, useState } from "react";

import { APERTURE_ICONS } from "../apertureIcons";
import { useGT } from "../i18n";
import type { ApertureRingController } from "../useApertureRingController";
import { OpticalArc } from "./OpticalArc";
import type { OpticalLook, OpticalRef } from "./OpticalLooks";
import { DIAL_PX, DIAL_UNITS, PETAL_RADIUS, polar } from "./optical";

/* The one ring every optical skin is: the dial, its keys, the iris hub and the outer arc. A skin
   supplies only its look; every key's press, hover, focus and shortcut is wired here once. */

const PX = DIAL_PX / DIAL_UNITS;
/** A key's hit area and the square its well is drawn in, in dial units. */
const KEY_UNITS = 64;
const WELL_UNITS = 100;
const HUB_UNITS = 112;
const HUB_DRAWN = 136;

// Turns the focus mark the shorter way round, so the last key to the first sweeps 60 degrees, not 300.
function useTurn(target: number | undefined) {
  const [turn, setTurn] = useState(target ?? 0);
  const nearest = target === undefined ? turn : turn + ((((target - turn) % 360) + 540) % 360) - 180;
  if (nearest !== turn) setTurn(nearest);
  return nearest;
}

export function OpticalRing({ ring, look }: { ring: ApertureRingController; look: OpticalLook }) {
  const gt = useGT();
  const prefix = useId().replaceAll(":", "");
  const ids: OpticalRef = (name) => ({ id: `${prefix}-op-${name}`, url: `url(#${prefix}-op-${name})` });
  const stops = ring.primaryPetals.map((petal, index) => {
    const angle = (index * 360) / ring.primaryPetals.length;
    return { petal, angle, at: polar(PETAL_RADIUS, angle) };
  });
  const lit = stops.find((stop) => stop.petal.id === ring.activeId);
  const named = stops.find((stop) => stop.petal.id === (ring.fanPetal ?? ring.activePetal)?.id);
  const turn = useTurn(lit?.angle);
  const { Defs, Body, Focus, Well, Hub } = look;

  return (
    <>
      <div aria-hidden="true" className="op-body absolute inset-0 rounded-full" />
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox={`0 0 ${DIAL_UNITS} ${DIAL_UNITS}`}>
        <defs>
          <Defs ids={ids} />
        </defs>
        <Body ids={ids} />
        <g className="op-focus" data-active={lit ? "" : undefined} style={{ rotate: `${turn}deg` }}>
          <Focus ids={ids} />
        </g>
      </svg>
      {stops.map(({ petal, at }) => {
        const Icon = APERTURE_ICONS[petal.icon];
        return (
          <button
            key={petal.id}
            type="button"
            disabled={ring.disabled}
            aria-label={petal.label}
            aria-keyshortcuts={petal.shortcut}
            data-active={ring.activeId === petal.id ? "" : undefined}
            data-aperture-petal={petal.id}
            className="op-key pointer-events-auto absolute z-10 grid -translate-1/2 place-items-center rounded-full outline-none"
            style={{ left: at.x * PX, top: at.y * PX, width: KEY_UNITS * PX, height: KEY_UNITS * PX }}
            onPointerEnter={() => ring.enterPetal(petal)}
            onPointerLeave={() => ring.leavePetal(petal)}
            onFocus={() => ring.enterPetal(petal)}
            onBlur={() => ring.leavePetal(petal)}
            onClick={() => ring.pressPetal(petal)}
          >
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 overflow-visible"
              width={WELL_UNITS * PX}
              height={WELL_UNITS * PX}
              viewBox={`${at.x - WELL_UNITS / 2} ${at.y - WELL_UNITS / 2} ${WELL_UNITS} ${WELL_UNITS}`}
            >
              <Well ids={ids} at={at} />
            </svg>
            <Icon aria-hidden="true" className="op-icon relative size-2.5" strokeWidth={2} />
          </button>
        );
      })}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="op-hub pointer-events-auto absolute top-1/2 left-1/2 z-20 -translate-1/2 rounded-full outline-none"
        style={{ width: HUB_UNITS * PX, height: HUB_UNITS * PX }}
        onClick={ring.openAsk}
      >
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 overflow-visible"
          width={HUB_DRAWN * PX}
          height={HUB_DRAWN * PX}
          viewBox={`${200 - HUB_DRAWN / 2} ${200 - HUB_DRAWN / 2} ${HUB_DRAWN} ${HUB_DRAWN}`}
        >
          <Hub ids={ids} />
        </svg>
      </button>
      {named ? <OpticalArc key={named.petal.id} ring={ring} petal={named.petal} angle={named.angle} /> : null}
    </>
  );
}
