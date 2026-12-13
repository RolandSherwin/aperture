import { MessageCircleIcon } from "lucide-react";

import { ApertureEditPencil } from "./ApertureEditPencil";
import { ApertureOptionStack } from "./ApertureOptionStack";
import { ActiveLabel, AskHub, PetalIcon, around, keyProps, ringStops } from "./lookKit";
import type { ApertureRingSkinProps } from "./types";

/* Ten looks for the same ring, drawn small. Each is a component plus a block in looks.css, which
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

/** 3. Smoke: a dark smoked-glass dial in both themes, hairline spokes, white glyphs. */
export function SmokeSkin({ ring }: ApertureRingSkinProps) {
  const c = 68;
  const stops = ringStops(ring, c, c, 45);
  const active = activeStop(stops, ring.activeId);
  const spokes = ringStops(ring, c, c, 1, 180 / ring.primaryPetals.length);
  return (
    <>
      <div aria-hidden="true" className="lk-smoke-disc absolute inset-0 rounded-full" />
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 136 136">
        {spokes.map(({ degrees }) => {
          const a = around(c, c, 25, degrees);
          const b = around(c, c, 66, degrees);
          return <line key={degrees} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="lk-smoke-spoke" />;
        })}
        <circle cx={c} cy={c} r={22} className="lk-smoke-spoke" fill="none" />
      </svg>
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-smoke-key pointer-events-auto absolute z-10 grid size-9 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="size-4" strokeWidth={1.5} />
        </button>
      ))}
      <AskHub ring={ring} className="lk-smoke-hub size-2 rounded-full before:absolute before:-inset-4 before:rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 74, active.degrees)} degrees={active.degrees} className="lk-smoke-label" /> : null}
    </>
  );
}

/** 4. Capsule: a horizontal frosted pill of keys instead of a ring; the name drops beneath. */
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

/** 5. Matte: no glass at all; raised paper keys with a fine ring and a one-pixel drop. */
export function MatteSkin({ ring }: ApertureRingSkinProps) {
  const c = 60;
  const stops = ringStops(ring, c, c, 42);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-matte-key pointer-events-auto absolute z-10 grid size-8.5 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="size-4" strokeWidth={1.7} />
        </button>
      ))}
      <AskHub ring={ring} className="lk-matte-hub size-6 rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 66, active.degrees)} degrees={active.degrees} className="lk-matte-label" /> : null}
    </>
  );
}

/** 6. Line: one hairline circle and nothing filled; each glyph knocks the page out behind it. */
export function LineSkin({ ring }: ApertureRingSkinProps) {
  const c = 58;
  const stops = ringStops(ring, c, c, 42);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible" viewBox="0 0 116 116">
        <circle cx={c} cy={c} r={42} className="lk-line-circle" fill="none" />
      </svg>
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-line-key pointer-events-auto absolute z-10 grid size-7 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="size-4" strokeWidth={1.4} />
        </button>
      ))}
      <AskHub ring={ring} className="lk-line-hub size-1.5 rounded-full before:absolute before:-inset-4 before:rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 60, active.degrees)} degrees={active.degrees} className="lk-line-label" /> : null}
    </>
  );
}

