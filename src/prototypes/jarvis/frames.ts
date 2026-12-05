import type { Keyed } from './reply.ts';

export const FRAME_IDS = ['overview', 'architecture', 'proof', 'rollout', 'command', 'cause', 'branch'] as const;

export type FrameId = (typeof FRAME_IDS)[number];

export interface Frame {
  crumb: string;
  teaser: Keyed;
  children: readonly FrameId[];
}

export const FRAMES: Record<FrameId, Frame> = {
  overview: { crumb: 'Overview', teaser: '', children: ['architecture', 'rollout', 'cause'] },
  architecture: {
    crumb: 'Architecture',
    teaser: 'Two instances behind an ALB across two zones, gated on readiness.',
    children: ['proof'],
  },
  proof: { crumb: 'Live Proof', teaser: 'Live proof: 12,000 requests through a deploy, zero errors.', children: [] },
  rollout: {
    crumb: 'Rollout',
    teaser: {
      rolling: 'Roll out with an instance refresh, one box at a time.',
      blueGreen: 'Roll out with a blue-green flip of the listener.',
    },
    children: ['command'],
  },
  command: { crumb: 'Command', teaser: 'The one command to run, and its one-line undo.', children: [] },
  cause: { crumb: 'Cause', teaser: 'Today one restart drops every in-flight request.', children: ['branch'] },
  branch: { crumb: 'Side Branch', teaser: 'Fork a side branch: would pm2 reload alone fix it?', children: [] },
};

export function depthBelow(frame: FrameId): number {
  return FRAMES[frame].children.reduce((deepest, child) => Math.max(deepest, 1 + depthBelow(child)), 0);
}

export const DIVE_MS = 260;
