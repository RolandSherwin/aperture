import ts from 'typescript';
import { undoDocument } from '../src/core/history.ts';
import { assertAcyclic, computeTransitiveRipple } from '../src/core/dag.ts';
import { diffWords } from '../src/core/diff.ts';
import {
  applyRipple,
  dialAlternative,
  resolveAllPatches,
  revertPatch,
} from '../src/core/ripple.ts';
import { condenseSpanRange, expandSpanRange, renderSpan } from '../src/core/span.ts';
import type { ApertureDocument, SpanNode } from '../src/core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from '../src/data/dagArchitectureTrace.ts';
import { ReplayTransport } from '../src/transport/replay.ts';

function assertOk(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(`Assertion failed: ${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
  }
}

function assertDeepEqual(actual: unknown, expected: unknown, message: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`Deep equality failed: ${message}\n  actual:   ${a}\n  expected: ${b}`);
}

function assertThrows(fn: () => unknown, pattern: RegExp): void {
  try {
    fn();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!pattern.test(msg)) throw new Error(`Expected error matching ${pattern}, got: ${msg}`);
    return;
  }
  throw new Error(`Expected function to throw error matching ${pattern}`);
}

function expansionDepth(spans: Record<string, SpanNode>, spanId: string): number {
  return spans[spanId].anchors.reduce(
    (deepest, anchor) => Math.max(deepest, 1 + expansionDepth(spans, anchor.childId)),
    0,
  );
}

function commentCount(path: string): number {
  const text = ts.sys.readFile(path) ?? '';
  const variant = path.endsWith('.tsx') ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard;
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, false, variant, text);
  let found = 0;
  for (let kind = scanner.scan(); kind !== ts.SyntaxKind.EndOfFileToken; kind = scanner.scan()) {
    if (kind === ts.SyntaxKind.SingleLineCommentTrivia || kind === ts.SyntaxKind.MultiLineCommentTrivia) found++;
  }
  return found;
}

const startedAt = performance.now();

async function main(): Promise<void> {
  const baseline = createDagArchitectureDocument();
  const spanIds = Object.keys(baseline.spans);
  const cycleEdge = {
    id: 'e-synthetic-cycle',
    from: 'n-progress',
    to: 'n-thesis',
    kind: 'premise' as const,
    label: 'cycle',
  };
  assertAcyclic(spanIds, baseline.edges);
  assertThrows(() => assertAcyclic(spanIds, [...baseline.edges, cycleEdge]), /Cycle detected/);
  console.log('PASS [1/6] assertAcyclic accepts fixture DAG and rejects synthetic cycle');

  const transport = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  let deep = baseline;
  const path: Array<{ phrase: string }> = [{ phrase: 'causal DAG' }, { phrase: 'directed acyclic graph' }, { phrase: 'every edge' }];
  let currentId = 'n-thesis';
  for (const step of path) {
    const span = deep.spans[currentId];
    const start = span.text.indexOf(step.phrase);
    assertOk(start >= 0, `"${step.phrase}" is not selectable inside ${currentId}`);
    const expansion = await transport.expandRange(deep, currentId, start, start + step.phrase.length);
    deep = expandSpanRange(deep, currentId, start, start + step.phrase.length, expansion);
    currentId = deep.spans[currentId].anchors.find((a) => a.start === start)!.childId;
  }
  assertEqual(expansionDepth(deep.spans, 'n-thesis'), 3, 'Expansion must nest 3 levels deep');
  assertOk(renderSpan(deep.spans, 'n-thesis').includes(deep.spans[currentId].text), 'Deepest expansion must render in place');
  assertEqual(transport.callCount, 3, 'Each expansion must make exactly one transport call');
  console.log('PASS [2/6] Phrase expanded, then sub-phrase inside the expansion, 3 levels deep (recursive, unbounded)');

  const thesisText = baseline.spans['n-thesis'].text;
  const wholeParagraph = await transport.expandRange(baseline, 'n-thesis', 0, thesisText.length);
  const expandedParagraph = expandSpanRange(baseline, 'n-thesis', 0, thesisText.length, wholeParagraph);
  assertOk(renderSpan(expandedParagraph.spans, 'n-thesis') !== thesisText, 'Whole paragraph must expand');
  const condensedParagraph = condenseSpanRange(expandedParagraph, 'n-thesis', 0, thesisText.length);
  assertEqual(renderSpan(condensedParagraph.spans, 'n-thesis'), thesisText, 'Whole paragraph must condense back in place');
  assertEqual(Object.keys(condensedParagraph.spans).length, spanIds.length, 'Condensation must drop expansion spans');

  const layersText = baseline.spans['n-layers'].text;
  const multiStart = thesisText.indexOf('just like');
  const multiEnd = thesisText.indexOf('replaces');
  assertOk(multiStart >= 0 && multiEnd > multiStart, 'Multi-sentence range must exist in fixture');
  const multi = await transport.expandRange(baseline, 'n-thesis', multiStart, multiEnd);
  const expandedMulti = expandSpanRange(baseline, 'n-thesis', multiStart, multiEnd, multi);
  assertOk(renderSpan(expandedMulti.spans, 'n-thesis') !== thesisText, 'Multi-sentence range must expand');
  const condensedMulti = condenseSpanRange(expandedMulti, 'n-thesis', multiStart + 1, multiEnd - 1);
  assertEqual(renderSpan(condensedMulti.spans, 'n-thesis'), thesisText, 'Overlapping multi-sentence range must condense in place');
  assertOk(layersText.length > 0, 'n-layers fixture text must exist');
  console.log('PASS [3/6] Multi-sentence span and entire paragraph condense cleanly in place');

  const layersDependents = [...computeTransitiveRipple(baseline.edges, 'n-layers').affectedSpanIds].sort();
  assertDeepEqual(layersDependents, ['n-goals', 'n-parallel', 'n-progress', 'n-tasks'], 'Transitive ripple set');
  const dialAlt = dialAlternative(baseline.spans['n-layers'], 1);
  assertOk(dialAlt !== null, 'Dial at 1 must select the recorded alternative');
  const dialProposals = await transport.proposeRipple(baseline, 'n-layers', { kind: 'alternative', alternativeId: dialAlt.id });
  const scrubbed = applyRipple(baseline, { causeSpanId: 'n-layers', label: 'scrub dial', dialValue: 1, proposals: dialProposals });
  assertDeepEqual(
    scrubbed.patches.map((p) => p.targetSpanId).sort(),
    layersDependents,
    'Dial scrub must ripple to exactly the transitive dependents',
  );
  assertEqual(scrubbed.dials['n-layers'].value, 1, 'Dial value must be recorded');
  assertEqual(dialAlternative(baseline.spans['n-layers'], 0.2), null, 'Dial below the first stop must be as written');
  const cleared = applyRipple(scrubbed, { causeSpanId: 'n-layers', label: 'dial back', dialValue: 0, proposals: [] });
  assertEqual(cleared.patches.filter((p) => p.state === 'proposed').length, 0, 'Dial back to as written clears the ripple');

  const objection = await transport.proposeRipple(baseline, 'n-layers', { kind: 'objection', text: 'R2 fixtures should lead' });
  const objected = applyRipple(baseline, { causeSpanId: 'n-layers', label: 'objection', dialValue: null, proposals: objection });
  assertDeepEqual(
    objected.patches.map((p) => p.targetSpanId).sort(),
    layersDependents,
    'Custom objection must ripple to exactly the transitive dependents',
  );
  assertOk(objected.patches.every((p) => p.after.includes('R2 fixtures should lead')), 'Objection must reach every rippled span');

  const upstream = { ...objection[0], targetSpanId: 'n-thesis', causeSpanId: 'n-layers' };
  assertThrows(
    () => applyRipple(baseline, { causeSpanId: 'n-layers', label: 'illegal', dialValue: null, proposals: [upstream] }),
    /not a transitive downstream dependent/,
  );
  assertThrows(
    () => applyRipple(baseline, { causeSpanId: 'n-layers', label: 'bad dial', dialValue: 1.5, proposals: [] }),
    /within \[0, 1\]/,
  );
  console.log('PASS [4/6] Dial scrub and custom objection ripple exactly to transitive dependents and reject out-of-scope targets');

  const accepted = resolveAllPatches(scrubbed, 'accepted');
  const targeted = new Set(dialProposals.map((p) => p.targetSpanId));
  for (const id of spanIds) {
    if (targeted.has(id)) {
      assertOk(accepted.spans[id].text !== baseline.spans[id].text, `Accepted ripple must rewrite ${id}`);
    } else {
      assertDeepEqual(accepted.spans[id], baseline.spans[id], `Accepting must leave ${id} untouched`);
    }
  }
  const acceptedPatch = accepted.patches.find((p) => p.targetSpanId === 'n-goals')!;
  const reverted = revertPatch(accepted, acceptedPatch.id);
  assertEqual(reverted.spans['n-goals'].text, baseline.spans['n-goals'].text, 'Revert must restore the span text');
  assertEqual(reverted.history.length, 3, 'Each mutation must leave one undo step');

  let restored: ApertureDocument = reverted;
  const undoSteps = reverted.history.length;
  for (let step = 0; step < undoSteps; step++) restored = undoDocument(restored);
  assertEqual(restored.history.length, 0, 'Every mutation must be undoable');
  assertEqual(JSON.stringify(restored), JSON.stringify(baseline), 'Undo must restore byte-identical document state');

  for (const proposal of dialProposals) {
    const tokens = diffWords(proposal.before, proposal.after);
    const rebuiltBefore = tokens.filter((t) => t.kind !== 'added').map((t) => t.text).join('');
    const rebuiltAfter = tokens.filter((t) => t.kind !== 'removed').map((t) => t.text).join('');
    assertEqual(rebuiltBefore, proposal.before, `Diff must rebuild before text for ${proposal.targetSpanId}`);
    assertEqual(rebuiltAfter, proposal.after, `Diff must rebuild after text for ${proposal.targetSpanId}`);
    assertOk(tokens.some((t) => t.kind === 'added' && t.text.trim().length > 0), `No added tokens for ${proposal.targetSpanId}`);
  }
  console.log('PASS [5/6] Accept and revert ripples mutate only targeted spans, and multi-step undo restores byte-identical state');

  const files = ts.sys.readDirectory('src', ['.ts', '.tsx']);
  const commented = files.filter((f) => commentCount(f) > 0);
  assertEqual(commented.length, 0, `Comments found in ${commented.join(', ')}`);
  console.log(`PASS [6/6] Zero comments across ${files.length} files in src/ (tsc and vite build run next)`);

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(`ALL 6 CHECKS PASSED in ${elapsedMs}ms`);
}

await main();
