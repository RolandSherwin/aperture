export const RING_OUTER_RADIUS = 118;
export const RING_INNER_RADIUS = 46;
export const RING_SIZE = RING_OUTER_RADIUS * 2;
export const RING_HUB_RADIUS = 37;
export const RING_MIN_PETALS = 4;
export const RING_MAX_PETALS = 8;
export const RING_PENCIL_LABEL_CLEARANCE = 32;
const CHIP_RADIUS = RING_OUTER_RADIUS + 26;
const PENCIL_RADIUS = RING_OUTER_RADIUS + 14;
const PENCIL_HALF_SIZE = 12;
export const RING_PENCIL_CLEARANCE = PENCIL_RADIUS + PENCIL_HALF_SIZE - RING_OUTER_RADIUS;
const CHIP_STEP = 24;
const CHIP_HALF_HEIGHT = 16;
// Chips within this many degrees of six o'clock would hang below the ring onto its footer.
const FAN_FLOOR_DEGREES =
  180 -
  (Math.acos((RING_OUTER_RADIUS - RING_SIZE + CHIP_HALF_HEIGHT) / CHIP_RADIUS) * 180) / Math.PI;
const PENCIL_FAN_GAP = 24;
const PLACEMENT_GAP = 14;
const PLACEMENT_MARGIN = 8;

export type Point = { readonly x: number; readonly y: number };

export interface RingPetalShape {
  readonly outer: number;
  readonly inner: number;
  readonly gap: number;
  readonly outerCorner: number;
  readonly innerCorner: number;
  readonly labelRadius: number;
}

export const DEFAULT_PETAL_SHAPE: RingPetalShape = {
  outer: RING_OUTER_RADIUS,
  inner: RING_INNER_RADIUS,
  gap: 6,
  outerCorner: 14,
  innerCorner: 7,
  labelRadius: (RING_OUTER_RADIUS + RING_INNER_RADIUS) / 2 + 2,
};

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const center = RING_OUTER_RADIUS;
const polar = (radius: number, angle: number): Point => ({
  x: center + radius * Math.sin(angle),
  y: center - radius * Math.cos(angle),
});
export const polarPoint = (radius: number, degrees: number) => polar(radius, radians(degrees));
const format = ({ x, y }: Point) => `${x.toFixed(2)} ${y.toFixed(2)}`;

/**
 * CSS `translate` that hangs a box off a point on the ring by the edge facing the centre, so a
 * label at three o'clock grows rightward and one at twelve grows upward.
 */
export const outwardTranslate = (degrees: number) => {
  const angle = radians(degrees);
  return `${(-50 + 50 * Math.sin(angle)).toFixed(1)}% ${(-50 - 50 * Math.cos(angle)).toFixed(1)}%`;
};

/**
 * Which way a label hung at this angle extends sideways, and whether its options rise: off the
 * top, and from any lower-half anchor so they never drop past the ring onto the footer below.
 */
export const outwardSide = (degrees: number) => {
  const angle = radians(degrees);
  const cos = Math.cos(angle);
  return {
    side: Math.sin(angle) < -0.2 ? ("left" as const) : ("right" as const),
    rise: cos > 0.7 || cos < 0.2,
  };
};

export interface RingBand {
  readonly start: number;
  readonly end: number;
  readonly inner: number;
  readonly outer: number;
}

export interface RingBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function ringBandBounds({ start, end, inner, outer }: RingBand): RingBox {
  const steps = Math.max(2, Math.ceil(end - start));
  const points = Array.from(
    { length: steps + 1 },
    (_, step) => start + ((end - start) * step) / steps,
  ).flatMap((angle) => [polarPoint(inner, angle), polarPoint(outer, angle)]);
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
}

