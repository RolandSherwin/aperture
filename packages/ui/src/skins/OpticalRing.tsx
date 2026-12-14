import { useEffect, useId, useRef, useState } from "react";

import { APERTURE_ICONS } from "../apertureIcons";
import { useGT } from "../i18n";
import type { ApertureRingController } from "../useApertureRingController";
import { ARC_OUTER, OpticalArc, type OpticalArcLayout, opticalArcLayout, pickSegment, turnTo } from "./OpticalArc";
import type { OpticalLook, OpticalRef } from "./OpticalLooks";
import { DIAL_CENTER, DIAL_PX, DIAL_UNITS, PETAL_RADIUS, keyGlyph, polar } from "./optical";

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
/** The dial ends at its bezel: one pixel past it the pointer is in the arc corridor, so no ring of
    stray key sectors lies between the dial and the arc. */
export const DIAL_R = R;
export const CORRIDOR_R = ARC_OUTER + 18;
/** While a key is fanned, a fast hand that overshoots the corridor stays on its arc out to here, in pixels. */
export const FAN_OUTER_R = ARC_OUTER + 56;
/** Degrees past the fanned arc's ends that the band beyond the corridor still holds it. */
const FAN_MARGIN = 12;
/** Menu aim: degrees either side of the lit key's arc that a pointer heading out still counts as aiming at it. */
const AIM_CONE = 28;
/** How long a pointer aiming at the arc may cross other keys before they take over, in milliseconds. */
const AIM_GRACE_MS = 280;
/** Over another key's well the grace is shorter and never renews: enough to pass through, barely felt when stopping there. */
const AIM_WELL_MS = 140;
/** How closely a move must keep to the line it entered the dial on (cosine) for that line to aim it. */
const AIM_AGREE = 0.7;
/** The share of a move that must point away from the centre for it to count as heading out. */
const AIM_OUTWARD = 0.25;
/** Inside this radius the dial is the path out to the arc; its outer band is for sweeping from key to key, in pixels. */
const AIM_INNER_R = R * 0.8;
/** How far a press must travel before its release picks what it is over (a flick), in pixels. */
const FLICK_PX = 8;

export type RingZone =
  | { readonly kind: "hub" }
  | { readonly kind: "key"; readonly index: number }
  | { readonly kind: "arc" }
  | { readonly kind: "footer" }
  | { readonly kind: "out" };

/** A box in page pixels from the dial's centre: the ring's footer, under the dial. */
export interface DialBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** What the pointer reads against besides the dial: the fanned key's arc, and the footer. */
export interface RingHeld {
  readonly fan?: OpticalArcLayout | undefined;
  readonly footer?: DialBox | undefined;
}

const inBox = (box: DialBox, x: number, y: number) => x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;

/** True when `theta` falls on the arc's name, options or pencil, give or take `margin` degrees. */
function onArc(layout: OpticalArcLayout, margin: number, theta: number) {
  const from = Math.min(layout.label.from, layout.span.from) - margin;
  const to = Math.max(layout.span.to, layout.pencilAt) + margin;
  return Math.abs(turnTo((from + to) / 2, theta)) <= (to - from) / 2;
}

/**
 * Menu aim: true when the move from `prev` to `at` (both from the dial's centre) heads outward or
 * is still in the dial's inner part, and its straight line meets the corridor within the lit key's
 * arc, its name and pencil, give or take AIM_CONE degrees. A key crossed on the way there must not
 * take over the fan. Every straight line from a key's well to its arc crosses other keys that way;
 * a sweep round the dial's outer band does not, so it switches keys at once.
 * The footer under the dial is a target from anywhere, so a move across the dial (inward or
 * outward, not a sweep) whose line meets it aims too: from an option above the dial the way down
 * to Queue heads inward. A pointer coming back up from the footer (`inward`) crosses the dial
 * toward the arc, so for it heading inward still aims at the arc. A straight line that only grazes
 * the dial's outer band looks like a sweep at that moment, so the line from where the pointer
 * `entered` the dial also aims at the footer while the move keeps to it.
 */
