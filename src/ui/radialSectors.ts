export const RADIAL_SECTORS = ['expand', 'redirect', 'condense', 'fork'] as const;

export type RadialSector = (typeof RADIAL_SECTORS)[number];

export type RadialDepth = 1 | 2;

export interface RadialAction {
  sector: RadialSector;
  depth: RadialDepth;
}

export const RADIAL_GEOMETRY = {
  deadzone: 20,
  inner: 34,
  ring: 76,
  outer: 112,
} as const;

export const SECTOR_HEADING: Record<RadialSector, number> = {
  expand: -90,
  redirect: 0,
  condense: 90,
  fork: 180,
};

export const SECTOR_DEPTHS: Record<RadialSector, RadialDepth> = {
  expand: 2,
  redirect: 1,
  condense: 2,
  fork: 1,
};

function sectorAt(dx: number, dy: number): RadialSector {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'redirect' : 'fork';
  return dy < 0 ? 'expand' : 'condense';
}

export function resolveRadialAction(dx: number, dy: number): RadialAction | null {
  const reach = Math.hypot(dx, dy);
  if (reach < RADIAL_GEOMETRY.deadzone) return null;
  const sector = sectorAt(dx, dy);
  const depth: RadialDepth = reach >= RADIAL_GEOMETRY.ring && SECTOR_DEPTHS[sector] === 2 ? 2 : 1;
  return { sector, depth };
}

export function sameAction(a: RadialAction | null, b: RadialAction | null): boolean {
  return a?.sector === b?.sector && a?.depth === b?.depth;
}
