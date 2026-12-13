/* Geometry shared by the three optical skins. The dial is drawn in a 400-unit square, centre 200,
   the same units the Doop studies use; the option arc and its labels are drawn in page pixels so
   their text stays readable at the dial's true desktop size. Angles are degrees clockwise from
   twelve o'clock. */

export const DIAL_UNITS = 400;
export const DIAL_CENTER = 200;
/** Where the six petal wells sit. */
export const PETAL_RADIUS = 118;
/** The dial's drawn size on the page, in pixels. */
export const DIAL_PX = 140;

export interface Point {
  readonly x: number;
  readonly y: number;
}

export const polar = (radius: number, degrees: number, center = DIAL_CENTER): Point => {
  const angle = (degrees * Math.PI) / 180;
  return { x: center + radius * Math.sin(angle), y: center - radius * Math.cos(angle) };
};

const xy = ({ x, y }: Point, origin: Point) => `${(x - origin.x).toFixed(2)} ${(y - origin.y).toFixed(2)}`;
const NO_SHIFT: Point = { x: 0, y: 0 };

/** An open arc from `from` to `to`; `reverse` draws it counter-clockwise from `to`, so text on it reads upright on the lower half. */
export function arcPath(radius: number, from: number, to: number, { center = DIAL_CENTER, origin = NO_SHIFT, reverse = false } = {}) {
  const large = to - from > 180 ? 1 : 0;
  const [start, end] = reverse ? [to, from] : [from, to];
  return `M ${xy(polar(radius, start, center), origin)} A ${radius} ${radius} 0 ${large} ${reverse ? 0 : 1} ${xy(polar(radius, end, center), origin)}`;
}

/** A closed ring band between two radii and two angles. */
export function bandPath(inner: number, outer: number, from: number, to: number, { center = DIAL_CENTER, origin = NO_SHIFT } = {}) {
  const large = to - from > 180 ? 1 : 0;
  return [
    `M ${xy(polar(outer, from, center), origin)}`,
    `A ${outer} ${outer} 0 ${large} 1 ${xy(polar(outer, to, center), origin)}`,
    `L ${xy(polar(inner, to, center), origin)}`,
    `A ${inner} ${inner} 0 ${large} 0 ${xy(polar(inner, from, center), origin)}`,
    "Z",
  ].join(" ");
}

/** The box a ring band covers, sampled along both edges. */
export function bandBounds(inner: number, outer: number, from: number, to: number, center: number) {
  const steps = Math.max(2, Math.ceil(to - from));
  const points = Array.from({ length: steps + 1 }, (_, step) => from + ((to - from) * step) / steps).flatMap((angle) => [
    polar(inner, angle, center),
    polar(outer, angle, center),
  ]);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

/** Radial strokes from `inner` to `outer`, one every `step` degrees from `start`. */
export const spokes = (inner: number, outer: number, step: number, start = 0, skip?: (angle: number) => boolean) =>
  Array.from({ length: Math.round(360 / step) }, (_, index) => start + index * step)
    .filter((angle) => !skip?.(angle))
    .map((angle) => {
      const from = polar(inner, angle);
      const to = polar(outer, angle);
      return { angle, x1: from.x, y1: from.y, x2: to.x, y2: to.y };
    });

/** A 10px mono capital's advance, in pixels, before letter spacing. */
const MONO_ADVANCE = 6.1;
/** A text label's angular width on an arc of `radius`, for 10px mono capitals tracked by `tracking` em. */
export const textDegrees = (text: string, radius: number, padding = 0, tracking = 0.06) =>
  ((text.length * (MONO_ADVANCE + 10 * tracking) + padding) / radius) * (180 / Math.PI);

/** True on the lower half of the dial, where arc text runs backwards to stay upright. */
export const lowerHalf = (degrees: number) => Math.cos((degrees * Math.PI) / 180) < 0;

const KEY_GLYPHS: Readonly<Record<string, string>> = { alt: "⌥", meta: "⌘", cmd: "⌘", ctrl: "⌃", control: "⌃", shift: "⇧" };
/** A shortcut as a key cap reads: "q" is Q, "Alt+a" is ⌥A. */
export const keyGlyph = (shortcut: string) =>
  shortcut
    .split("+")
    .map((part) => KEY_GLYPHS[part.toLowerCase()] ?? part.toUpperCase())
    .join("");
