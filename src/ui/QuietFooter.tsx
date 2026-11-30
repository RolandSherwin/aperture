import { COPY } from './copy.ts';

export type Theme = 'dark' | 'light';

interface QuietFooterProps {
  canUndo: boolean;
  theme: Theme;
  notice: string | null;
  onUndo: () => void;
  onReset: () => void;
  onTheme: () => void;
}

export function QuietFooter({ canUndo, theme, notice, onUndo, onReset, onTheme }: QuietFooterProps) {
  return (
    <footer className="footer" aria-label={COPY.documentControls}>
      {notice && (
        <span className="notice" role="status">
          {notice}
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
  );
}
