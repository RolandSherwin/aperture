import { ChevronsDown, ChevronsUp, CornerUpRight, GitFork, type LucideIcon } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { COPY } from './copy.ts';
import { playDetentTick } from './detentTick.ts';
import {
  aimAt,
  HITSTOP_MS,
  RADIAL_GEOMETRY,
  RADIAL_SECTORS,
  releasedAction,
  resolveRadialAction,
  RESTING_AIM,
  sameAction,
  SECTOR_DEPTHS,
  SECTOR_HEADING,
  type RadialAction,
  type RadialSector,
} from './radialSectors.ts';
import './radialDial.css';

interface RadialDialProps {
  x: number;
  y: number;
  held: boolean;
  onCommit: (action: RadialAction) => void;
  onClose: () => void;
}

const ICONS: Record<RadialSector, LucideIcon> = {
  expand: ChevronsUp,
  redirect: CornerUpRight,
  condense: ChevronsDown,
  fork: GitFork,
};

const { inner, ring, outer } = RADIAL_GEOMETRY;
const RIM = 12;
const RING_GAP = 3;
const SECTOR_SPAN = 90;
const SECTOR_GAP = 3;
const TICK_EVERY = 5;
const MAJOR_EVERY = 45;
const TICK = { minor: 4, major: 9 } as const;
const ICON_PX = 14;
const ACTIONS: RadialAction[] = RADIAL_SECTORS.flatMap((sector) =>
  ([1, 2] as const).filter((depth) => depth <= SECTOR_DEPTHS[sector]).map((depth) => ({ sector, depth })),
);

function polar(degrees: number, radius: number): [number, number] {
  const radians = (degrees * Math.PI) / 180;
  return [radius * Math.cos(radians), radius * Math.sin(radians)];
}

function band({ sector, depth }: RadialAction): [number, number] {
  if (SECTOR_DEPTHS[sector] === 1) return [inner, outer - RIM];
  return depth === 1 ? [inner, ring] : [ring + RING_GAP, outer - RIM];
}

function edges(sector: RadialSector): [number, number] {
  const heading = SECTOR_HEADING[sector];
  return [heading - SECTOR_SPAN / 2 + SECTOR_GAP / 2, heading + SECTOR_SPAN / 2 - SECTOR_GAP / 2];
}

function wedge(action: RadialAction): string {
  const [from, to] = band(action);
  const [a0, a1] = edges(action.sector);
  const [x0, y0] = polar(a0, to);
  const [x1, y1] = polar(a1, to);
  const [x2, y2] = polar(a1, from);
  const [x3, y3] = polar(a0, from);
  return `M ${x0} ${y0} A ${to} ${to} 0 0 1 ${x1} ${y1} L ${x2} ${y2} A ${from} ${from} 0 0 0 ${x3} ${y3} Z`;
}

function arc(action: RadialAction): string {
  const radius = band(action)[1];
  const [a0, a1] = edges(action.sector);
  const [x0, y0] = polar(a0, radius);
  const [x1, y1] = polar(a1, radius);
  return `M ${x0} ${y0} A ${radius} ${radius} 0 0 1 ${x1} ${y1}`;
}

function labelAt(action: RadialAction): CSSProperties {
  const [from, to] = band(action);
  const [lx, ly] = polar(SECTOR_HEADING[action.sector], (from + to) / 2);
  return { '--lx': `${lx}px`, '--ly': `${ly}px` } as CSSProperties;
}

function actionLabel({ sector, depth }: RadialAction): string {
  return COPY.radialActions[sector][depth - 1];
}

const TICKS = Array.from({ length: 360 / TICK_EVERY }, (_, index) => {
  const degrees = index * TICK_EVERY;
  const length = degrees % MAJOR_EVERY === 0 ? TICK.major : TICK.minor;
  const [x0, y0] = polar(degrees, outer - 2);
  const [x1, y1] = polar(degrees, outer - 2 - length);
  return { degrees, x0, y0, x1, y1, major: length === TICK.major };
});

function clampedReach(dx: number, dy: number): [number, number] {
  const reach = Math.hypot(dx, dy);
  const limit = outer - RIM;
  return reach <= limit ? [dx, dy] : [(dx / reach) * limit, (dy / reach) * limit];
}

