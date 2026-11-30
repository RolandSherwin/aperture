import { computeTransitiveRipple } from './dag.ts';
import { commit, stateOf } from './history.ts';
import { assertSpanRange, replaceSpanRange, requireSpan } from './span.ts';
import type {
  ApertureDocument,
  InlineRipplePatch,
  RippleProposal,
  SpanAlternative,
  SpanId,
  SpanNode,
} from './types.ts';

export interface RippleSteer {
  causeSpanId: SpanId;
  label: string;
  dialValue: number | null;
  premise?: string;
  proposals: RippleProposal[];
}

function assertDialValue(value: number): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error(`Premise dial value must be within [0, 1], got ${value}`);
  }
}

export function dialAlternative(span: SpanNode, value: number): SpanAlternative | null {
  assertDialValue(value);
  const index = Math.round(value * span.alternatives.length);
  return index === 0 ? null : span.alternatives[index - 1];
}

function assertCurrentText(spans: ApertureDocument['spans'], patch: RippleProposal | InlineRipplePatch): void {
  const span = requireSpan(spans, patch.targetSpanId);
  if (span.text.slice(patch.start, patch.end) !== patch.before) {
    throw new Error(`Ripple patch on ${patch.targetSpanId} is stale: the span changed since it was proposed`);
  }
}

function freshPatchId(taken: Set<string>): string {
  let k = taken.size + 1;
  while (taken.has(`p-${k}`)) k++;
  const id = `p-${k}`;
  taken.add(id);
  return id;
}

function steeredDials(doc: ApertureDocument, steer: RippleSteer): ApertureDocument['dials'] {
  const cause = requireSpan(doc.spans, steer.causeSpanId);
  const previous = doc.dials[cause.id];
  if (steer.dialValue !== null) {
    const premise = dialAlternative(cause, steer.dialValue)?.text ?? cause.text;
    return { ...doc.dials, [cause.id]: { spanId: cause.id, value: steer.dialValue, premise } };
  }
  if (steer.premise === undefined) return doc.dials;
  return { ...doc.dials, [cause.id]: { spanId: cause.id, value: previous?.value ?? 0, premise: steer.premise } };
}

export function applyRipple(doc: ApertureDocument, steer: RippleSteer): ApertureDocument {
  requireSpan(doc.spans, steer.causeSpanId);
  if (steer.dialValue !== null) assertDialValue(steer.dialValue);

  const scope = computeTransitiveRipple(doc.edges, steer.causeSpanId).depthBySpanId;
  const targets = new Set<SpanId>();
  for (const proposal of steer.proposals) {
    if (proposal.causeSpanId !== steer.causeSpanId) {
      throw new Error(`Patch targets ${proposal.targetSpanId} for cause ${proposal.causeSpanId}, not ${steer.causeSpanId}`);
    }
    if (proposal.targetSpanId === steer.causeSpanId || !scope.has(proposal.targetSpanId)) {
      throw new Error(
        `Patch targets ${proposal.targetSpanId}, which is not a transitive downstream dependent of ${steer.causeSpanId}`,
      );
    }
    if (targets.has(proposal.targetSpanId)) {
      throw new Error(`Duplicate ripple patch for ${proposal.targetSpanId}`);
    }
    targets.add(proposal.targetSpanId);
    const span = requireSpan(doc.spans, proposal.targetSpanId);
    assertSpanRange(span, proposal.start, proposal.end);
    assertCurrentText(doc.spans, proposal);
  }

  const taken = new Set(doc.patches.map((p) => p.id));
  const created: InlineRipplePatch[] = steer.proposals.map((proposal) => ({
    ...proposal,
    id: freshPatchId(taken),
    state: 'proposed',
  }));
  const retained = doc.patches.filter(
    (p) =>
      p.state !== 'proposed' ||
      (p.causeSpanId !== steer.causeSpanId && !targets.has(p.targetSpanId)),
  );
  const dials = steeredDials(doc, steer);

  return commit(doc, steer.label, { ...stateOf(doc), dials, patches: [...retained, ...created] });
}

function requirePatch(doc: ApertureDocument, patchId: string): InlineRipplePatch {
  const patch = doc.patches.find((p) => p.id === patchId);
  if (!patch) throw new Error(`Unknown ripple patch ${patchId}`);
  return patch;
}

function decide(
  doc: ApertureDocument,
  patches: InlineRipplePatch[],
  decision: 'accepted' | 'rejected',
  label: string,
): ApertureDocument {
  let spans = doc.spans;
  if (decision === 'accepted') {
    for (const patch of patches) {
      assertCurrentText(spans, patch);
      spans = replaceSpanRange(spans, patch.targetSpanId, patch.start, patch.end, patch.after);
    }
  }
  const decided = new Set(patches.map((p) => p.id));
  const next = doc.patches.map((p) => (decided.has(p.id) ? { ...p, state: decision } : p));
  return commit(doc, label, { ...stateOf(doc), spans, patches: next });
}

export function resolvePatch(
  doc: ApertureDocument,
  patchId: string,
  decision: 'accepted' | 'rejected',
): ApertureDocument {
  const patch = requirePatch(doc, patchId);
  if (patch.state !== 'proposed') throw new Error(`Patch ${patchId} is ${patch.state}, not proposed`);
  return decide(doc, [patch], decision, `${decision} patch ${patchId}`);
}

export function resolveAllPatches(doc: ApertureDocument, decision: 'accepted' | 'rejected'): ApertureDocument {
  const pending = doc.patches.filter((p) => p.state === 'proposed');
  if (pending.length === 0) return doc;
  return decide(doc, pending, decision, `${decision} all (${pending.length})`);
}

export function revertPatch(doc: ApertureDocument, patchId: string): ApertureDocument {
  const patch = requirePatch(doc, patchId);
  if (patch.state !== 'accepted') throw new Error(`Patch ${patchId} is ${patch.state}, not accepted`);
  const restoredEnd = patch.start + patch.after.length;
  const span = requireSpan(doc.spans, patch.targetSpanId);
  if (span.text.slice(patch.start, restoredEnd) !== patch.after) {
    throw new Error(`Ripple patch ${patchId} cannot revert: ${patch.targetSpanId} changed after it was accepted`);
  }
  const spans = replaceSpanRange(doc.spans, patch.targetSpanId, patch.start, restoredEnd, patch.before);
  const next = doc.patches.map((p) => (p.id === patchId ? { ...p, state: 'rejected' as const } : p));
  return commit(doc, `revert patch ${patchId}`, { ...stateOf(doc), spans, patches: next });
}
