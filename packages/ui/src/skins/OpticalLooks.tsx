import type { CSSProperties, ReactNode } from "react";

import { DIAL_CENTER as C, type Point, arcPath, bandPath, polar, spokes } from "./optical";

/* The three optical skins, ported from the Doop studies (canvas VmagPd0jK5): 1 Machined Lens,
   2 Liquid Optics, 3 Hairline Frost. Each draws only its look; OpticalRing wires every key.
   Colours are the --op-* variables of optical.css, mixed for either scheme with light-dark(). */

/** A gradient or filter id, unique per ring so two rings on a page never share one. */
export type OpticalRef = (name: string) => { readonly id: string; readonly url: string };

export interface OpticalLook {
  /** The dial's body under the keys: bezel, face, ticks, hairlines. */
  readonly Body: (props: { readonly ids: OpticalRef }) => ReactNode;
  /** What marks the active key, drawn at twelve o'clock and turned to it. */
  readonly Focus: (props: { readonly ids: OpticalRef }) => ReactNode;
  /** One key's well, resting (.op-off) and lit (.op-on), centred on `at`. */
  readonly Well: (props: { readonly ids: OpticalRef; readonly at: Point }) => ReactNode;
  /** The centre: the six-blade iris in its housing. */
  readonly Hub: (props: { readonly ids: OpticalRef }) => ReactNode;
  readonly Defs: (props: { readonly ids: OpticalRef }) => ReactNode;
}

const paint = (fill?: string, stroke?: string, extra?: CSSProperties): CSSProperties => ({
  ...(fill ? { fill } : { fill: "none" }),
  ...(stroke ? { stroke } : {}),
  ...extra,
});
const v = (name: string) => `var(--op-${name})`;
const Stop = ({ at, color, opacity }: { at: number; color: string; opacity?: number }) => (
  <stop offset={at} style={{ stopColor: color, ...(opacity === undefined ? {} : { stopOpacity: opacity }) }} />
);

function Ticks({ inner, outer, step, start = 0, skip, color, width }: {
  inner: number; outer: number; step: number; start?: number; skip?: (angle: number) => boolean; color: string; width: number;
}) {
  return (
    <g style={{ stroke: color, strokeWidth: width }}>
      {spokes(inner, outer, step, start, skip).map(({ angle, ...line }) => <line key={angle} {...line} />)}
    </g>
  );
}

/* ── The iris every skin shares: six blades round a hexagonal stop ── */

const BLADES = [
  ["M203.88 214.49L104.89 313.48L68.65 178.25Z", 0.18],
  ["M189.39 210.61L54.16 174.37L153.16 75.38Z", -0.12],
  ["M185.51 196.12L149.28 60.89L284.51 97.12Z", 0.26],
  ["M196.12 185.51L295.11 86.52L331.35 221.75Z", -0.2],
  ["M210.61 189.39L345.84 225.63L246.84 324.62Z", 0.1],
  ["M214.49 203.88L250.72 339.11L115.49 302.88Z", -0.26],
] as const;
const STOP = "214.49,203.88 203.88,214.49 189.39,210.61 185.51,196.12 196.12,185.51 210.61,189.39";
const bladeEdge = (path: string) => {
  const [apex, , tip] = [...path.matchAll(/([\d.]+) ([\d.]+)/gu)].map((match) => ({ x: Number(match[1]), y: Number(match[2]) }));
  return { x1: apex!.x, y1: apex!.y, x2: tip!.x, y2: tip!.y };
};

function Iris({ ids, radius, stop }: { ids: OpticalRef; radius: number; stop: string }) {
  return (
    <>
      <g clipPath={ids("irisClip").url}>
        <g className="op-blades">
          {BLADES.map(([path, shade]) => {
            const edge = bladeEdge(path);
            return (
              <g key={path}>
                <path d={path} fill={ids("blade").url} />
                <path d={path} style={{ fill: shade > 0 ? "#fff" : "#000", fillOpacity: Math.abs(shade) * 0.9 }} />
                <line {...edge} y1={edge.y1 + 1.2} y2={edge.y2 + 1.2} style={{ stroke: v("blade-shadow"), strokeWidth: 2.4 }} />
                <line {...edge} style={{ stroke: v("blade-edge"), strokeWidth: 1.3 }} />
              </g>
            );
          })}
        </g>
      </g>
      <polygon points={STOP} style={{ fill: stop, stroke: "rgb(0 0 0 / 0.55)" }} />
      <circle cx={195.5} cy={195} r={3.2} style={{ fill: "rgb(255 255 255 / 0.58)" }} />
      <circle cx={204} cy={205} r={1.2} style={{ fill: "rgb(170 200 255 / 0.4)" }} />
      <circle cx={C} cy={C} r={radius} style={paint(undefined, v("iris-rim"), { strokeWidth: 2 })} />
    </>
  );
}