// Angles are degrees clockwise from twelve o'clock, like every angle in this file. `corners`
// rounds the start and end of the band; `origin` shifts the path into a box's own coordinates.
export function ringBandPath(
  { start: startDegrees, end: endDegrees, inner, outer }: RingBand,
  corners: readonly [start: number, end: number],
  origin: Point = { x: 0, y: 0 },
): string {
  const format = ({ x, y }: Point) => `${(x - origin.x).toFixed(2)} ${(y - origin.y).toFixed(2)}`;
  const [startCorner, endCorner] = corners;
  const start = radians(startDegrees);
  const end = radians(endDegrees);
  const large = endDegrees - startDegrees > 180 ? 1 : 0;
  const along = (radius: number, from: number, by: number) => polar(radius, from + by / radius);
  return [
    `M ${format(polar(outer - startCorner, start))}`,
    `Q ${format(polar(outer, start))} ${format(along(outer, start, startCorner))}`,
    `A ${outer} ${outer} 0 ${large} 1 ${format(along(outer, end, -endCorner))}`,
    `Q ${format(polar(outer, end))} ${format(polar(outer - endCorner, end))}`,
    `L ${format(polar(inner + endCorner, end))}`,
    `Q ${format(polar(inner, end))} ${format(along(inner, end, -endCorner))}`,
    `A ${inner} ${inner} 0 ${large} 0 ${format(along(inner, start, startCorner))}`,
    `Q ${format(polar(inner, start))} ${format(polar(inner + startCorner, start))}`,
    "Z",
  ].join(" ");
}

function petalPath(slot: number, span: number, shape: RingPetalShape): string {
  const { outer: outerRadius, inner: innerRadius, outerCorner, innerCorner } = shape;
  const half = shape.gap / 2;
  const start = radians(slot - span / 2);
  const end = radians(slot + span / 2);
  const edge = (angle: number, side: 1 | -1) => (distance: number) => ({
    x: center + distance * Math.sin(angle) + side * half * Math.cos(angle),
    y: center - distance * Math.cos(angle) + side * half * Math.sin(angle),
  });
  const startEdge = edge(start, 1);
  const endEdge = edge(end, -1);
  const outer = Math.sqrt(outerRadius ** 2 - half ** 2);
  const inner = Math.sqrt(innerRadius ** 2 - half ** 2);
  const outerStart = start + Math.asin(half / outerRadius);
  const outerEnd = end - Math.asin(half / outerRadius);
  const innerStart = start + Math.asin(half / innerRadius);
  const innerEnd = end - Math.asin(half / innerRadius);
  const outerTurn = outerCorner / outerRadius;
  const innerTurn = innerCorner / innerRadius;
  return [
    `M ${format(startEdge(outer - outerCorner))}`,
    `Q ${format(startEdge(outer))} ${format(polar(outerRadius, outerStart + outerTurn))}`,
    `A ${outerRadius} ${outerRadius} 0 0 1 ${format(polar(outerRadius, outerEnd - outerTurn))}`,
    `Q ${format(endEdge(outer))} ${format(endEdge(outer - outerCorner))}`,
    `L ${format(endEdge(inner + innerCorner))}`,
    `Q ${format(endEdge(inner))} ${format(polar(innerRadius, innerEnd - innerTurn))}`,
    `A ${innerRadius} ${innerRadius} 0 0 0 ${format(polar(innerRadius, innerStart + innerTurn))}`,
    `Q ${format(startEdge(inner))} ${format(startEdge(inner + innerCorner))}`,
    "Z",
  ].join(" ");
}

export interface FanChipPoint extends Point {
  readonly side: "start" | "end";
}

export interface PetalGeometry {
  readonly angle: number;
  readonly span: number;
  readonly path: string;
  readonly label: Point;
  readonly pencil: Point;
  readonly fan: (chips: number) => {
    readonly chips: ReadonlyArray<FanChipPoint>;
    readonly pencil: Point;
    readonly bridge: {
      readonly left: number;
      readonly top: number;
      readonly width: number;
      readonly height: number;
    };
  };
}

const towardTop = (angle: number) => (angle > 0 && angle <= 180 ? -1 : 1);

