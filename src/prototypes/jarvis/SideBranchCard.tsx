import { Check, GitFork } from 'lucide-react';
import { PROTO_COPY } from './copy.ts';
import { FORK_STAGES, FORKS, STAGES_DONE, type ForkState, type ForkTarget } from './forks.ts';
import './sideBranch.css';

interface SideBranchCardProps {
  target: ForkTarget;
  state: ForkState;
  onRevert: () => void;
}

const NUMBER = new Intl.NumberFormat('en-US');

function stageDone(state: ForkState, stage: number): boolean {
  return stage < STAGES_DONE[state];
}

export function SideBranchCard({ target, state, onRevert }: SideBranchCardProps) {
  if (state === 'idle') return null;
  const research = FORKS[target];
  const folded = state === 'folded';
  const checking = folded || state !== 'forking';
  return (
    <aside className="branch" data-state={state} aria-live="polite">
      <header className="branch-head">
        <span className="branch-dot" />
        <GitFork size={12} />
        <span>{PROTO_COPY.sideBranch}</span>
        <span className="branch-status">{PROTO_COPY.forkStates[state]}</span>
      </header>
      <p className="branch-question">{research.question}</p>
      <ol className="branch-stages">
        {FORK_STAGES.map((stage, index) => (
          <li key={stage} data-done={stageDone(state, index) ? '' : undefined} data-active={stage === state ? '' : undefined}>
            {stageDone(state, index) ? <Check size={11} /> : <span className="branch-tick" />}
            {PROTO_COPY.forkStates[stage]}
          </li>
        ))}
      </ol>
      {checking && (
        <ul className="branch-sources">
          {research.sources.map((source) => (
            <li key={source.label}>
              <span className="branch-kind">{source.kind}</span>
              {source.label}
            </li>
          ))}
        </ul>
      )}
      {folded && (
        <footer className="branch-foot">
          <span className="branch-kept">
            {NUMBER.format(research.tokensKept)} {PROTO_COPY.tokensKept}
          </span>
          <button type="button" className="chip" onClick={onRevert}>
            {PROTO_COPY.revertFold}
          </button>
        </footer>
      )}
    </aside>
  );
}

export function FoldedFinding({ target, state }: { target: ForkTarget; state: ForkState }) {
  if (state !== 'folded') return null;
  return (
    <span className="fold" title={PROTO_COPY.folded}>
      {' '}
      {FORKS[target].finding}
    </span>
  );
}
