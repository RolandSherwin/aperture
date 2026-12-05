import { requireParagraphs, type LivingPlan } from '../core/plan.ts';
import type { ZoomDirection, ZoomStep } from '../core/zoom.ts';
import type { PlanRecording, ZoomLadder } from '../data/collabPlan.ts';
import { TransportGap, type PlanTransport, type ReconcileAsk, type ReconcileReply } from './types.ts';

export const REPLAY_LATENCY_MS = 520;

const LEVELS = ['brief', 'full', 'deep'] as const satisfies readonly (keyof ZoomLadder)[];

const GAPS: Record<ZoomDirection, string> = {
  in: 'The demo has no deeper take on this paragraph; switch to Live to keep zooming in',
  out: 'The demo has no shorter take on this paragraph; switch to Live to distill it further',
};

const UNRECORDED = 'The demo has no recording of this paragraph as it reads now; press Reset or switch to Live';

function pause(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(signal.reason);
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });
}

export class ReplayTransport implements PlanTransport {
  readonly name = 'Demo';
  private readonly recording: PlanRecording;
  private readonly latencyMs: number;

  constructor(recording: PlanRecording, latencyMs = REPLAY_LATENCY_MS) {
    this.recording = recording;
    this.latencyMs = latencyMs;
  }

  async zoom(plan: LivingPlan, step: ZoomStep, direction: ZoomDirection, signal: AbortSignal): Promise<string[]> {
    await pause(this.latencyMs, signal);
    return this.recordedZoom(requireParagraphs(plan, step.targetIds).map((paragraph) => paragraph.text), step, direction);
  }

  async reconcile(plan: LivingPlan, { selectedIds, thought }: ReconcileAsk, signal: AbortSignal): Promise<ReconcileReply> {
    await pause(this.latencyMs, signal);
    requireParagraphs(plan, selectedIds);
    const said = thought.toLowerCase();
    const recorded = this.recording.reconciles.find((take) => take.cues.some((cue) => said.includes(cue)));
    if (!recorded) {
      const examples = this.recording.reconciles.map((take) => `“${take.example}”`).join(' or ');
      throw new TransportGap(`The demo replays recorded thoughts only, such as ${examples}; switch to Live to reconcile anything`);
    }
    const updates = Object.entries(recorded.updates).map(([index, text]) => {
      const paragraph = plan.paragraphs[Number(index)];
      if (!paragraph) throw new TransportGap(UNRECORDED);
      return [paragraph.id, text] as const;
    });
    return { updates: Object.fromEntries(updates), summary: recorded.summary };
  }

  private recordedZoom(texts: string[], step: ZoomStep, direction: ZoomDirection): string[] {
    const { ladders, statement } = this.recording;
    const briefs = ladders.map((ladder) => ladder.brief);
    if (step.scope === 'plan') {
      if (texts.join('\n') !== briefs.join('\n')) throw new TransportGap(UNRECORDED);
      return [statement];
    }
    if (direction === 'in' && texts.length === 1 && texts[0] === statement) return briefs;
    return texts.map((text) => {
      const ladder = ladders.find((rung) => LEVELS.some((level) => rung[level] === text));
      if (!ladder) throw new TransportGap(UNRECORDED);
      const next = LEVELS[LEVELS.findIndex((level) => ladder[level] === text) + (direction === 'in' ? 1 : -1)];
      if (!next) throw new TransportGap(GAPS[direction]);
      return ladder[next];
    });
  }
}