const IrisClip = ({ ids, radius }: { ids: OpticalRef; radius: number }) => (
  <clipPath id={ids("irisClip").id}>
    <circle cx={C} cy={C} r={radius} />
  </clipPath>
);
const BladeGradient = ({ ids, from, to }: { ids: OpticalRef; from: number; to: number }) => (
  <linearGradient id={ids("blade").id} gradientUnits="userSpaceOnUse" x1={from} y1={from} x2={to} y2={to}>
    <Stop at={0} color={v("blade-from")} />
    <Stop at={1} color={v("blade-to")} />
  </linearGradient>
);

/* ── 1. Machined Lens: one detent lit, everything else machined silence ── */

export const LENS: OpticalLook = {
  Defs: ({ ids }) => (
    <>
      <radialGradient id={ids("face").id} cx="38%" cy="30%" r="80%">
        <Stop at={0} color={v("face-from")} />
        <Stop at={1} color={v("face-to")} />
      </radialGradient>
      <linearGradient id={ids("cham").id} x1={0} y1={0} x2={1} y2={1}>
        <Stop at={0} color={v("cham-light")} />
        <Stop at={0.5} color={v("cham-light")} opacity={0} />
        <Stop at={1} color={v("cham-dark")} />
      </linearGradient>
      <linearGradient id={ids("chamIn").id} x1={0} y1={0} x2={1} y2={1}>
        <Stop at={0} color={v("cham-dark")} />
        <Stop at={0.55} color={v("cham-dark")} opacity={0} />
        <Stop at={1} color={v("cham-light")} />
      </linearGradient>
      <radialGradient id={ids("well").id} cx="50%" cy="35%" r="70%">
        <Stop at={0} color={v("well-from")} />
        <Stop at={1} color={v("well-to")} />
      </radialGradient>
      <radialGradient id={ids("lit").id} cx="45%" cy="35%" r="75%">
        <Stop at={0} color="#3a1a10" />
        <Stop at={0.7} color="#1a0d09" />
        <Stop at={1} color="#100806" />
      </radialGradient>
      <radialGradient id={ids("glow").id}>
        <Stop at={0} color={v("accent")} opacity={0.38} />
        <Stop at={1} color={v("accent")} opacity={0} />
      </radialGradient>
      <radialGradient id={ids("sapphire").id} cx="40%" cy="35%" r="70%">
        <Stop at={0} color={v("sapphire-from")} />
        <Stop at={1} color={v("sapphire-to")} />
      </radialGradient>
      <BladeGradient ids={ids} from={160} to={240} />
      <IrisClip ids={ids} radius={47} />
    </>
  ),
  Body: ({ ids }) => (
    <>
      {/* 72 knurl detents: a long one every 30 degrees, a short one every 5. */}
      <Ticks inner={181} outer={193} step={30} color={v("knurl")} width={1.3} />
      <Ticks inner={184} outer={193} step={5} skip={(angle) => angle % 30 === 0} color={v("knurl-fine")} width={0.8} />
      <circle cx={C} cy={C} r={175} style={paint(undefined, ids("cham").url, { strokeWidth: 3 })} />
      <circle cx={C} cy={C} r={172} fill={ids("face").url} />
      <circle cx={C} cy={C} r={171} style={paint(undefined, ids("chamIn").url, { strokeWidth: 2 })} />
      <Ticks inner={80} outer={158} step={60} start={30} color={v("hairline")} width={1} />
      <circle cx={C} cy={C} r={150} style={paint(undefined, v("hairline"))} />
      <path d={arcPath(166, -76, -5)} style={paint(undefined, v("face-sheen"), { strokeWidth: 1.2, strokeLinecap: "round" })} />
    </>
  ),
  Focus: () => {
    const dot = polar(186.6, 0);
    const tick = { from: polar(197, 0), to: polar(212, 0) };
    return (
      <>
        <circle cx={dot.x} cy={dot.y} r={6} style={{ fill: v("accent"), fillOpacity: 0.22 }} />
        <circle cx={dot.x} cy={dot.y} r={3.4} style={{ fill: v("accent") }} />
        <circle cx={dot.x - 0.9} cy={dot.y - 1} r={1} style={{ fill: "rgb(255 255 255 / 0.7)" }} />
        <line x1={tick.from.x} y1={tick.from.y} x2={tick.to.x} y2={tick.to.y} style={{ stroke: v("accent"), strokeOpacity: 0.7 }} />
      </>
    );
  },
  Well: ({ ids, at: { x, y } }) => (
    <>
      <circle className="op-on" cx={x} cy={y} r={46} fill={ids("glow").url} />
      <circle cx={x} cy={y + 1.2} r={27} style={{ fill: v("well-lip") }} />
      <circle className="op-off" cx={x} cy={y} r={26.5} fill={ids("well").url} style={{ stroke: v("well-edge") }} />
      <g className="op-on">
        <circle cx={x} cy={y} r={26.5} fill={ids("lit").url} style={{ stroke: v("accent"), strokeWidth: 1.6 }} />
        <circle cx={x} cy={y} r={22.5} style={paint(undefined, "rgb(255 140 100 / 0.28)")} />
        <ellipse cx={x - 7} cy={y - 15} rx={9} ry={3.2} transform={`rotate(-25 ${x - 7} ${y - 15})`} style={{ fill: "rgb(255 220 200 / 0.22)" }} />
      </g>
    </>
  ),
  Hub: ({ ids }) => (
    <>
      <circle cx={C} cy={C} r={62} style={{ fill: v("hub") }} />
      <circle cx={C} cy={C} r={62} style={paint(undefined, ids("chamIn").url, { strokeWidth: 2 })} />
      <circle cx={C} cy={C} r={54} style={paint(undefined, ids("cham").url, { strokeWidth: 2.5 })} />
      <Ticks inner={56} outer={59.5} step={10} color={v("knurl-fine")} width={0.6} />
      <circle cx={C} cy={C} r={50} fill={ids("sapphire").url} />
      <Iris ids={ids} radius={47} stop={ids("sapphire").url} />
      <path d={arcPath(49, -70, 20)} style={paint(undefined, "rgb(255 255 255 / 0.22)", { strokeWidth: 1.2, strokeLinecap: "round" })} />
    </>
  ),
};

