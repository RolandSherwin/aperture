import { computeTransitiveRipple } from '../core/dag.ts';
import { DIGEST_SENTENCES, paragraphRoots } from '../core/density.ts';
import { createApertureDocument } from '../core/document.ts';
import type { CondenseRequest, ExpandRequest, ForkRequest, SteerRequest } from '../core/prompts.ts';
import { assertSpanRange, renderSpan, requireSpan } from '../core/span.ts';
import type {
  ApertureDocument,
  CausalEdgeKind,
  DigestDensity,
  RippleProposal,
  SideBranchReport,
  SideBranchSource,
  SpanId,
} from '../core/types.ts';
import { fallbackRippleReason } from './fallback.ts';
import { richestPhrase, rippleEdgeIds, steeringPosition } from './replay.ts';
import type { ApertureTransport, RippleSteering, SpanExpansion } from './types.ts';

export const LIVE_API = '/api/aperture';

export type LiveTier = 'fast' | 'deep';

export interface LiveHealth {
  ok: true;
  provider: string;
  models: Record<LiveTier, string>;
}

export interface LiveEdge {
  from: number;
  to: number;
  kind: CausalEdgeKind;
}

export interface GeneratedParagraph {
  sentences: string[];
  edges: LiveEdge[];
  statement: string;
}

export interface LiveText {
  text: string;
}

export interface ForkResult {
  asked: string;
  steps: string[];
  sources: SideBranchSource[];
  foldedProse: string;
  savedTokens: number;
}

export interface LiveRoutes {
  generate: [{ prompt: string }, GeneratedParagraph];
  expand: [ExpandRequest, LiveText];
  condense: [CondenseRequest, LiveText];
  steer: [SteerRequest, LiveText];
  fork: [ForkRequest, ForkResult];
}

export type LiveRoute = keyof LiveRoutes;

export interface LiveFailure {
  error: string;
}

const HEALTH_TIMEOUT_MS = 1500;
const SENTENCE_TAG = 'SENTENCE';
const SENTENCE_STOP = /[.!?]$/;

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

function paragraphOf(doc: ApertureDocument): string {
  return paragraphRoots(doc)
    .map((id) => renderSpan(doc.spans, id))
    .join(' ');
}

function keepStop(phrase: string, expansion: string): string {
  const text = expansion.trim().replace(/[.!?]+$/, '');
  const stop = SENTENCE_STOP.exec(phrase.trimEnd());
  return stop ? `${text}${stop[0]}` : text;
}

export class LiveTransport implements ApertureTransport {
  readonly name = 'Live';
  private readonly base: string;
  private generated = 0;
  private known: { paragraph: string; statement: string } | null = null;

  constructor(base = '') {
    this.base = base;
  }

  private async post<R extends LiveRoute>(route: R, body: LiveRoutes[R][0], signal?: AbortSignal): Promise<LiveRoutes[R][1]> {
    const response = await fetch(`${this.base}${LIVE_API}/${route}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal,
    }).catch((error: unknown) => {
      if (signal?.aborted) throw signal.reason;
      throw new LiveBridgeError(`${LIVE_API}/${route} is unreachable: ${error instanceof Error ? error.message : String(error)}`);
    });
    if (!response.ok) throw await failure(response);
    return (await response.json()) as LiveRoutes[R][1];
  }

  async generate(prompt: string, signal?: AbortSignal): Promise<ApertureDocument> {
    const { sentences, edges, statement } = await this.post('generate', { prompt }, signal);
    this.generated += 1;
    this.known = { paragraph: sentences.join(' '), statement };
    const ids = sentences.map((_, index) => `s-${index + 1}`);
    return createApertureDocument({
      id: `live-${this.generated}`,
      prompt,
      subtitle: statement,
      sourceAttribution: this.name,
      rootIds: ids,
      spans: sentences.map((text, index) => ({
        id: ids[index],
        tag: `${SENTENCE_TAG} ${index + 1}`,
        title: text,
        text,
        anchors: [],
        alternatives: [],
      })),
      edges: edges.map(({ from, to, kind }) => ({ id: `e-${ids[from]}-${ids[to]}`, from: ids[from], to: ids[to], kind, label: kind })),
    });
  }

  async expandRange(doc: ApertureDocument, spanId: SpanId, start: number, end: number): Promise<string> {
    const span = requireSpan(doc.spans, spanId);
    assertSpanRange(span, start, end);
    const phrase = span.text.slice(start, end);
    const { text } = await this.post('expand', { paragraph: paragraphOf(doc), sentence: renderSpan(doc.spans, spanId), phrase });
    return keepStop(phrase, text);
  }

  async deepenSpan(doc: ApertureDocument, spanId: SpanId): Promise<SpanExpansion | null> {
    const phrase = richestPhrase(requireSpan(doc.spans, spanId), []);
    return phrase && { ...phrase, expansion: await this.expandRange(doc, spanId, phrase.start, phrase.end) };
  }

  async condenseParagraph(doc: ApertureDocument, density: DigestDensity): Promise<string> {
    const paragraph = paragraphOf(doc);
    if (density === 'statement' && this.known?.paragraph === paragraph) return this.known.statement;
    const { text } = await this.post('condense', { paragraph, passage: paragraph, sentences: DIGEST_SENTENCES[density] });
    return text;
  }

  async proposeRipple(doc: ApertureDocument, causeSpanId: SpanId, steering: RippleSteering): Promise<RippleProposal[]> {
    const cause = requireSpan(doc.spans, causeSpanId);
    const reason = fallbackRippleReason(steeringPosition(cause, steering));
    const position =
      steering.kind === 'objection'
        ? steering.text.trim()
        : cause.alternatives.find((alternative) => alternative.id === steering.alternativeId)!.text;
    const { affectedSpanIds } = computeTransitiveRipple(doc.edges, causeSpanId);
    const scope = new Set(affectedSpanIds);
    return Promise.all(
      affectedSpanIds.map(async (targetSpanId) => {
        const target = requireSpan(doc.spans, targetSpanId);
        const { text } = await this.post('steer', { premise: cause.text, position, dependent: target.text });
        return {
          targetSpanId,
          causeSpanId,
          causeEdgeIds: rippleEdgeIds(doc, causeSpanId, targetSpanId, scope),
          reason,
          start: 0,
          end: target.text.length,
          before: target.text,
          after: text,
        };
      }),
    );
  }

  async rewritePremise(doc: ApertureDocument, spanId: SpanId, objection: string): Promise<string> {
    const span = requireSpan(doc.spans, spanId);
    const position = objection.trim();
    if (position.length === 0) throw new Error(`Objection on ${span.id} is empty`);
    const { text } = await this.post('steer', { premise: span.text, position, dependent: span.text });
    return text;
  }

  async forkResearch(doc: ApertureDocument, spanId: SpanId): Promise<SideBranchReport> {
    const span = requireSpan(doc.spans, spanId);
    const result = await this.post('fork', { paragraph: paragraphOf(doc), sentence: span.text });
    return {
      spanId: span.id,
      question: result.asked,
      transcript: result.steps,
      sources: result.sources,
      tokensKept: result.savedTokens,
      finding: result.foldedProse,
    };
  }
}
