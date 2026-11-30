import { COPY } from './copy.ts';

export type Theme = 'dark' | 'light';

interface QuietFooterProps {
  canUndo: boolean;
  theme: Theme;
  notice: string | null;
  pendingCount: number;
  cue: boolean;
  onUndo: () => void;
  onReset: () => void;
  onTheme: () => void;
  onResolveAll: (decision: 'accepted' | 'rejected') => void;
}

const BULK_REVIEW_FROM = 2;

export function QuietFooter({
  canUndo,
  theme,
  notice,
  pendingCount,
  cue,
  onUndo,
  onReset,
  onTheme,
  onResolveAll,
}: QuietFooterProps) {
  return (
    <>
      <p className={cue ? 'cue' : 'cue is-gone'} aria-hidden={!cue}>
        {COPY.cue}
      </p>
      <footer className="footer" aria-label={COPY.documentControls}>
        {notice && (
          <span className="notice" role="status">
            {notice}
          </span>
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
        <button type="button" className="quiet-button" onClick={onTheme}>
          {theme === 'dark' ? COPY.lightTheme : COPY.darkTheme}
        </button>
      </footer>
    </>
  );
}