/* ── 2. Liquid Optics: light bends where you point; nothing else holds weight ── */

function Drop({ ids, at: { x, y }, r, fill, rim, rimWidth = 1 }: { ids: OpticalRef; at: Point; r: number; fill: string; rim: string; rimWidth?: number }) {
  const k = r / 26;
  return (
    <>
      <ellipse cx={x + 3 * k} cy={y + 16.12 * k} rx={23.4 * k} ry={10.92 * k} filter={ids("blur6").url} style={{ fill: v("drop-shadow") }} />
      <ellipse cx={x + 4.68 * k} cy={y + 24.7 * k} rx={16.12 * k} ry={5.2 * k} fill={ids("caustic").url} />
      <circle cx={x} cy={y} r={r} fill={fill} />
      <circle cx={x} cy={y} r={r - 0.5} style={paint(undefined, rim, { strokeWidth: rimWidth })} />
    </>
  );
}
function Glints({ ids, at: { x, y }, r }: { ids: OpticalRef; at: Point; r: number }) {
  const k = r / 26;
  const spec = { x: x - 7.8 * k, y: y - 13.52 * k };
  return (
    <>
      <ellipse cx={spec.x} cy={spec.y} rx={11.96 * k} ry={4.42 * k} transform={`rotate(-32 ${spec.x} ${spec.y})`} filter={ids("blur1").url} style={{ fill: v("specular") }} />
      <circle cx={x - 13 * k} cy={y - 5.2 * k} r={1.3 * k} style={{ fill: "rgb(255 255 255 / 0.8)" }} />
      <path d={arcPath(23 * k, 75, 175, { center: 0, origin: { x: -x, y: -y } })} style={paint(undefined, v("refraction"), { strokeWidth: 1.6, strokeLinecap: "round" })} />
    </>
  );
}