// A fan reaching into the floor turns toward the top until its lowest chip clears it.
function fanShift(angle: number, reach: number) {
  const [first, last] = [angle - reach, angle + reach];
  if (first >= 180 + FAN_FLOOR_DEGREES || last <= 180 - FAN_FLOOR_DEGREES) return 0;
  return towardTop(angle) > 0 ? 180 + FAN_FLOOR_DEGREES - first : 180 - FAN_FLOOR_DEGREES - last;
}

function fanGeometry(angle: number, count: number) {
  const spread = ((count - 1) / 2) * CHIP_STEP;
  const center = angle + fanShift(angle, spread);
  const offsets = Array.from({ length: count }, (_, index) => index * CHIP_STEP - spread);
  const chips = offsets.map((offset): FanChipPoint => {
    const chipAngle = center + offset;
    const point = polar(CHIP_RADIUS, radians(chipAngle));
    return { ...point, side: Math.sin(radians(chipAngle)) >= 0 ? "start" : "end" };
  });
  const pencil = polar(
    PENCIL_RADIUS,
    radians(center + towardTop(angle) * (spread + PENCIL_FAN_GAP)),
  );
  const rim = polar(RING_INNER_RADIUS, radians(angle));
  const xs = [...chips.map((chip) => chip.x), rim.x];
  const ys = chips.map((chip) => chip.y);
  const left = Math.min(...xs) - 24;
  const right = Math.max(...xs) + 24;
  const top = Math.min(...ys) - 18;
  const bottom = Math.max(...ys) + 18;
  return {
    chips,
    pencil,
    bridge: { left, top, width: right - left, height: bottom - top },
  };
}

/** `offset` turns the whole ring by that fraction of one petal's span. */
export function computeRingGeometry(
  count: number,
  { offset = 0, shape = DEFAULT_PETAL_SHAPE }: { offset?: number; shape?: RingPetalShape } = {},
): ReadonlyArray<PetalGeometry> {
  const petals = Math.min(RING_MAX_PETALS, Math.max(RING_MIN_PETALS, count));
  const span = 360 / petals;
  return Array.from({ length: Math.min(count, RING_MAX_PETALS) }, (_, index) => {
    const angle = (index + offset) * span;
    return {
      angle,
      span,
      path: petalPath(angle, span, shape),
      label: polar(shape.labelRadius, radians(angle)),
      pencil: polar(PENCIL_RADIUS, radians(angle)),
      fan: (chips: number) => fanGeometry(angle, chips),
    };
  });
}

type Rect = {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
};

export function resolveApertureRingPosition({
  anchor,
  size,
  viewport,
}: {
  anchor: Rect;
  size: { readonly width: number; readonly height: number };
  viewport: { readonly width: number; readonly height: number };
}): Point {
  const clampX = (x: number) =>
    Math.max(PLACEMENT_MARGIN, Math.min(x, viewport.width - PLACEMENT_MARGIN - size.width));
  const clampY = (y: number) =>
    Math.max(PLACEMENT_MARGIN, Math.min(y, viewport.height - PLACEMENT_MARGIN - size.height));
  const middleY = clampY(
    (anchor.top + anchor.bottom) / 2 - RING_OUTER_RADIUS - RING_PENCIL_CLEARANCE,
  );
  const right = anchor.right + PLACEMENT_GAP;
  if (right + size.width <= viewport.width - PLACEMENT_MARGIN) return { x: right, y: middleY };
  const left = anchor.left - PLACEMENT_GAP - size.width;
  if (left >= PLACEMENT_MARGIN) return { x: left, y: middleY };
  const x = clampX((anchor.left + anchor.right) / 2 - RING_OUTER_RADIUS);
  const below = anchor.bottom + PLACEMENT_GAP;
  if (below + size.height <= viewport.height - PLACEMENT_MARGIN) return { x, y: below };
  const above = anchor.top - PLACEMENT_GAP - size.height;
  if (above >= PLACEMENT_MARGIN) return { x, y: above };
  return { x, y: clampY(below) };
}
