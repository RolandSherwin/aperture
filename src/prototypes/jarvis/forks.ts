import type { GroupId } from './reply.ts';

export type ForkTarget = 'verdict' | GroupId | 'command';

export const FORK_STAGES = ['forking', 'checking', 'folding'] as const;

export type ForkStage = (typeof FORK_STAGES)[number];

export type ForkState = 'idle' | ForkStage | 'folded';

export const FORK_STAGE_MS = 900;

export interface ForkSource {
  kind: 'Docs' | 'Benchmark' | 'Tool';
  label: string;
}

export interface ForkResearch {
  question: string;
  sources: readonly ForkSource[];
  tokensKept: number;
  finding: string;
}

export const STAGES_DONE: Record<ForkState, number> = { idle: 0, forking: 0, checking: 1, folding: 2, folded: 3 };

export function nextForkState(state: ForkState): ForkState {
  if (state === 'idle' || state === 'folded') return state;
  const at = FORK_STAGES.indexOf(state);
  return at === FORK_STAGES.length - 1 ? 'folded' : FORK_STAGES[at + 1];
}

export const FORKS: Record<ForkTarget, ForkResearch> = {
  verdict: {
    question: 'Is Kubernetes ever the cheaper path for a two-instance API?',
    sources: [
      { kind: 'Docs', label: 'EKS pricing, control plane per cluster hour' },
      { kind: 'Tool', label: 'AWS pricing calculator, eu-west-1' },
    ],
    tokensKept: 14200,
    finding: 'At two instances the EKS control plane alone adds about $73 a month, so it only pays off once you run several services.',
  },
  cause: {
    question: 'Does pm2 reload avoid the dropped requests on a single box?',
    sources: [
      { kind: 'Docs', label: 'pm2 graceful reload, cluster mode' },
      { kind: 'Benchmark', label: 'Local autocannon run during reload' },
    ],
    tokensKept: 11800,
    finding: 'pm2 reload in cluster mode drops none in a local run, but a box reboot or a bad build still takes the whole API down.',
  },
  shape: {
    question: 'Does the 30 second deregistration delay drain long-lived WebSocket connections?',
    sources: [
      { kind: 'Docs', label: 'ELB target groups, deregistration delay' },
      { kind: 'Docs', label: 'Node.js http.Server.close' },
      { kind: 'Benchmark', label: 'Local ws soak, 500 sockets' },
    ],
    tokensKept: 18400,
    finding: 'It does not: the ALB cuts open WebSockets when the 30 seconds run out, so the server should tell clients to reconnect on SIGTERM.',
  },
  rollout: {
    question: 'Can instance refresh roll back on its own when health checks fail?',
    sources: [
      { kind: 'Docs', label: 'EC2 Auto Scaling, instance refresh rollback' },
      { kind: 'Docs', label: 'CloudWatch alarm-based auto rollback' },
    ],
    tokensKept: 16100,
    finding: 'Yes: with AutoRollback on and a CloudWatch alarm attached, a failed refresh returns to the previous launch template by itself.',
  },
  command: {
    question: 'What IAM permissions does the bastion role need for this command?',
    sources: [
      { kind: 'Docs', label: 'IAM actions for EC2 Auto Scaling and ELBv2' },
      { kind: 'Tool', label: 'IAM policy simulator on ops-bastion' },
    ],
    tokensKept: 9600,
    finding: 'The bastion role needs StartInstanceRefresh, CancelInstanceRefresh and ModifyListener, scoped to api-prod and its listener.',
  },
};
