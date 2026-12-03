import type { ComponentType } from 'react';
import { FluidStrata } from './FluidStrata.tsx';
import { OpticalLens } from './OpticalLens.tsx';
import { SpaceshipConsole } from './SpaceshipConsole.tsx';

export interface Prototype {
  name: string;
  axis: string;
  Component: ComponentType;
}

export const PROTOTYPES: readonly Prototype[] = [
  { name: 'Optical Lens', axis: 'Rack focus and pointer spotlight', Component: OpticalLens },
  { name: 'Spaceship', axis: 'Detent dial and live causal threads', Component: SpaceshipConsole },
  { name: 'Fluid Strata', axis: 'Dark-glass depth and macro-to-micro zoom', Component: FluidStrata },
];

export function variantFrom(search: string): number {
  const asked = Number(new URLSearchParams(search).get('v'));
  return Number.isInteger(asked) && asked >= 1 && asked <= PROTOTYPES.length ? asked : 1;
}

export function cycleVariant(variant: number, step: number): number {
  return ((variant - 1 + step + PROTOTYPES.length) % PROTOTYPES.length) + 1;
}