export function aimsAtArc(
  prev: { dx: number; dy: number },
  at: { dx: number; dy: number },
  layout: OpticalArcLayout,
  { footer, inward = false, entered }: { footer?: DialBox | undefined; inward?: boolean; entered?: { dx: number; dy: number } | undefined } = {},
): boolean {
  const vx = at.dx - prev.dx;
  const vy = at.dy - prev.dy;
  const speed = Math.hypot(vx, vy);
  const r = Math.hypot(at.dx, at.dy);
  if (speed < 0.5 || r === 0) return false;
  const radial = (vx * at.dx + vy * at.dy) / r;
  const inner = r < AIM_INNER_R;
  const across = inner || Math.abs(radial) >= AIM_OUTWARD * speed;
  const toArc = inward ? across : inner || radial >= AIM_OUTWARD * speed;
  const toFooter = !inward && footer !== undefined && across;
  // Walks the line from `at` along (ux, uy) past the dial: true once it meets a target it may aim at.
  const meets = (ux: number, uy: number, arc: boolean, box: DialBox | undefined) => {
    for (let step = 6; step <= CORRIDOR_R * 2; step += 6) {
      const x = at.dx + ux * step;
      const y = at.dy + uy * step;
      const reach = Math.hypot(x, y);
      if (reach <= DIAL_R) continue;
      if (box && inBox(box, x, y)) return true;
      if (reach > CORRIDOR_R) {
        if (box) continue;
        return false;
      }
      const theta = (((Math.atan2(x, -y) * 180) / Math.PI) + 360) % 360;
      if (arc && onArc(layout, AIM_CONE, theta)) return true;
    }
    return false;
  };
  if ((toArc || toFooter) && meets(vx / speed, vy / speed, toArc, toFooter ? footer : undefined)) return true;
  if (inward || !footer || !entered) return false;
  const sx = at.dx - entered.dx;
  const sy = at.dy - entered.dy;
  const stroke = Math.hypot(sx, sy);
  if (stroke < 0.5 || (vx * sx + vy * sy) / (speed * stroke) < AIM_AGREE) return false;
  return meets(sx / stroke, sy / stroke, false, footer);
}

/**
 * Which zone a point sits in, measured from the dial's centre, and its angle clockwise from twelve.
 * While a key is fanned (`held.fan`), the band past the corridor out to FAN_OUTER_R stays on its arc
 * wherever the arc runs, so an overshoot keeps the option lit; the footer is its own zone.
 */
