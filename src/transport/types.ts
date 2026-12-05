import type { LivingPlan, ParagraphId } from '../core/plan.ts';
import type { ZoomDirection, ZoomStep } from '../core/zoom.ts';

export interface ReconcileAsk {
  selectedIds: ParagraphId[];
  highlight: string;
  thought: string;
}

export interface ReconcileReply {
  updates: Record<ParagraphId, string>;
  summary: string;
}

export interface PlanTransport {
  readonly name: string;
  zoom(plan: LivingPlan, step: ZoomStep, direction: ZoomDirection, signal: AbortSignal): Promise<string[]>;
  reconcile(plan: LivingPlan, ask: ReconcileAsk, signal: AbortSignal): Promise<ReconcileReply>;
}

export class TransportGap extends Error {}