export function RadialDial({ x, y, held: heldAtOpen, onCommit, onClose }: RadialDialProps) {
  const [held, setHeld] = useState(heldAtOpen);
  const [reach, setReach] = useState<[number, number]>([0, 0]);
  const [struck, setStruck] = useState<RadialAction | null>(null);
  const heldRef = useRef(held);
  const aim = useRef(RESTING_AIM);
  const striking = useRef(false);
  const dial = useRef<HTMLDivElement>(null);
  heldRef.current = held;
  const action = struck ?? resolveRadialAction(reach[0], reach[1]);
  const [nx, ny] = clampedReach(reach[0], reach[1]);

  useEffect(() => {
    if (!heldAtOpen) dial.current?.querySelector<SVGElement>('[role="button"]')?.focus({ preventScroll: true });
  }, [heldAtOpen]);

  useEffect(() => {
    if (!struck) return;
    const timer = window.setTimeout(() => onCommit(struck), HITSTOP_MS);
    return () => window.clearTimeout(timer);
  }, [struck, onCommit]);

  const strike = useCallback((chosen: RadialAction) => {
    if (striking.current) return;
    striking.current = true;
    setStruck(chosen);
  }, []);

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (striking.current) return;
      const dx = event.clientX - x;
      const dy = event.clientY - y;
      const next = resolveRadialAction(dx, dy);
      if (next && !sameAction(next, aim.current.action)) playDetentTick();
      aim.current = aimAt(aim.current, next, event.timeStamp);
      setReach([dx, dy]);
    };
    const release = (event: KeyboardEvent) => {
      if (event.key !== 'Control' || !heldRef.current || striking.current) return;
      const chosen = releasedAction(aim.current, event.timeStamp);
      if (chosen) strike(chosen);
      else setHeld(false);
    };
    const press = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (event.key === 'Control') setHeld(true);
      else if (heldRef.current) onClose();
    };
    const dismiss = (event: PointerEvent) => {
      if (event.target instanceof Node && dial.current?.contains(event.target)) return;
      onClose();
    };
    const quiet = (event: MouseEvent) => event.preventDefault();
    window.addEventListener('pointermove', move);
    window.addEventListener('keyup', release);
    window.addEventListener('keydown', press);
    window.addEventListener('pointerdown', dismiss);
    window.addEventListener('contextmenu', quiet);
    window.addEventListener('blur', onClose);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('keyup', release);
      window.removeEventListener('keydown', press);
      window.removeEventListener('pointerdown', dismiss);
      window.removeEventListener('contextmenu', quiet);
      window.removeEventListener('blur', onClose);
    };
  }, [x, y, strike, onClose]);

  const choose = (chosen: RadialAction) => (event: ReactKeyboardEvent<SVGPathElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    strike(chosen);
  };

  const size = outer * 2;
  return (
    <div
      ref={dial}
      className={struck ? 'radial is-hitstop' : 'radial'}
      role="group"
      aria-label={COPY.radialLabel}
      data-control=""
      style={{ left: x, top: y, '--radial-size': `${size}px` } as CSSProperties}
    >
      <div className="radial-disc" />
      <svg className="radial-svg" width={size} height={size} viewBox={`${-outer} ${-outer} ${size} ${size}`}>
        {TICKS.map((tick) => (
          <line
            key={tick.degrees}
            className={tick.major ? 'radial-tick is-major' : 'radial-tick'}
            x1={tick.x0}
            y1={tick.y0}
            x2={tick.x1}
            y2={tick.y1}
          />
        ))}
        {ACTIONS.map((option) => (
          <path
            key={`${option.sector}:${option.depth}`}
            className={sameAction(option, action) ? 'radial-wedge is-active' : 'radial-wedge'}
            d={wedge(option)}
            role="button"
            tabIndex={0}
            aria-label={actionLabel(option)}
            onClick={() => strike(option)}
            onKeyDown={choose(option)}
          />
        ))}
        {action && <path key={`${action.sector}:${action.depth}`} className="radial-arc" d={arc(action)} />}
        <circle className="radial-deadzone" r={RADIAL_GEOMETRY.deadzone} />
        <line className={action ? 'radial-needle is-live' : 'radial-needle'} x1={0} y1={0} x2={nx} y2={ny} />
        <circle className={action ? 'radial-tip is-live' : 'radial-tip'} cx={nx} cy={ny} r={2.5} />
      </svg>
      {ACTIONS.map((option) => {
        const Icon = ICONS[option.sector];
        return (
          <span
            key={`${option.sector}:${option.depth}`}
            className={sameAction(option, action) ? 'radial-label is-active' : 'radial-label'}
            style={labelAt(option)}
            aria-hidden
          >
            {option.depth === 1 && <Icon size={ICON_PX} strokeWidth={1.5} />}
            {option.depth === 1 ? COPY.radialSectors[option.sector] : actionLabel(option)}
          </span>
        );
      })}
      <span className="radial-readout" aria-live="polite">
        {action ? actionLabel(action) : held ? COPY.radialHeld : COPY.radialPinned}
      </span>
    </div>
  );
}