export const LIQUID: OpticalLook = {
  Defs: ({ ids }) => (
    <>
      <radialGradient id={ids("drop").id} cx="38%" cy="32%" r="68%">
        <Stop at={0} color={v("drop-0")} />
        <Stop at={0.5} color={v("drop-1")} />
        <Stop at={0.86} color={v("drop-2")} />
        <Stop at={1} color={v("drop-3")} />
      </radialGradient>
      <radialGradient id={ids("lit").id} cx="38%" cy="32%" r="68%">
        <Stop at={0} color={v("lit-0")} />
        <Stop at={0.55} color={v("lit-1")} />
        <Stop at={0.88} color={v("lit-2")} />
        <Stop at={1} color={v("lit-3")} />
      </radialGradient>
      <radialGradient id={ids("caustic").id}>
        <Stop at={0} color={v("caustic")} />
        <Stop at={1} color={v("caustic")} opacity={0} />
      </radialGradient>
      <radialGradient id={ids("causticLit").id}>
        <Stop at={0} color={v("accent")} opacity={0.55} />
        <Stop at={1} color={v("accent")} opacity={0} />
      </radialGradient>
      <filter id={ids("blur6").id} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={6} />
      </filter>
      <filter id={ids("blur1").id} x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation={0.7} />
      </filter>
      <BladeGradient ids={ids} from={152} to={248} />
      <IrisClip ids={ids} radius={48} />
    </>
  ),
  Body: () => (
    <>
      <circle cx={C} cy={C} r={118} style={paint(undefined, v("orbit"), { strokeDasharray: "1 5" })} />
      <circle cx={C} cy={C} r={170} style={paint(undefined, v("orbit-faint"))} />
      <path d={arcPath(170, -80, 10)} style={paint(undefined, v("orbit-sheen"), { strokeWidth: 1.4, strokeLinecap: "round" })} />
    </>
  ),
  Focus: () => (
    <>
      {[
        [160, 3.2],
        [175, 2.4],
        [188, 1.7],
        [200, 1.2],
      ].map(([radius, size]) => {
        const at = polar(radius!, 0);
        return (
          <g key={radius}>
            <circle cx={at.x} cy={at.y} r={size} style={{ fill: v("accent"), fillOpacity: 0.75 }} />
            <circle cx={at.x - size! * 0.3} cy={at.y - size! * 0.35} r={size! * 0.3} style={{ fill: "rgb(255 255 255 / 0.8)" }} />
          </g>
        );
      })}
    </>
  ),
  Well: ({ ids, at }) => (
    <>
      <g className="op-off">
        <Drop ids={ids} at={at} r={26} fill={ids("drop").url} rim={v("drop-rim")} />
        <Glints ids={ids} at={at} r={26} />
      </g>
      <g className="op-on">
        <circle cx={at.x} cy={at.y} r={49} fill={ids("causticLit").url} opacity={0.55} />
        <Drop ids={ids} at={at} r={33} fill={ids("lit").url} rim={v("accent")} rimWidth={1.6} />
        <Glints ids={ids} at={at} r={33} />
      </g>
    </>
  ),
  Hub: ({ ids }) => {
    const center = { x: C, y: C };
    return (
      <>
        <Drop ids={ids} at={center} r={58} fill={ids("drop").url} rim={v("drop-rim")} />
        <Iris ids={ids} radius={48} stop={v("stop")} />
        <circle cx={C} cy={C} r={57} fill={ids("drop").url} fillOpacity={0.9} />
        <Glints ids={ids} at={center} r={58} />
      </>
    );
  },
};

/* ── 3. Hairline Frost: one indigo sector; every other line is one pixel and eight percent ── */

