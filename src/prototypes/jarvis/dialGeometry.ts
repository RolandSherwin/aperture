import { DIAL_ACTIONS, type DialAction } from './copy.ts';

export const DIAL_GEOMETRY = { deadzone: 22, radius: 68, firstHeading: -90 } as const;

const SPAN = 360 / DIAL_ACTIONS.length;

export function dialHeading(action: DialAction): number {
  return DIAL_GEOMETRY.firstHeading + DIAL_ACTIONS.indexOf(action) * SPAN;
}

export function dialOffset(action: DialAction): { dx: number; dy: number } {
  const radians = (dialHeading(action) * Math.PI) / 180;
  return { dx: Math.cos(radians) * DIAL_GEOMETRY.radius, dy: Math.sin(radians) * DIAL_GEOMETRY.radius };
}

export function dialActionAt(dx: number, dy: number): DialAction | null {
  if (Math.hypot(dx, dy) < DIAL_GEOMETRY.deadzone) return null;
  const degrees = (Math.atan2(dy, dx) * 180) / Math.PI - DIAL_GEOMETRY.firstHeading;
  const index = Math.round((((degrees % 360) + 360) % 360) / SPAN) % DIAL_ACTIONS.length;
  return DIAL_ACTIONS[index];
}
