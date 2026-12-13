import { MessageCircleIcon } from "lucide-react";

import { ActiveLabel, AskHub, PetalIcon, around, keyProps, ringStops } from "./lookKit";
import type { ApertureRingSkinProps } from "./types";

/* Four looks for the same ring, drawn small. Each is a component plus a block in looks.css, which
   also dresses the handle and the edited turn under the same [data-aperture-skin] id. */

const activeStop = <T extends { petal: { id: string } }>(stops: ReadonlyArray<T>, id: string | null) =>
  stops.find((stop) => stop.petal.id === id);

/** 1. Frost: one frosted disc, a hairline edge, keys as soft wells on it. */
export function FrostSkin({ ring }: ApertureRingSkinProps) {
  const c = 66;
  const stops = ringStops(ring, c, c, 45);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      <div aria-hidden="true" className="lk-frost-disc absolute inset-0 rounded-full" />
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-frost-key pointer-events-auto absolute z-10 grid size-8.5 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="size-4" />
        </button>
      ))}
      <AskHub ring={ring} className="lk-frost-hub size-7 rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 70, active.degrees)} degrees={active.degrees} className="lk-frost-label" /> : null}
    </>
  );
}

/** 2. Liquid: clear beads that bend the light, almost no frost, a bright rim. */
export function LiquidSkin({ ring }: ApertureRingSkinProps) {
  const c = 74;
  const stops = ringStops(ring, c, c, 50);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-liquid-bead pointer-events-auto absolute z-10 grid size-10 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="lk-halo size-4.5" />
        </button>
      ))}
      <AskHub ring={ring} className="lk-liquid-bead lk-liquid-hub size-6 rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 78, active.degrees)} degrees={active.degrees} className="lk-liquid-label" /> : null}
    </>
  );
}

/** 3. Capsule: a horizontal frosted pill of keys instead of a ring; the name drops beneath. */
export function CapsuleSkin({ ring }: ApertureRingSkinProps) {
  const step = 32;
  const keys = ring.primaryPetals.map((petal, index) => ({ petal, x: 22 + index * step }));
  const active = keys.find((key) => key.petal.id === ring.activeId);
  return (
    <>
      <div aria-hidden="true" className="lk-capsule absolute inset-0 rounded-full" />
      {keys.map(({ petal, x }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-capsule-key pointer-events-auto absolute top-1/2 z-10 grid size-7.5 -translate-1/2 place-items-center rounded-full" style={{ left: x }}>
          <PetalIcon petal={petal} className="size-4" />
        </button>
      ))}
      <span aria-hidden="true" className="lk-capsule-rule absolute top-1/2 h-4 w-px -translate-y-1/2" style={{ left: 22 + keys.length * step - 12 }} />
      <AskHub ring={ring} className="lk-capsule-key top-1/2 grid size-7.5 place-items-center rounded-full" style={{ left: 22 + keys.length * step + 6 }}>
        <MessageCircleIcon aria-hidden="true" className="size-4" strokeWidth={1.6} />
      </AskHub>
      {active ? <ActiveLabel ring={ring} at={{ x: active.x, y: 46 }} degrees={180} translate="-50% 0" className="lk-capsule-label" /> : null}
    </>
  );
}

/** 4. Bloom: a tight cluster of dots; the one under the pointer blooms into its glyph and name. */
export function BloomSkin({ ring }: ApertureRingSkinProps) {
  const c = 38;
  const stops = ringStops(ring, c, c, 23);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-bloom-dot pointer-events-auto absolute z-10 grid -translate-1/2 place-items-center rounded-full before:absolute before:-inset-2 before:rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="lk-bloom-glyph size-3.5" strokeWidth={1.8} />
        </button>
      ))}
      <AskHub ring={ring} className="lk-bloom-hub size-1.5 rounded-full before:absolute before:-inset-2 before:rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 40, active.degrees)} degrees={active.degrees} className="lk-bloom-label" /> : null}
    </>
  );
}
