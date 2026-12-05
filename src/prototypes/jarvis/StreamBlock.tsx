import type { MouseEvent } from 'react';
import { ArchitectureDiagram } from './ArchitectureDiagram.tsx';
import { CommandStrip } from './CommandStrip.tsx';
import { PROTO_COPY, type DialAction } from './copy.ts';
import { DecisionKnob } from './DecisionKnob.tsx';
import type { ForkState } from './forks.ts';
import { MorphText } from './MorphText.tsx';
import { ProofReceipt } from './ProofReceipt.tsx';
import { keyedText, REPLY, type KnobOption } from './reply.ts';
import { ReplyGroupBody } from './ReplyGroupBody.tsx';
import { FoldedFinding, SideBranchCard } from './SideBranchCard.tsx';
import { BLOCK_TEXT, type BlockId } from './thread.ts';

export type BlockView = ReadonlySet<Exclude<DialAction, 'flip' | 'fork'>>;

interface StreamBlockProps {
  block: BlockId;
  option: KnobOption;
  onOption: (option: KnobOption) => void;
  view: BlockView;
  fork: ForkState;
  onTrigger: (event: MouseEvent<HTMLButtonElement>) => void;
  onRevertFork: () => void;
}

function Prose({ block, option, compressed, fork }: { block: BlockId; option: KnobOption; compressed: boolean; fork: ForkState }) {
  if (block === 'verdict' || block === 'command') {
    const text = BLOCK_TEXT[block];
    return (
      <p className="stream-prose">
        <MorphText text={keyedText(compressed ? text.compact : text.full, option)} />
        <FoldedFinding target={block} state={fork} />
      </p>
    );
  }
  return (
    <>
      <h3 className="stream-title">{REPLY.groups[block].title}</h3>
      <ReplyGroupBody group={block} option={option} open={!compressed} fork={fork} />
    </>
  );
}

export function StreamBlock({ block, option, onOption, view, fork, onTrigger, onRevertFork }: StreamBlockProps) {
  const compressed = view.has('compress');
  const visual = view.has('visualize');
  return (
    <div className="stream-row">
      <section className="stream-block" data-block={block} data-forking={fork !== 'idle' && fork !== 'folded' ? '' : undefined}>
        <button type="button" className="block-trigger" aria-label={PROTO_COPY.dialTrigger} title={PROTO_COPY.dialTrigger} onClick={onTrigger} />
        {visual ? <ArchitectureDiagram option={option} /> : <Prose block={block} option={option} compressed={compressed} fork={fork} />}
        {block === 'rollout' && !compressed && !visual && <DecisionKnob option={option} onChange={onOption} />}
        {block === 'command' && !visual && <CommandStrip option={option} />}
        {view.has('prove') && <ProofReceipt option={option} />}
      </section>
      <div className="stream-margin">
        <SideBranchCard target={block} state={fork} onRevert={onRevertFork} />
      </div>
    </div>
  );
}
