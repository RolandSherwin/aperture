import type { ComponentType } from 'react';
import { BriefingDeck } from './BriefingDeck.tsx';
import { CommandStream } from './CommandStream.tsx';
import { SpatialDrillDown } from './SpatialDrillDown.tsx';

export interface Prototype {
  name: string;
  axis: string;
  Component: ComponentType;
}

export const PROTOTYPES: readonly Prototype[] = [
  { name: 'Briefing Deck', axis: 'Five-part structured owner reply', Component: BriefingDeck },
  { name: 'Spatial Drill-Down', axis: 'Zoom into frames of depth', Component: SpatialDrillDown },
  { name: 'Command Stream', axis: 'Multi-turn thread, radial actions and margin side branches', Component: CommandStream },
];

export function variantFrom(search: string): number {
  const asked = Number(new URLSearchParams(search).get('v'));
  return Number.isInteger(asked) && asked >= 1 && asked <= PROTOTYPES.length ? asked : 1;
}

export function cycleVariant(variant: number, step: number): number {
  return ((variant - 1 + step + PROTOTYPES.length) % PROTOTYPES.length) + 1;
}
