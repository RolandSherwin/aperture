import { COPY, type StageMode } from './copy.ts';

export type Theme = 'dark' | 'light';

interface QuietFooterProps {
  canUndo: boolean;
  theme: Theme;
  notice: string | null;
  busy: boolean;
  mode: StageMode | null;
  pendingCount: number;
  cue: boolean;
  onUndo: () => void;
  onReset: () => void;
  onTheme: () => void;
  onMode: (mode: StageMode) => void;
  onResolveAll: (decision: 'accepted' | 'rejected') => void;
}

const BULK_REVIEW_FROM = 2;
const STAGE_MODES: readonly StageMode[] = ['live', 'demo'];

export function QuietFooter({
  canUndo,
  theme,
  notice,
  busy,
  mode,
  pendingCount,
  cue,
  onUndo,
  onReset,
  onTheme,
  onMode,
  onResolveAll,
}: QuietFooterProps) {
  return (
    <>
      <p className={cue ? 'cue' : 'cue is-gone'} aria-hidden={!cue}>
        {COPY.cue}
      </p>
      <footer className="footer" aria-label={COPY.documentControls}>
        {notice ? (
          <span className="notice" role="status">
            {notice}
          </span>
        ) : (
          busy && (
            <span className="thinking" role="status">
              {COPY.thinking}
            </span>
          )
        )}
        {pendingCount >= BULK_REVIEW_FROM && (
          <span className="bulk-review" data-ripple-review="" role="group" aria-label={COPY.rippleReview}>
            <button type="button" className="quiet-button" onClick={() => onResolveAll('accepted')}>
              {COPY.keepAll}
            </button>
            <button type="button" className="quiet-button" onClick={() => onResolveAll('rejected')}>
              {COPY.revertAll}
            </button>
          </span>
        )}
        <button type="button" className="quiet-button" onClick={onUndo} disabled={!canUndo}>
          {COPY.undo}
        </button>
        <button type="button" className="quiet-button" onClick={onReset}>
          {COPY.reset}
        </button>
        {mode && (
          <span className="mode-toggle" role="group" aria-label={COPY.modesLabel}>
            {STAGE_MODES.map((option) => (
              <button
                key={option}
                type="button"
                className="quiet-button"
                aria-pressed={mode === option}
                onClick={() => onMode(option)}
              >
                {COPY.stageModes[option]}
              </button>
            ))}
          </span>
        )}
        <button type="button" className="quiet-button" onClick={onTheme}>
          {theme === 'dark' ? COPY.lightTheme : COPY.darkTheme}
        </button>
      </footer>
    </>
  );
}
