export const KNOB_OPTIONS = ['rolling', 'blueGreen'] as const;

export type KnobOption = (typeof KNOB_OPTIONS)[number];

export type Keyed = string | Readonly<Record<KnobOption, string>>;

export const GROUP_IDS = ['cause', 'shape', 'rollout'] as const;

export type GroupId = (typeof GROUP_IDS)[number];

export interface ReplyGroup {
  title: string;
  summary: Keyed;
  lines: readonly Keyed[];
}

export interface RunbookCommand {
  run: string;
  undo: string;
  effect: string;
  undoEffect: string;
}

export interface ProofRow {
  label: string;
  value: string;
}

export interface ProofReceipt {
  title: string;
  seed: string;
  rows: readonly ProofRow[];
  result: string;
}

export function keyedText(text: Keyed, option: KnobOption): string {
  return typeof text === 'string' ? text : text[option];
}

export function isKeyed(text: Keyed): boolean {
  return typeof text !== 'string';
}

export const REPLY = {
  prompt: 'Our Node API runs on one EC2 box and drops requests on every deploy. What should zero-downtime deploys look like?',
  followUp: 'Ship it. What do I run, and how do I back out?',
  verdict:
    'Put two instances behind an Application Load Balancer across two zones and gate every deploy on a readiness check with a 30 second drain. You do not need Kubernetes for this.',
  host: 'ops-bastion · eu-west-1',
  groups: {
    cause: {
      title: 'Why deploys drop requests',
      summary: 'One process restart kills every in-flight request, with nothing to absorb it.',
      lines: [
        'pm2 restart signals the only process, so every in-flight request on it ends in a 502.',
        'Nothing checks that the new build is ready before traffic arrives, so cold-start errors reach users.',
        'One box in one zone means a deploy and an outage look the same to the load path.',
      ],
    },
    shape: {
      title: 'Target shape',
      summary: 'An ALB over an Auto Scaling group of two, readiness-gated, with a 30s drain.',
      lines: [
        'An Application Load Balancer across eu-west-1a and eu-west-1b, with the Auto Scaling group at min 2 and max 4.',
        'A /healthz readiness route that returns 200 only once the database pool and caches are warm.',
        'A 30 second deregistration delay, and the app closes its listener on SIGTERM and finishes open requests.',
      ],
    },
    rollout: {
      title: 'Rollout',
      summary: {
        rolling: 'Instance refresh swaps one box at a time and keeps half the fleet healthy.',
        blueGreen: 'A green fleet takes all traffic in one listener flip and flips back in seconds.',
      },
      lines: [
        {
          rolling: 'Instance refresh replaces boxes in place with MinHealthyPercentage 50 and a 60 second warm-up.',
          blueGreen: 'A second target group, green, boots the new build beside blue and passes readiness first.',
        },
        {
          rolling: 'A full rollout takes about 6 minutes and costs nothing extra.',
          blueGreen: 'Cutover is one listener weight change, and rollback is the same change reversed in about 4 seconds.',
        },
        {
          rolling: 'Rollback is a second refresh onto the previous launch template, about 6 minutes.',
          blueGreen: 'Two fleets run for the 15 minute green bake, about $0.40 per deploy.',
        },
      ],
    },
  } satisfies Record<GroupId, ReplyGroup>,
  knob: {
    label: 'Rollout strategy',
    options: {
      rolling: { name: 'Rolling', detail: 'ASG instance refresh' },
      blueGreen: { name: 'Blue-green', detail: 'Weighted target groups' },
    } satisfies Record<KnobOption, { name: string; detail: string }>,
  },
  commands: {
    rolling: {
      run: 'aws autoscaling start-instance-refresh --auto-scaling-group-name api-prod --preferences MinHealthyPercentage=50,InstanceWarmup=60',
      undo: 'aws autoscaling cancel-instance-refresh --auto-scaling-group-name api-prod',
      effect: 'Instance refresh started on api-prod, 2 instances queued',
      undoEffect: 'Instance refresh cancelled, api-prod left on the healthy launch template',
    },
    blueGreen: {
      run: 'aws elbv2 modify-listener --listener-arn "$API_LISTENER" --default-actions file://cutover-green.json',
      undo: 'aws elbv2 modify-listener --listener-arn "$API_LISTENER" --default-actions file://cutover-blue.json',
      effect: 'Listener weights now green 100, blue 0',
      undoEffect: 'Listener weights back to blue 100, green 0',
    },
  } satisfies Record<KnobOption, RunbookCommand>,
  proof: {
    rolling: {
      title: 'k6 soak through a full rollout',
      seed: 'deploy-soak.js · seed 4127',
      rows: [
        { label: 'Requests', value: '12,000' },
        { label: 'Errors', value: '0' },
        { label: 'p99 latency', value: '182 ms' },
        { label: 'Dropped connections', value: '0' },
        { label: 'Rollout time', value: '6m 12s' },
      ],
      result: 'Pass',
    },
    blueGreen: {
      title: 'k6 soak through cutover and rollback',
      seed: 'deploy-soak.js · seed 4127',
      rows: [
        { label: 'Requests', value: '12,000' },
        { label: 'Errors', value: '0' },
        { label: 'p99 latency', value: '171 ms' },
        { label: 'Dropped connections', value: '0' },
        { label: 'Rollback time', value: '4.1 s' },
      ],
      result: 'Pass',
    },
  } satisfies Record<KnobOption, ProofReceipt>,
} as const;