/** 7. Iris: the camera aperture kept to six frosted blades round a hexagonal opening. */
export function IrisSkin({ ring }: ApertureRingSkinProps) {
  const c = 58;
  const outer = 56;
  const inner = 15;
  const twist = 38;
  const gap = 2.2;
  const count = ring.primaryPetals.length;
  const span = 360 / count;
  const fmt = (p: { x: number; y: number }) => `${p.x.toFixed(2)} ${p.y.toFixed(2)}`;
  const blades = ring.primaryPetals.map((petal, index) => {
    const a = index * span - span / 2;
    const p1 = around(c, c, outer, a + gap);
    const p2 = around(c, c, outer, a + span - gap);
    const p3 = around(c, c, inner, a + span + twist);
    const p4 = around(c, c, inner, a + twist);
    const path = `M ${fmt(p1)} A ${outer} ${outer} 0 0 1 ${fmt(p2)} L ${fmt(p3)} L ${fmt(p4)} Z`;
    const degrees = a + span / 2 + twist / 3;
    return { petal, path, degrees, icon: around(c, c, 38, degrees) };
  });
  const active = blades.find((blade) => blade.petal.id === ring.activeId);
  return (
    <>
      {blades.map(({ petal, path }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-iris-blade pointer-events-auto absolute inset-0 z-10" style={{ clipPath: `path("${path}")` }}>
          <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full" viewBox="0 0 116 116">
            <path d={path} className="lk-iris-edge" fill="none" />
          </svg>
        </button>
      ))}
      {/* Icons sit outside the clipped blades so a twist never cuts them. */}
      {blades.map(({ petal, icon }) => (
        <span key={petal.id} aria-hidden="true" data-active={ring.activeId === petal.id ? "" : undefined} className="lk-iris-glyph pointer-events-none absolute z-20 -translate-1/2" style={{ left: icon.x, top: icon.y }}>
          <PetalIcon petal={petal} className="size-3.5" strokeWidth={1.7} />
        </span>
      ))}
      <AskHub ring={ring} className="lk-iris-hub size-2 rounded-full before:absolute before:-inset-3 before:rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 62, active.degrees)} degrees={active.degrees} className="lk-iris-label" /> : null}
    </>
  );
}

/** 8. Bloom: a tight cluster of dots; the one under the pointer blooms into its glyph and name. */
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

/** 9. Type: the actions as words round the selection, no glyphs, no fills, no chips. */
export function TypeSkin({ ring }: ApertureRingSkinProps) {
  const cx = 110;
  const cy = 64;
  const count = ring.primaryPetals.length;
  const words = ring.primaryPetals.map((petal, index) => {
    const degrees = (index * 360) / count;
    const angle = (degrees * Math.PI) / 180;
    return { petal, degrees, x: cx + 66 * Math.sin(angle), y: cy - 46 * Math.cos(angle) };
  });
  const active = words.find((word) => word.petal.id === ring.activeId);
  return (
    <>
      {words.map(({ petal, x, y, degrees }) => (
        <button
          key={petal.id}
          {...keyProps(ring, petal)}
          className="lk-type-word pointer-events-auto absolute z-10 whitespace-nowrap"
          style={{ left: x, top: y, translate: degrees === 0 || degrees === 180 ? "-50% -50%" : Math.sin((degrees * Math.PI) / 180) > 0 ? "-30% -50%" : "-70% -50%" }}
        >
          {petal.label}
        </button>
      ))}
      <AskHub ring={ring} className="lk-type-hub" style={{ left: cx, top: cy }}>
        ask
      </AskHub>
      {active ? (
        <div className="absolute z-30" style={{ left: active.x, top: active.y + 12 }}>
          <div className="-translate-x-1/2 pt-1">
            <ApertureEditPencil ring={ring} />
          </div>
          {ring.fanPetal?.id === active.petal.id ? <ApertureOptionStack ring={ring} align="start" className="absolute top-full -ms-2" /> : null}
        </div>
      ) : null}
    </>
  );
}

/** 10. Prism: the bold one. A glass orb with a spectral rim, keys that catch colour on hover. */
export function PrismSkin({ ring }: ApertureRingSkinProps) {
  const c = 86;
  const stops = ringStops(ring, c, c, 60);
  const active = activeStop(stops, ring.activeId);
  return (
    <>
      <div aria-hidden="true" className="lk-prism-rim absolute inset-0 rounded-full" />
      <div aria-hidden="true" className="lk-prism-disc absolute inset-[3px] rounded-full" />
      {stops.map(({ petal, x, y }) => (
        <button key={petal.id} {...keyProps(ring, petal)} className="lk-prism-key pointer-events-auto absolute z-10 grid size-10.5 -translate-1/2 place-items-center rounded-full" style={{ left: x, top: y }}>
          <PetalIcon petal={petal} className="size-4.5" strokeWidth={1.6} />
        </button>
      ))}
      <AskHub ring={ring} className="lk-prism-hub size-10 rounded-full" style={{ left: c, top: c }} />
      {active ? <ActiveLabel ring={ring} at={around(c, c, 92, active.degrees)} degrees={active.degrees} className="lk-prism-label" /> : null}
    </>
  );
}
