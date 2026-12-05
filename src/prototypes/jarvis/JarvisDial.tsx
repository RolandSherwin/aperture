import { GitFork, Minimize2, Network, Repeat2, ShieldCheck, type LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';
import { DIAL_ACTIONS, PROTO_COPY, type DialAction } from './copy.ts';
import { dialOffset } from './dialGeometry.ts';
import type { DialAt } from './useJarvisDial.ts';
import './jarvisDial.css';

interface JarvisDialProps {
  dial: DialAt;
  aim: DialAction | null;
  onCommit: (action: DialAction) => void;
  onClose: () => void;
}

const ICONS: Record<DialAction, LucideIcon> = {
  prove: ShieldCheck,
  visualize: Network,
  compress: Minimize2,
  flip: Repeat2,
  fork: GitFork,
};

export function JarvisDial({ dial, aim, onCommit, onClose }: JarvisDialProps) {
  return (
    <>
      <button type="button" className="dial-scrim" aria-label={PROTO_COPY.hide} onClick={onClose} />
      <div
        className="jdial"
        role="menu"
        aria-label={PROTO_COPY.dialLabel}
        data-held={dial.held ? '' : undefined}
        style={{ left: dial.x, top: dial.y } as CSSProperties}
      >
        <span className="jdial-core">{dial.held ? PROTO_COPY.dialHeld : PROTO_COPY.dialPinned}</span>
        {DIAL_ACTIONS.map((action) => {
          const Icon = ICONS[action];
          const { dx, dy } = dialOffset(action);
          return (
            <button
              key={action}
              type="button"
              role="menuitem"
              className="jdial-action"
              data-aimed={aim === action ? '' : undefined}
              style={{ '--dx': `${dx}px`, '--dy': `${dy}px` } as CSSProperties}
              onClick={() => onCommit(action)}
            >
              <Icon size={14} />
              <span>{PROTO_COPY.dialActions[action]}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}
