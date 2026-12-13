import { useEffect, useId, useRef, useState } from "react";

import { APERTURE_ICONS } from "../apertureIcons";
import { useGT } from "../i18n";
import type { ApertureRingController } from "../useApertureRingController";
import { ARC_OUTER, OpticalArc, opticalArcLayout, pickSegment } from "./OpticalArc";
import type { OpticalLook, OpticalRef } from "./OpticalLooks";
import { DIAL_PX, DIAL_UNITS, PETAL_RADIUS, keyGlyph, polar } from "./optical";

/* The one ring every optical skin is: the dial, its keys, the iris hub and the outer arc. A skin
   supplies only its look; every key's press, hover, focus and shortcut is wired here once.

   The pointer is read in polar terms from the dial's centre, not by which small button it is over:
   the hub, then the dial annulus (the nearest 60 degree sector lights its key and fans its options),
   then the arc corridor (the lit key holds and the option under the pointer's angle lights). So the
   ring has no dead zones, and sweeping outward never drops the fan or switches keys. */

const PX = DIAL_PX / DIAL_UNITS;
const R = DIAL_PX / 2;
/** A key's hit area and the square its well is drawn in, in dial units. */
const KEY_UNITS = 64;
const WELL_UNITS = 100;
const HUB_UNITS = 112;
const HUB_DRAWN = 136;
/** The polar zones, in page pixels from the dial's centre. */
export const HUB_R = (HUB_UNITS * PX) / 2;
export const DIAL_R = R + 6;
export const CORRIDOR_R = ARC_OUTER + 18;
/** How far a press must travel before its release picks what it is over (a flick), in pixels. */
const FLICK_PX = 8;

export type RingZone =
  | { readonly kind: "hub" }
  | { readonly kind: "key"; readonly index: number }
  | { readonly kind: "arc" }
  | { readonly kind: "out" };

