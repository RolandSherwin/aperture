import { GitFork } from 'lucide-react';
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { ArchitectureDiagram } from './ArchitectureDiagram.tsx';
import { CommandStrip } from './CommandStrip.tsx';
import { PROTO_COPY } from './copy.ts';
import { DecisionKnob } from './DecisionKnob.tsx';
import { FRAMES, depthBelow, type FrameId } from './frames.ts';
import type { ForkState } from './forks.ts';
import { MorphText } from './MorphText.tsx';
import { ProofReceipt } from './ProofReceipt.tsx';
import { keyedText, REPLY, type KnobOption } from './reply.ts';
import { ReplyGroupBody } from './ReplyGroupBody.tsx';
import { FoldedFinding, SideBranchCard } from './SideBranchCard.tsx';

interface FrameBodyProps {
  frame: FrameId;
  option: KnobOption;
  onOption: (option: KnobOption) => void;
  fork: ForkState;
  onFork: () => void;
  onRevertFork: () => void;
  onDive: (child: FrameId, event: MouseEvent<HTMLElement>) => void;
  onAim: (child: FrameId | null) => void;
}

function BranchFrame({ fork, onFork, onRevertFork }: Pick<FrameBodyProps, 'fork' | 'onFork' | 'onRevertFork'>) {
  const arrivedAt = useRef(fork);
  useEffect(() => {
    if (arrivedAt.current === 'idle') onFork();
  }, [onFork]);
  if (fork === 'idle') {
    return (
      <button type="button" className="chip" onClick={onFork}>
        <GitFork size={13} />
        {PROTO_COPY.fork}
      </button>
    );
  }
  return (
    <>
      <SideBranchCard target="cause" state={fork} onRevert={onRevertFork} />
      <p className="frame-finding">
        <FoldedFinding target="cause" state={fork} />
      </p>
    </>
  );
}

export function FrameBody(props: FrameBodyProps) {
  const { frame, option, onOption, fork, onDive, onAim } = props;
  const lines = FRAMES[frame].children.map((child) => (
    <button
      key={child}
      type="button"
      className="dive-line"
      onClick={(event) => onDive(child, event)}
      onPointerEnter={() => onAim(child)}
      onPointerLeave={() => onAim(null)}
    >
      <MorphText text={keyedText(FRAMES[child].teaser, option)} />
      <span className="dive-depth" aria-hidden>
        {Array.from({ length: depthBelow(child) + 1 }, (_, index) => (
          <i key={index} />
        ))}
      </span>
    </button>
  ));

  const bodies: Record<FrameId, () => ReactNode> = {
    overview: () => null,
    architecture: () => (
      <>
        <ArchitectureDiagram option={option} />
        <ReplyGroupBody group="shape" option={option} open fork="idle" />
      </>
    ),
    proof: () => <ProofReceipt option={option} />,
    rollout: () => (
      <>
        <DecisionKnob option={option} onChange={onOption} />
        <ReplyGroupBody group="rollout" option={option} open fork="idle" />
      </>
    ),
    command: () => <CommandStrip option={option} />,
    cause: () => <ReplyGroupBody group="cause" option={option} open fork={fork} />,
    branch: () => <BranchFrame fork={fork} onFork={props.onFork} onRevertFork={props.onRevertFork} />,
  };

  return (
    <>
      {frame === 'overview' && <p className="frame-verdict">{REPLY.verdict}</p>}
      {bodies[frame]()}
      {lines.length > 0 && <div className="dive-lines">{lines}</div>}
    </>
  );
}
