import { useEffect } from 'react';
import type { SideBranchFold, SpanNode } from '../core/types.ts';
import { COPY } from './copy.ts';
import './sideBranch.css';

interface ForkDrawerProps {
  fold: SideBranchFold;
  span: SpanNode;
  onRevert: (foldId: string) => void;
  onClose: () => void;
}

const TOKENS = new Intl.NumberFormat('en');

export function ForkDrawer({ fold, span, onRevert, onClose }: ForkDrawerProps) {
  const { report } = fold;

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [onClose]);

  return (
    <aside className="fork-drawer" data-control="" aria-label={COPY.sideBranch}>
      <header className="fork-drawer-head">
        <span className="fork-drawer-kicker">
          <span className="orbit-dot" />
          {COPY.sideBranch} · {span.tag}
        </span>
        <button type="button" className="quiet-button" onClick={onClose}>
          {COPY.closeDrawer}
        </button>
      </header>
      <section className="fork-drawer-section">
        <h2 className="fork-drawer-label">{COPY.sideBranchAsked}</h2>
        <p className="fork-drawer-question">{report.question}</p>
      </section>
      <section className="fork-drawer-section">
        <h2 className="fork-drawer-label">{COPY.sideBranchThread}</h2>
        <ol className="fork-drawer-thread">
          {report.transcript.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ol>
      </section>
      <section className="fork-drawer-section">
        <h2 className="fork-drawer-label">{COPY.sideBranchSources}</h2>
        <ul className="fork-drawer-sources">
          {report.sources.map((source) => (
            <li key={source.label}>
              <span className="fork-drawer-kind">{COPY.sourceKinds[source.kind]}</span>
              {source.label}
            </li>
          ))}
        </ul>
      </section>
      <section className="fork-drawer-section">
        <h2 className="fork-drawer-label">{COPY.sideBranchFolded}</h2>
        <p className="fork-drawer-finding">{report.finding}</p>
      </section>
      <footer className="fork-drawer-foot">
        <span className="fork-drawer-tokens">
          <strong>{TOKENS.format(report.tokensKept)}</strong> {COPY.sideBranchKept}
        </span>
        <button type="button" className="quiet-button" onClick={() => onRevert(fold.id)}>
          {COPY.revertFold}
        </button>
      </footer>
    </aside>
  );
}
