import { ChevronDown, GitFork, Network, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ArchitectureDiagram } from './ArchitectureDiagram.tsx';
import { CommandStrip } from './CommandStrip.tsx';
import { PROTO_COPY } from './copy.ts';
import { DecisionKnob } from './DecisionKnob.tsx';
import { ProofReceipt } from './ProofReceipt.tsx';
import { GROUP_IDS, REPLY, type GroupId, type KnobOption } from './reply.ts';
import { ReplyGroupBody } from './ReplyGroupBody.tsx';
import { toggled } from './sets.ts';
import { SideBranchCard } from './SideBranchCard.tsx';
import { useForkBranches } from './useForkBranches.ts';
import './briefingDeck.css';

type Drawer = 'prove' | 'visualize';

const ICON = 13;

export function BriefingDeck() {
  const [option, setOption] = useState<KnobOption>('rolling');
  const [collapsed, setCollapsed] = useState<ReadonlySet<GroupId>>(new Set());
  const [drawers, setDrawers] = useState<ReadonlySet<Drawer>>(new Set());
  const forks = useForkBranches();

  return (
    <main className="deck">
      <p className="deck-prompt">
        <span className="who">{PROTO_COPY.you}</span>
        {REPLY.prompt}
      </p>
      <section className="deck-verdict">
        <span className="eyebrow">{PROTO_COPY.verdict}</span>
        <p>{REPLY.verdict}</p>
      </section>
      {GROUP_IDS.map((group) => {
        const open = !collapsed.has(group);
        const fork = forks.stateOf(group);
        return (
          <div key={group} className="deck-row">
            <section className="deck-group" data-open={open ? '' : undefined}>
              <header className="deck-group-head">
                <button
                  type="button"
                  className="deck-group-toggle"
                  aria-expanded={open}
                  title={open ? PROTO_COPY.collapse : PROTO_COPY.expand}
                  onClick={() => setCollapsed((set) => toggled(set, group))}
                >
                  <ChevronDown size={ICON} className="deck-chevron" />
                  {REPLY.groups[group].title}
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title={PROTO_COPY.fork}
                  aria-label={PROTO_COPY.fork}
                  disabled={fork !== 'idle'}
                  onClick={() => forks.launch(group)}
                >
                  <GitFork size={ICON} />
                </button>
              </header>
              <ReplyGroupBody group={group} option={option} open={open} fork={fork} />
            </section>
            <div className="deck-margin">
              <SideBranchCard target={group} state={fork} onRevert={() => forks.revert(group)} />
            </div>
          </div>
        );
      })}
      <DecisionKnob option={option} onChange={setOption} />
      <CommandStrip option={option} />
      <nav className="deck-drawer-bar">
        <button type="button" className="chip" aria-pressed={drawers.has('prove')} onClick={() => setDrawers((set) => toggled(set, 'prove'))}>
          <ShieldCheck size={ICON} />
          {PROTO_COPY.prove}
        </button>
        <button
          type="button"
          className="chip"
          aria-pressed={drawers.has('visualize')}
          onClick={() => setDrawers((set) => toggled(set, 'visualize'))}
        >
          <Network size={ICON} />
          {PROTO_COPY.visualize}
        </button>
      </nav>
      {drawers.size > 0 && (
        <div className="deck-drawer">
          {drawers.has('visualize') && <ArchitectureDiagram option={option} />}
          {drawers.has('prove') && <ProofReceipt option={option} />}
        </div>
      )}
    </main>
  );
}