export const FROST: OpticalLook = {
  Defs: ({ ids }) => {
    const from = polar(194.5, -30);
    const to = polar(194.5, 30);
    return (
      <>
        <filter id={ids("grain").id}>
          <feTurbulence type="fractalNoise" baseFrequency={0.9} numOctaves={2} stitchTiles="stitch" />
          <feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .55 0" />
        </filter>
        <clipPath id={ids("disc").id}>
          <circle cx={C} cy={C} r={195} />
        </clipPath>
        <radialGradient id={ids("sector").id} gradientUnits="userSpaceOnUse" cx={C} cy={C} r={195}>
          <Stop at={0.45} color={v("accent")} opacity={0} />
          <Stop at={0.8} color={v("accent")} opacity={0.07} />
          <Stop at={1} color={v("accent")} opacity={0.2} />
        </radialGradient>
        <linearGradient id={ids("sweep").id} gradientUnits="userSpaceOnUse" x1={from.x} y1={from.y} x2={to.x} y2={to.y}>
          <Stop at={0} color={v("accent")} opacity={0} />
          <Stop at={0.5} color={v("accent-hi")} />
          <Stop at={1} color={v("accent")} opacity={0} />
        </linearGradient>
        <radialGradient id={ids("well").id} cx="50%" cy="30%" r="75%">
          <Stop at={0} color={v("well-from")} />
          <Stop at={1} color={v("well-to")} />
        </radialGradient>
        <BladeGradient ids={ids} from={151} to={249} />
        <IrisClip ids={ids} radius={49} />
      </>
    );
  },
  Body: ({ ids }) => (
    <>
      <rect width={400} height={400} filter={ids("grain").url} clipPath={ids("disc").url} opacity={0.06} />
      <circle cx={C} cy={C} r={150} style={paint(undefined, v("hairline"))} />
      <circle cx={C} cy={C} r={88} style={paint(undefined, v("hairline"))} />
      <Ticks inner={88} outer={195} step={60} start={30} color={v("hairline")} width={1} />
      {/* 120 micro-ticks: a longer one every 30 degrees, a short one every 3. */}
      <Ticks inner={183} outer={191} step={30} color={v("tick")} width={0.7} />
      <Ticks inner={187} outer={191} step={3} skip={(angle) => angle % 30 === 0} color={v("tick-fine")} width={0.7} />
      <circle cx={C} cy={C} r={195.5} style={paint(undefined, v("rim"))} />
      <path d={arcPath(195.5, -70, 30)} style={paint(undefined, v("rim-sheen"), { strokeLinecap: "round" })} />
    </>
  ),
  Focus: ({ ids }) => {
    const tick = { from: polar(178, 0), to: polar(195, 0) };
    return (
      <>
        <path d={bandPath(88, 195, -30, 30)} fill={ids("sector").url} />
        <path d={arcPath(194.5, -32, 32)} style={paint(undefined, ids("sweep").url, { strokeWidth: 1.6, strokeLinecap: "round" })} />
        {[-30, 30].map((angle) => {
          const from = polar(88, angle);
          const to = polar(195, angle);
          return <line key={angle} x1={from.x} y1={from.y} x2={to.x} y2={to.y} style={{ stroke: v("accent"), strokeOpacity: 0.2 }} />;
        })}
        <line x1={tick.from.x} y1={tick.from.y} x2={tick.to.x} y2={tick.to.y} style={{ stroke: v("accent"), strokeWidth: 2.2, strokeLinecap: "round" }} />
      </>
    );
  },
  Well: ({ ids, at: { x, y } }) => {
    const shade = arcPath(24, -70, 70, { center: 0, origin: { x: -x, y: -y } });
    const light = arcPath(24.5, 120, 240, { center: 0, origin: { x: -x, y: -y } });
    return (
      <>
        <circle className="op-on" cx={x} cy={y} r={34} style={{ fill: v("accent"), fillOpacity: 0.12 }} />
        <circle className="op-off" cx={x} cy={y} r={25} fill={ids("well").url} style={{ stroke: v("well-edge") }} />
        <circle className="op-on" cx={x} cy={y} r={25} style={{ fill: v("accent"), fillOpacity: 0.22, stroke: v("accent") }} />
        <path d={shade} style={paint(undefined, v("well-shade"), { strokeWidth: 1.4 })} />
        <path className="op-off" d={light} style={paint(undefined, v("well-light"))} />
        <path className="op-on" d={light} style={paint(undefined, v("accent-hi"), { strokeOpacity: 0.7 })} />
      </>
    );
  },
  Hub: ({ ids }) => (
    <>
      <circle cx={C} cy={C} r={62} style={{ fill: v("hub"), stroke: v("well-edge") }} />
      <circle cx={C} cy={C} r={55} style={paint(undefined, v("hairline"))} />
      <Ticks inner={57} outer={60} step={6} color={v("tick-fine")} width={0.6} />
      <Iris ids={ids} radius={49} stop={v("stop")} />
      <path d={arcPath(49, -68, 15)} style={paint(undefined, "rgb(255 255 255 / 0.35)", { strokeLinecap: "round" })} />
    </>
  ),
};
