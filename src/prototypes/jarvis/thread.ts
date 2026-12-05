import type { ForkTarget } from './forks.ts';
import { REPLY, type Keyed } from './reply.ts';

export type BlockId = ForkTarget;

export type Turn =
  | { role: 'user'; voice: boolean; text: string }
  | { role: 'agent'; blocks: readonly BlockId[] };

export const THREAD: readonly Turn[] = [
  { role: 'user', voice: true, text: REPLY.prompt },
  { role: 'agent', blocks: ['verdict', 'cause', 'shape', 'rollout'] },
  { role: 'user', voice: false, text: REPLY.followUp },
  { role: 'agent', blocks: ['command'] },
];

export const BLOCK_TEXT: Record<'verdict' | 'command', { full: Keyed; compact: Keyed }> = {
  verdict: {
    full: REPLY.verdict,
    compact: 'Two instances behind an ALB, readiness-gated, no Kubernetes.',
  },
  command: {
    full: {
      rolling: 'Run this from the bastion. It refreshes one box at a time, and the undo beside it stops the refresh.',
      blueGreen: 'Run this from the bastion once green passes readiness. The undo beside it points traffic back at blue.',
    },
    compact: { rolling: 'One instance-refresh command, one-line undo.', blueGreen: 'One listener flip, one-line flip back.' },
  },
};

export const TURN_STAGGER_MS = 420;
