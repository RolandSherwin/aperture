import { FoldedFinding } from './SideBranchCard.tsx';
import type { ForkState } from './forks.ts';
import { MorphText } from './MorphText.tsx';
import { isKeyed, keyedText, REPLY, type GroupId, type KnobOption } from './reply.ts';
import './replyGroup.css';

interface ReplyGroupBodyProps {
  group: GroupId;
  option: KnobOption;
  open: boolean;
  fork: ForkState;
}

export function ReplyGroupBody({ group, option, open, fork }: ReplyGroupBodyProps) {
  const { summary, lines } = REPLY.groups[group];
  if (!open) {
    return (
      <p className="group-summary">
        <MorphText text={keyedText(summary, option)} />
        <FoldedFinding target={group} state={fork} />
      </p>
    );
  }
  return (
    <ul className="group-lines">
      {lines.map((line, index) => (
        <li key={index} data-dependent={isKeyed(line) ? '' : undefined}>
          <MorphText text={keyedText(line, option)} />
          {index === lines.length - 1 && <FoldedFinding target={group} state={fork} />}
        </li>
      ))}
    </ul>
  );
}