/** Which zone a point sits in, measured from the dial's centre, and its angle clockwise from twelve. */
export function ringZone(dx: number, dy: number, keys: number): { zone: RingZone; theta: number } {
  const r = Math.hypot(dx, dy);
  const theta = (((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
  if (r <= HUB_R) return { zone: { kind: "hub" }, theta };
  if (r <= DIAL_R) return { zone: { kind: "key", index: Math.round(theta / (360 / keys)) % keys }, theta };
  if (r <= CORRIDOR_R) return { zone: { kind: "arc" }, theta };
  return { zone: { kind: "out" }, theta };
}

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
  const [hubNear, setHubNear] = useState(false);
  const [option, setOption] = useState<{ readonly petal: string; readonly index: number } | null>(null);
  const { Defs, Body, Focus, Well, Hub } = look;

  const fanned = named !== undefined && ring.fanPetal?.id === named.petal.id;
  const options = named ? (fanned ? ring.fanItems : ring.activeFanItems) : [];
  const key = named?.petal.shortcut ? keyGlyph(named.petal.shortcut) : undefined;
  const label = named ? (key ? `${named.petal.label} · ${key}` : named.petal.label) : "";
  const layout = named ? opticalArcLayout(named.angle, label, options) : undefined;
  const litOption = named && option?.petal === named.petal.id ? option.index : 0;

  // The pointer listeners are added once and read the newest render through this.
  const anchor = useRef<HTMLDivElement>(null);
  const latest = useRef({ ring, stops, named, fanned, layout, litOption });
  latest.current = { ring, stops, named, fanned, layout, litOption };

  useEffect(() => {
    const view = anchor.current?.ownerDocument.defaultView;
    if (!view) return;
    let zoneKey = "";
    let press: { x: number; y: number; moved: boolean } | null = null;

    const locate = (event: PointerEvent) => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box || box.width === 0) return undefined;
      return ringZone(event.clientX - (box.left + box.width / 2), event.clientY - (box.top + box.height / 2), latest.current.stops.length);
    };
    const track = (event: PointerEvent) => {
      const now = latest.current;
      if (now.ring.disabled || now.ring.panel.kind !== "closed" || now.stops.length === 0) return;
      const at = locate(event);
      if (!at) return;
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > FLICK_PX) press.moved = true;
      const { zone, theta } = at;
      setHubNear(zone.kind === "hub");
      const nextKey = zone.kind === "key" ? `key:${zone.index}` : zone.kind;
      if (zone.kind === "key" && nextKey !== zoneKey) now.ring.enterPetal(now.stops[zone.index]!.petal);
      if (zone.kind === "arc") {
        if (zoneKey !== "arc" && now.fanned) now.ring.holdFan();
        if (now.named && now.fanned && now.layout) {
          const index = pickSegment(now.layout.segments, theta);
          if (index !== undefined) setOption({ petal: now.named.petal.id, index });
        }
      }
      if (zone.kind === "out" && zoneKey !== "out" && zoneKey !== "") now.ring.releaseFanSoon();
      zoneKey = nextKey;
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const at = locate(event);
      press = at && at.zone.kind !== "out" && at.zone.kind !== "arc" ? { x: event.clientX, y: event.clientY, moved: false } : null;
    };
    // A press dragged off where it began and let go picks what it is let go over; the click that
    // the browser may still send is swallowed so nothing runs twice.
    const up = (event: PointerEvent) => {
      const started = press;
      press = null;
      if (!started?.moved) return;
      const now = latest.current;
      const at = locate(event);
      if (!at || now.ring.disabled || now.ring.panel.kind !== "closed") return;
      let picked: (() => void) | undefined;
      if (at.zone.kind === "key") {
        const petal = now.stops[at.zone.index]!.petal;
        picked = () => now.ring.pressPetal(petal);
      } else if (at.zone.kind === "arc" && now.fanned && now.layout) {
        const index = pickSegment(now.layout.segments, at.theta);
        if (index !== undefined) picked = () => now.ring.pickFan(index);
      }
      if (!picked) return;
      const swallow = (click: MouseEvent) => {
        click.stopPropagation();
        click.preventDefault();
      };
      view.addEventListener("click", swallow, { capture: true, once: true });
      view.setTimeout(() => view.removeEventListener("click", swallow, { capture: true }), 0);
      now.ring.noteClick(event.shiftKey);
      picked();
    };
    const leave = () => {
      if (zoneKey !== "" && zoneKey !== "out") latest.current.ring.releaseFanSoon();
      zoneKey = "";
      setHubNear(false);
    };
    view.addEventListener("pointermove", track, { passive: true });
    view.addEventListener("pointerdown", down, { capture: true });
    view.addEventListener("pointerup", up, { capture: true });
    view.document.documentElement.addEventListener("pointerleave", leave);
    return () => {
      view.removeEventListener("pointermove", track);
      view.removeEventListener("pointerdown", down, { capture: true });
      view.removeEventListener("pointerup", up, { capture: true });
      view.document.documentElement.removeEventListener("pointerleave", leave);
    };
  }, []);

  // The iris follows the hand: a few degrees with each key the pointer turns to, more near the hub.
  const iris = `${(turn / 360) * 18}deg`;

  return (
    <>
      <div ref={anchor} aria-hidden="true" data-aperture-dial-centre="" className="pointer-events-none absolute inset-0" />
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
        data-near={hubNear ? "" : undefined}
        className="op-hub pointer-events-auto absolute top-1/2 left-1/2 z-20 -translate-1/2 rounded-full outline-none"
        style={{ width: HUB_UNITS * PX, height: HUB_UNITS * PX, ["--op-iris" as string]: iris }}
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
      {named && layout ? (
        <OpticalArc
          ring={ring}
          petal={named.petal}
          fanned={fanned}
          options={options}
          layout={layout}
          angle={named.angle}
          lit={litOption}
          onLight={(index) => setOption({ petal: named.petal.id, index })}
        />
      ) : null}
    </>
  );
}
