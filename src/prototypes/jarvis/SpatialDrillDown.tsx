import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from 'react';
import { PROTO_COPY } from './copy.ts';
import { FrameBody } from './FrameBody.tsx';
import { DIVE_MS, FRAMES, type FrameId } from './frames.ts';
import { REPLY, type KnobOption } from './reply.ts';
import { useForkBranches } from './useForkBranches.ts';
import './spatialDrillDown.css';

type Direction = 'in' | 'out';

interface Camera {
  path: readonly FrameId[];
  direction: Direction;
  originY: number;
}

const START: Camera = { path: ['overview'], direction: 'in', originY: 50 };
const PINCH_THRESHOLD = 4;
const STEP_OUT_KEYS = new Set(['Escape', 'Backspace']);

export function SpatialDrillDown() {
  const [camera, setCamera] = useState<Camera>(START);
  const [option, setOption] = useState<KnobOption>('rolling');
  const aimed = useRef<FrameId | null>(null);
  const settledAt = useRef(0);
  const { stateOf, launch, revert } = useForkBranches();
  const frame = camera.path[camera.path.length - 1];

  const dive = useCallback((child: FrameId, originY: number) => {
    settledAt.current = performance.now() + DIVE_MS;
    aimed.current = null;
    setCamera((now) => ({ path: [...now.path, child], direction: 'in', originY }));
  }, []);

  const stepOutTo = useCallback((depth: number) => {
    settledAt.current = performance.now() + DIVE_MS;
    setCamera((now) => (depth >= now.path.length - 1 ? now : { path: now.path.slice(0, depth + 1), direction: 'out', originY: 50 }));
  }, []);

  const stepOut = useCallback(() => setCamera((now) => {
    if (now.path.length === 1) return now;
    settledAt.current = performance.now() + DIVE_MS;
    return { path: now.path.slice(0, -1), direction: 'out', originY: 50 };
  }), []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!STEP_OUT_KEYS.has(event.key) || event.target instanceof HTMLInputElement) return;
      event.preventDefault();
      stepOut();
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      if (performance.now() < settledAt.current || Math.abs(event.deltaY) < PINCH_THRESHOLD) return;
      if (event.deltaY > 0) stepOut();
      else if (aimed.current) dive(aimed.current, (event.clientY / window.innerHeight) * 100);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('wheel', onWheel, { passive: false });
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('wheel', onWheel);
    };
  }, [dive, stepOut]);

  const onDive = (child: FrameId, event: MouseEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    dive(child, ((box.top + box.height / 2) / window.innerHeight) * 100);
  };

  const launchCauseFork = useCallback(() => launch('cause'), [launch]);
  const revertCauseFork = useCallback(() => revert('cause'), [revert]);

  return (
    <main className="drill">
      <nav className="crumbs" aria-label={PROTO_COPY.overview}>
        {camera.path.map((id, depth) => (
          <span key={id} className="crumb-step">
            {depth > 0 && <span className="crumb-sep">›</span>}
            <button type="button" className="crumb" aria-current={id === frame ? 'page' : undefined} onClick={() => stepOutTo(depth)}>
              {FRAMES[id].crumb}
            </button>
          </span>
        ))}
      </nav>
      <p className="drill-prompt">{REPLY.prompt}</p>
      <section
        key={camera.path.join('/')}
        className="frame"
        data-direction={camera.direction}
        style={{ '--origin-y': `${camera.originY}%` } as CSSProperties}
      >
        <FrameBody
          frame={frame}
          option={option}
          onOption={setOption}
          fork={stateOf('cause')}
          onFork={launchCauseFork}
          onRevertFork={revertCauseFork}
          onDive={onDive}
          onAim={(child) => {
            aimed.current = child;
          }}
        />
      </section>
      <p className="drill-hint">
        {camera.path.length > 1 ? (
          <button type="button" className="chip" onClick={stepOut}>
            {PROTO_COPY.stepOut}
          </button>
        ) : null}
        <span>{PROTO_COPY.diveHint}</span>
      </p>
    </main>
  );
}
