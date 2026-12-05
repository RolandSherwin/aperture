import { createPlan, type LivingPlan } from '../core/plan.ts';
import type { PlanParagraph, ReconcileRequest, ZoomRequest } from '../core/prompts.ts';
import type { ZoomDirection, ZoomStep } from '../core/zoom.ts';
import type { PlanTransport, ReconcileAsk, ReconcileReply } from './types.ts';

export const LIVE_API = '/api/aperture';

export type LiveTier = 'fast' | 'deep';

export interface LiveHealth {
  ok: true;
  provider: string;
  models: Record<LiveTier, string>;
}

export interface LiveParagraphs {
  paragraphs: string[];
}

export interface LiveRoutes {
  generate: [{ prompt: string }, LiveParagraphs];
  expand: [ZoomRequest, LiveParagraphs];
  condense: [ZoomRequest, LiveParagraphs];
  reconcile: [ReconcileRequest, ReconcileReply];
}

export type LiveRoute = keyof LiveRoutes;

export const ZOOM_ROUTES: Record<ZoomDirection, 'expand' | 'condense'> = { in: 'expand', out: 'condense' };

export interface LiveFailure {
  error: string;
}

const HEALTH_TIMEOUT_MS = 1500;

export class LiveBridgeError extends Error {}

async function failure(response: Response): Promise<LiveBridgeError> {
  const body = (await response.json().catch(() => null)) as LiveFailure | null;
  return new LiveBridgeError(body?.error ?? `${LIVE_API} answered ${response.status}`);
}

export async function probeLive(base = ''): Promise<LiveHealth | null> {
  try {
    const response = await fetch(`${base}${LIVE_API}/health`, { signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS) });
    if (!response.ok) return null;
    const health = (await response.json()) as LiveHealth;
    return health.ok === true ? health : null;
  } catch {
    return null;
  }
}

function wirePlan(plan: LivingPlan): PlanParagraph[] {
  return plan.paragraphs.map(({ id, text }) => ({ id, text }));
}

export class LiveTransport implements PlanTransport {
  readonly name = 'Live';
  private readonly base: string;
  private generated = 0;

  constructor(base = '') {
    this.base = base;
  }

  private async post<R extends LiveRoute>(route: R, body: LiveRoutes[R][0], signal: AbortSignal): Promise<LiveRoutes[R][1]> {
    const response = await fetch(`${this.base}${LIVE_API}/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }).catch((error: unknown) => {
      if (signal.aborted) throw signal.reason;
      throw new LiveBridgeError(`${LIVE_API}/${route} is unreachable: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!response.ok) throw await failure(response);
    return (await response.json()) as LiveRoutes[R][1];
  }

  async generate(prompt: string, signal: AbortSignal): Promise<LivingPlan> {
    const { paragraphs } = await this.post('generate', { prompt }, signal);
    this.generated += 1;
    return createPlan({ id: `live-${this.generated}`, prompt, paragraphs });
  }

  async zoom(plan: LivingPlan, { targetIds, scope }: ZoomStep, direction: ZoomDirection, signal: AbortSignal): Promise<string[]> {
    const { paragraphs } = await this.post(ZOOM_ROUTES[direction], { plan: wirePlan(plan), targetIds, scope }, signal);
    return paragraphs;
  }

  reconcile(plan: LivingPlan, ask: ReconcileAsk, signal: AbortSignal): Promise<ReconcileReply> {
    return this.post('reconcile', { plan: wirePlan(plan), ...ask }, signal);
  }
}