export function ringZone(dx: number, dy: number, keys: number, held: RingHeld = {}): { zone: RingZone; theta: number } {
  const r = Math.hypot(dx, dy);
  const theta = (((Math.atan2(dx, -dy) * 180) / Math.PI) + 360) % 360;
  if (r <= HUB_R) return { zone: { kind: "hub" }, theta };
  if (r <= DIAL_R) return { zone: { kind: "key", index: Math.round(theta / (360 / keys)) % keys }, theta };
  if (held.footer && inBox(held.footer, dx, dy)) return { zone: { kind: "footer" }, theta };
  if (r <= CORRIDOR_R) return { zone: { kind: "arc" }, theta };
  if (held.fan && r <= FAN_OUTER_R && onArc(held.fan, FAN_MARGIN, theta)) return { zone: { kind: "arc" }, theta };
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
  // Shift held over the ring: a click on an option then queues it, and the arc says so.
  const [shiftHeld, setShiftHeld] = useState(false);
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
    // The last point the pointer was at, and a key it crossed while aiming at the arc, held back.
    let last: { dx: number; dy: number } | null = null;
    let aim: { key: string; index: number; timer: number; well: boolean } | null = null;
    // The pointer came up from the footer and has reached neither an option nor a key of its own.
    let returning = false;
    // Where the pointer last was outside the dial: the start of the line it is crossing the dial on.
    let entered: { dx: number; dy: number } | undefined;
    const dropAim = () => {
      if (aim) view.clearTimeout(aim.timer);
      aim = null;
    };
    const enterKey = (index: number) => {
      dropAim();
      zoneKey = `key:${index}`;
      latest.current.ring.enterPetal(latest.current.stops[index]!.petal);
    };

    const locate = (event: PointerEvent) => {
      const box = anchor.current?.getBoundingClientRect();
      if (!box || box.width === 0) return undefined;
      const cx = box.left + box.width / 2;
      const cy = box.top + box.height / 2;
      const dx = event.clientX - cx;
      const dy = event.clientY - cy;
      const pane = anchor.current?.closest("[data-aperture-dial]")?.querySelector("[data-aperture-ring-footer]")?.getBoundingClientRect();
      const footer = pane && pane.width > 0 ? { left: pane.left - cx, top: pane.top - cy, right: pane.right - cx, bottom: pane.bottom - cy } : undefined;
      const fan = latest.current.fanned ? latest.current.layout : undefined;
      return { ...ringZone(dx, dy, latest.current.stops.length, { fan, footer }), dx, dy, footer };
    };
    const track = (event: PointerEvent) => {
      setShiftHeld(event.shiftKey);
      const now = latest.current;
      if (now.ring.disabled || now.ring.panel.kind !== "closed" || now.stops.length === 0) return;
      const at = locate(event);
      if (!at) return;
      if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > FLICK_PX) press.moved = true;
      const { zone, theta } = at;
      const prev = last;
      last = { dx: at.dx, dy: at.dy };
      if (Math.hypot(at.dx, at.dy) > DIAL_R) entered = last;
      setHubNear(zone.kind === "hub");
      const nextKey = zone.kind === "key" ? `key:${zone.index}` : zone.kind;
      if (zone.kind === "key") {
        if (nextKey === zoneKey) dropAim();
        else {
          // Crossing another key on a straight line out to the lit key's arc holds the lit key a
          // moment (resetting while the aim holds); stopping, or turning away, hands over at once.
          const stop = now.stops[zone.index]!;
          const other = stop.petal.id !== now.named?.petal.id;
          const onWell = Math.hypot(at.dx - (stop.at.x - DIAL_CENTER) * PX, at.dy - (stop.at.y - DIAL_CENTER) * PX) <= (KEY_UNITS * PX) / 2;
          if (other && prev && now.fanned && now.layout && aimsAtArc(prev, at, now.layout, { footer: at.footer, inward: returning, entered })) {
            if (aim?.key === nextKey && aim.well && onWell) return;
            if (aim) view.clearTimeout(aim.timer);
            const index = zone.index;
            aim = { key: nextKey, index, well: onWell, timer: view.setTimeout(() => enterKey(index), onWell ? AIM_WELL_MS : AIM_GRACE_MS) };
            return;
          }
          returning = false;
          enterKey(zone.index);
        }
        return;
      }
      dropAim();
      // On the way to the footer (its Queue toggle, say) the fan stays open for the next pick.
      if (zone.kind === "footer") {
        returning = true;
        if (zoneKey !== "footer" && now.fanned) now.ring.holdFan();
      }
      if (zone.kind === "arc") {
        if (zoneKey !== "arc" && now.fanned) now.ring.holdFan();
        if (now.named && now.fanned && now.layout) {
          const index = pickSegment(now.layout.segments, theta);
          if (index !== undefined) {
            returning = false;
            setOption({ petal: now.named.petal.id, index });
          }
        }
      }
      if (zone.kind === "hub" || zone.kind === "out") returning = false;
      if (zone.kind === "out" && zoneKey !== "out" && zoneKey !== "") now.ring.releaseFanSoon();
      zoneKey = nextKey;
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const at = locate(event);
      press = at && (at.zone.kind === "hub" || at.zone.kind === "key") ? { x: event.clientX, y: event.clientY, moved: false } : null;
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
    const shift = (event: KeyboardEvent) => {
      if (event.key === "Shift") setShiftHeld(event.type === "keydown");
    };
    const leave = () => {
      dropAim();
      last = null;
      returning = false;
      entered = undefined;
      if (zoneKey !== "" && zoneKey !== "out") latest.current.ring.releaseFanSoon();
      zoneKey = "";
      setHubNear(false);
    };
    view.addEventListener("pointermove", track, { passive: true });
    view.addEventListener("pointerdown", down, { capture: true });
    view.addEventListener("pointerup", up, { capture: true });
    view.document.documentElement.addEventListener("pointerleave", leave);
    view.addEventListener("keydown", shift, { capture: true });
    view.addEventListener("keyup", shift, { capture: true });
    return () => {
      dropAim();
      view.removeEventListener("pointermove", track);
      view.removeEventListener("pointerdown", down, { capture: true });
      view.removeEventListener("pointerup", up, { capture: true });
      view.document.documentElement.removeEventListener("pointerleave", leave);
      view.removeEventListener("keydown", shift, { capture: true });
      view.removeEventListener("keyup", shift, { capture: true });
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
        <g className="op-focus" data-active={lit ? "" : undefined} data-fanned={options.length > 0 ? "" : undefined} style={{ rotate: `${turn}deg` }}>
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
          queues={ring.queueing || shiftHeld}
          onLight={(index) => setOption({ petal: named.petal.id, index })}
        />
      ) : null}
    </>
  );
}
