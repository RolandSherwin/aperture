import { ApertureStage } from '../ui/ApertureStage.tsx';
import { CausalThreads } from './CausalThreads.tsx';
import { DetentDial } from './DetentDial.tsx';
import './spaceshipConsole.css';

export function SpaceshipConsole() {
  return <ApertureStage variant="spaceship" dial={DetentDial} decor={(view) => <CausalThreads {...view} />} />;
}
