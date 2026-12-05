import type { Op } from '../core/opQueue.ts';
import { COPY, type StageMode } from './copy.ts';
import { OpPill } from './OpPill.tsx';
import type { Notice } from './usePlanSession.ts';

export type Theme = 'dark' | 'light';

interface QuietFooterProps {
  canUndo: boolean;
  theme: Theme;
  notice: Notice | null;
  ops: Op[];
  mode: StageMode;
  onUndo: () => void;
  onReset: () => void;
  onTheme: () => void;
  onMode: (mode: StageMode) => void;
}

const STAGE_MODES: readonly StageMode[] = ['live', 'demo'];

export function QuietFooter({ canUndo, theme, notice, ops, mode, onUndo, onReset, onTheme, onMode }: QuietFooterProps) {
  return (
    <footer className="footer" aria-label={COPY.documentControls}>
      <span className="footer-status" role="status" aria-live="polite">
        {ops.length > 0 ? (
          <OpPill ops={ops} />
        ) : (
          notice && (
            <span className="notice" data-tone={notice.tone}>
              <span className="notice-text">{notice.text}</span>
              {notice.recoverable && mode === 'live' && (
                <button type="button" className="notice-recover" onClick={() => onMode('demo')}>
                  {COPY.switchToDemo}
                </button>
              )}
            </span>
          )
        )}
      </span>
      <button type="button" className="quiet-button" onClick={onUndo} disabled={!canUndo}>
        {COPY.undo}
      </button>
      <button type="button" className="quiet-button" onClick={onReset}>
        {COPY.reset}
      </button>
      <span className="mode-toggle" role="group" aria-label={COPY.modesLabel}>
        {STAGE_MODES.map((option) => (
          <button key={option} type="button" className="quiet-button" aria-pressed={mode === option} onClick={() => onMode(option)}>
            {COPY.stageModes[option]}
          </button>
        ))}
      </span>
      <button type="button" className="quiet-button" onClick={onTheme}>
        {theme === 'dark' ? COPY.lightTheme : COPY.darkTheme}
      </button>
    </footer>
  );
}
