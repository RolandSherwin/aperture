import ts from 'typescript';
import { undoDocument } from '../src/core/history.ts';
import { assertAcyclic, computeTransitiveRipple } from '../src/core/dag.ts';
import { buildCondensePrompt, buildExpandPrompt, buildSteerPrompt, type LlmPrompt } from '../src/core/prompts.ts';
import {
  applyRipple,
  dialAlternative,
  resolveAllPatches,
  revertPatch,
} from '../src/core/ripple.ts';
import { condenseSpanRange, expandSpanRange, renderSpan } from '../src/core/span.ts';
import type { ApertureDocument, SpanNode } from '../src/core/types.ts';
import { createDagArchitectureDocument, DAG_ARCHITECTURE_RECORDING } from '../src/data/dagArchitectureTrace.ts';
import { fallbackRipple, alternativePosition } from '../src/transport/fallback.ts';
import { ReplayTransport, rippleKey } from '../src/transport/replay.ts';
import { LIVE_API, LiveBridgeError, LiveTransport, probeLive, type LiveRoute, type LiveTier } from '../src/transport/live.ts';
import { alignWords, splitWords, type KeyedWord, type WordAlignment } from '../src/core/wordTokens.ts';
import { densityOf, DIGEST_SENTENCES, paragraphRoots, STATEMENT_WORD_LIMIT } from '../src/core/density.ts';
import { applyZoom, towardDensity, wholeSpan, zoomMove } from '../src/ui/zoom.ts';
import { advanceFork, foldSideBranch, launchFork, revertSideBranch, settleFork, type ForkBoard } from '../src/core/forkResearch.ts';
import { aimAt, COYOTE_MS, releasedAction, resolveRadialAction, RESTING_AIM, type RadialSector } from '../src/ui/radialSectors.ts';
import { LIVE_TIMEOUT_MS, OpHalted, OpQueue, requireChange, VacuousMutation, type Op, type OpClock, type OpHalt } from '../src/core/opQueue.ts';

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

async function assertRejects(promise: Promise<unknown>, pattern: RegExp): Promise<void> {
  try {
    await promise;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!pattern.test(msg)) throw new Error(`Expected rejection matching ${pattern}, got: ${msg}`);
    return;
  }
  throw new Error(`Expected promise to reject with ${pattern}`);
}

function expansionDepth(spans: Record<string, SpanNode>, spanId: string): number {
  return spans[spanId].anchors.reduce(
    (deepest, anchor) => Math.max(deepest, 1 + expansionDepth(spans, anchor.childId)),
    0,
  );
}

function commentCount(path: string): number {
  const text = ts.sys.readFile(path) ?? '';
  const kind = path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ES2022, true, kind);
  const found = new Set<number>();
  const visit = (node: ts.Node): void => {
    const ranges = [...(ts.getLeadingCommentRanges(text, node.getFullStart()) ?? []), ...(ts.getTrailingCommentRanges(text, node.getEnd()) ?? [])];
    for (const range of ranges) found.add(range.pos);
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  return found.size;
}

function paragraphWords(doc: ApertureDocument, morph: Record<string, string> = {}): string[] {
  const text = paragraphRoots(doc).map((id) => morph[id] ?? renderSpan(doc.spans, id)).join(' ');
  return splitWords(text).filter((piece) => piece.kind === 'word').map((piece) => piece.text);
}

function keyed(alignment: WordAlignment): KeyedWord[] {
  return alignment.words.map(({ key, text }) => ({ key, text }));
}

function assertAlignment(before: KeyedWord[], after: string[], alignment: WordAlignment, label: string): void {
  assertDeepEqual(alignment.words.map((w) => w.text), after, `${label}: every rendered word gets a key, in order`);
  const beforeKeys = new Map(before.map((w) => [w.key, w.text]));
  const staying = alignment.words.filter((w) => w.motion === 'staying');
  const entering = alignment.words.filter((w) => w.motion === 'entering');
  for (const word of staying) assertEqual(beforeKeys.get(word.key), word.text, `${label}: survivor ${word.key} keeps its key and text`);
  const order = staying.map((w) => before.findIndex((b) => b.key === w.key));
  assertOk(order.every((at, i) => i === 0 || at > order[i - 1]), `${label}: survivors keep reading order`);
  for (const word of entering) assertOk(!beforeKeys.has(word.key), `${label}: entering ${word.key} must be a fresh key`);
  assertOk(alignment.exiting.every((w) => w.motion === 'exiting'), `${label}: removed words must be marked exiting`);
  assertDeepEqual(
    [...staying, ...alignment.exiting].map((w) => w.key).sort(),
    before.map((w) => w.key).sort(),
    `${label}: every previous word either survives or exits`,
  );
  assertEqual(new Set(alignment.words.map((w) => w.key)).size, after.length, `${label}: keys are unique`);
}

const BRACKETS = /[()[\]{}]/;
const BROKEN_PUNCTUATION = /,\s*[,.;:]|\s[,.;:]/;
const TOTAL = 20;
const BRIDGE_BUDGET_MS = 100;
const SENTENCE_END = /[.!?](?=\s|$)/g;

function assertForbidsBrackets(prompt: LlmPrompt, label: string): void {
  assertOk(/never insert parenthetical asides/i.test(prompt.system), `${label} must forbid parenthetical asides`);
  assertOk(prompt.system.includes('( )') && prompt.system.includes('[ ]'), `${label} must name the forbidden bracket characters`);
  assertOk(/never append a definition/i.test(prompt.system), `${label} must forbid appending a definition`);
}

interface BridgeProvider {
  name: string;
  models: Record<LiveTier, string>;
  complete(systemPrompt: string, userPrompt: string, opts: { tier: LiveTier; task: LiveRoute }): Promise<string>;
}

interface RunningBridge {
  url: string;
  close(): Promise<void>;
}

interface BridgeModule {
  startBridge(provider: BridgeProvider, port: number): Promise<RunningBridge>;
}

interface ProvidersModule {
  stubProvider(): BridgeProvider;
}

interface ManualClock {
  clock: OpClock;
  advance(ms: number): void;
}

function manualClock(): ManualClock {
  let now = 0;
  let next = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    clock: {
      now: () => now,
      schedule: (run, ms) => {
        const id = ++next;
        timers.set(id, { at: now + ms, run });
        return () => timers.delete(id);
      },
    },
    advance(ms) {
      now += ms;
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id);
          timer.run();
        }
      }
    },
  };
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

async function haltOf(run: Promise<unknown>): Promise<OpHalt | 'landed' | unknown> {
  try {
    await run;
    return 'landed';
  } catch (error) {
    return error instanceof OpHalted ? error.halt : error;
  }
}

function vacuous(fn: () => unknown): boolean {
  try {
    fn();
    return false;
  } catch (error) {
    return error instanceof VacuousMutation;
  }
}

function serverModule<T>(name: string): Promise<T> {
  return import(new URL(`../server/${name}.ts`, import.meta.url).href) as Promise<T>;
}

async function bridgeStatus(base: string, path: string, init: RequestInit): Promise<number> {
  const response = await fetch(`${base}${LIVE_API}/${path}`, init);
  await response.body?.cancel();
  return response.status;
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
  console.log(`PASS [1/${TOTAL}] assertAcyclic accepts fixture DAG and rejects synthetic cycle`);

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
  console.log(`PASS [2/${TOTAL}] Phrase expanded, then sub-phrase inside the expansion, 3 levels deep (recursive, unbounded)`);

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
  console.log(`PASS [3/${TOTAL}] Multi-sentence span and entire paragraph condense cleanly in place`);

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
  console.log(`PASS [4/${TOTAL}] Dial scrub and custom objection ripple exactly to transitive dependents and reject out-of-scope targets`);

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

  console.log(`PASS [5/${TOTAL}] Accept and revert ripples mutate only targeted spans, and multi-step undo restores byte-identical state`);

  const prose = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  const curatedKeys = Object.keys(DAG_ARCHITECTURE_RECORDING.expansions);
  for (const rootId of baseline.rootIds) {
    const text = baseline.spans[rootId].text;
    const curatedHere = curatedKeys.filter((key) => text.toLowerCase().includes(key));
    assertOk(curatedHere.length >= 2, `${rootId} needs at least 2 curated expansions, has ${curatedHere.length}`);
    for (const word of text.matchAll(/[\p{L}\p{N}_'’-]+/gu)) {
      const start = word.index;
      const end = start + word[0].length;
      const expansion = await prose.expandRange(baseline, rootId, start, end);
      assertOk(!/is unpacked in place/.test(expansion), `Robotic fallback template for "${word[0]}" in ${rootId}`);
      assertOk(expansion.startsWith(word[0]) && expansion.length > word[0].length, `Expansion of "${word[0]}" must keep the phrase and flow on from it`);
      assertOk(!BRACKETS.test(expansion), `Expansion of "${word[0]}" in ${rootId} inserts brackets: ${expansion}`);
      const rest = text.slice(end).trim();
      assertOk(rest.length < 12 || !expansion.includes(rest), `Expansion of "${word[0]}" duplicates its parent sentence`);
      const rendered = renderSpan(expandSpanRange(baseline, rootId, start, end, expansion).spans, rootId);
      assertEqual(rendered, text.slice(0, start) + expansion + text.slice(end), `"${word[0]}" must read inline in ${rootId}`);
    }
  }
  const proseSources = [
    ...baseline.rootIds.map((id) => baseline.spans[id].text),
    ...Object.values(baseline.spans).flatMap((span) => span.alternatives.map((a) => a.text)),
    ...Object.values(DAG_ARCHITECTURE_RECORDING.ripples).flat().map((r) => r.after),
    ...Object.values(DAG_ARCHITECTURE_RECORDING.expansions),
  ].map((text) => text.toLowerCase());
  const unreachable = curatedKeys.filter((key) => !proseSources.some((text) => text.includes(key)));
  assertDeepEqual(unreachable, [], 'Every curated expansion must be reachable from displayed prose');
  console.log(`PASS [6/${TOTAL}] Expansions of every word flow on from the phrase with no brackets, template or duplicated parent sentence`);

  for (const causeId of ['n-layers', 'n-tasks']) {
    const cause = baseline.spans[causeId];
    const dependents = computeTransitiveRipple(baseline.edges, causeId).affectedSpanIds;
    cause.alternatives.forEach((alternative, index) => {
      assertOk(alternative.text !== cause.text, `${alternative.id} must rewrite the premise`);
      const recorded = DAG_ARCHITECTURE_RECORDING.ripples[rippleKey(causeId, alternative.id)] ?? [];
      const missing = dependents.filter((id) => !recorded.some((r) => r.targetSpanId === id));
      assertDeepEqual(missing, [], `${causeId} at ${alternative.id} must have curated prose for every dependent`);
      const value = (index + 1) / cause.alternatives.length;
      assertEqual(dialAlternative(cause, value)?.id, alternative.id, `Dial stop ${index + 1} must select ${alternative.id}`);
    });
    for (const alternative of cause.alternatives) {
      const value = (cause.alternatives.indexOf(alternative) + 1) / cause.alternatives.length;
      const proposals = await prose.proposeRipple(baseline, causeId, { kind: 'alternative', alternativeId: alternative.id });
      for (const proposal of proposals) {
        const templated = fallbackRipple(baseline.spans[proposal.targetSpanId], alternativePosition(alternative.label));
        assertOk(proposal.after !== templated, `${proposal.targetSpanId} fell back to template prose under ${alternative.id}`);
      }
      const steered = applyRipple(baseline, { causeSpanId: causeId, label: 'dial', dialValue: value, proposals });
      assertEqual(steered.dials[causeId].premise, alternative.text, `Dialling ${causeId} must morph the premise`);
      const unsteered = applyRipple(steered, { causeSpanId: causeId, label: 'dial back', dialValue: 0, proposals: [] });
      assertEqual(unsteered.dials[causeId].premise, cause.text, `Dialling ${causeId} back must restore the premise`);
    }
  }
  const objectionText = 'R2 fixtures should lead.';
  const objectionPremise = await prose.rewritePremise(baseline, 'n-layers', objectionText);
  const objectionRipple = await prose.proposeRipple(baseline, 'n-layers', { kind: 'objection', text: objectionText });
  for (const text of [objectionPremise, ...objectionRipple.map((p) => p.after)]) {
    assertOk(text.includes('R2 fixtures should lead') && !/\.,|\.\.|"|Under |re-derived/.test(text), `Objection prose is not natural: ${text}`);
  }
  const objectedPremise = applyRipple(baseline, {
    causeSpanId: 'n-layers',
    label: 'object',
    dialValue: null,
    premise: objectionPremise,
    proposals: objectionRipple,
  });
  assertEqual(objectedPremise.dials['n-layers'].premise, objectionPremise, 'An objection must morph the premise');
  console.log(`PASS [7/${TOTAL}] Every dial position and objection morphs the premise and ripples curated prose to all dependents`);

  const literal = alignWords(
    [{ key: 'w0', text: 'the' }, { key: 'w1', text: 'causal' }, { key: 'w2', text: 'DAG' }, { key: 'w3', text: 'holds' }],
    ['the', 'DAG', '(a', 'graph)', 'holds'],
    4,
  );
  assertDeepEqual(
    literal,
    {
      words: [
        { key: 'w0', text: 'the', motion: 'staying' },
        { key: 'w2', text: 'DAG', motion: 'staying' },
        { key: 'w4', text: '(a', motion: 'entering' },
        { key: 'w5', text: 'graph)', motion: 'entering' },
        { key: 'w3', text: 'holds', motion: 'staying' },
      ],
      exiting: [{ key: 'w1', text: 'causal', motion: 'exiting' }],
      nextId: 6,
    },
    'Worked alignment example',
  );

  const baseWords = paragraphWords(baseline);
  const initial = alignWords([], baseWords, 0);
  assertOk(initial.words.every((w) => w.motion === 'entering'), 'First paint keys every word as new');
  const phrase = 'causal DAG';
  const phraseStart = thesisText.indexOf(phrase);
  const aside = await transport.expandRange(baseline, 'n-thesis', phraseStart, phraseStart + phrase.length);
  const expandedDoc = expandSpanRange(baseline, 'n-thesis', phraseStart, phraseStart + phrase.length, aside);
  const expandedWords = paragraphWords(expandedDoc);
  const grow = alignWords(keyed(initial), expandedWords, initial.nextId);
  assertAlignment(keyed(initial), expandedWords, grow, 'expand');
  assertEqual(grow.exiting.length, 0, 'An expansion keeps every word, so none exit');
  assertDeepEqual(
    grow.words.filter((w) => w.motion === 'staying').map((w) => w.key),
    keyed(initial).map((w) => w.key),
    'Every pre-expansion word survives the expansion with its key',
  );
  assertEqual(
    grow.words.filter((w) => w.motion === 'entering').length,
    expandedWords.length - baseWords.length,
    'Exactly the inserted aside words enter',
  );

  const condensedWords = paragraphWords(condenseSpanRange(expandedDoc, 'n-thesis', phraseStart, phraseStart + phrase.length));
  assertDeepEqual(condensedWords, baseWords, 'Condensing the aside restores the paragraph words');
  const shrink = alignWords(keyed(grow), condensedWords, grow.nextId);
  assertAlignment(keyed(grow), condensedWords, shrink, 'condense');
  assertEqual(shrink.words.filter((w) => w.motion === 'entering').length, 0, 'A condense adds no words');
  assertEqual(shrink.exiting.length, expandedWords.length - baseWords.length, 'Exactly the aside words exit');
  assertDeepEqual(keyed(shrink), keyed(initial), 'Expand then condense returns every word to its original key');

  const premiseId = 'n-layers';
  const premiseIndex = baseline.rootIds.indexOf(premiseId);
  const flipped = baseline.spans[premiseId].alternatives[0].text;
  const flippedWords = paragraphWords(baseline, { [premiseId]: flipped });
  const flip = alignWords(keyed(initial), flippedWords, initial.nextId);
  assertAlignment(keyed(initial), flippedWords, flip, 'premise flip');
  assertOk(flip.exiting.length > 0 && flip.words.some((w) => w.motion === 'entering'), 'A premise flip swaps words');
  const sentenceWords = (doc: ApertureDocument, ids: string[]) => ids.flatMap((id) => paragraphWords({ ...doc, rootIds: [id] }));
  const leading = sentenceWords(baseline, baseline.rootIds.slice(0, premiseIndex)).length;
  const trailing = sentenceWords(baseline, baseline.rootIds.slice(premiseIndex + 1)).length;
  assertDeepEqual(flip.words.slice(0, leading).map((w) => w.key), initial.words.slice(0, leading).map((w) => w.key), 'Sentences before the premise keep keys');
  assertDeepEqual(
    flip.words.slice(flip.words.length - trailing).map((w) => w.key),
    initial.words.slice(initial.words.length - trailing).map((w) => w.key),
    'Downstream sentences keep keys across the premise flip',
  );
  console.log(`PASS [8/${TOTAL}] Word keys survive expand, condense and premise flip; inserted words enter, removed words exit`);

  const paragraph = baseline.rootIds.map((id) => baseline.spans[id].text).join(' ');
  const prompts: Array<[string, LlmPrompt, string[]]> = [
    ['buildExpandPrompt', buildExpandPrompt({ paragraph, sentence: thesisText, phrase: 'causal DAG' }), ['causal DAG', thesisText]],
    ['buildCondensePrompt', buildCondensePrompt({ paragraph, passage: layersText, sentences: 1 }), [layersText]],
    [
      'buildSteerPrompt',
      buildSteerPrompt({ premise: layersText, position: 'R2 fixtures should lead', dependent: baseline.spans['n-goals'].text }),
      ['R2 fixtures should lead', baseline.spans['n-goals'].text],
    ],
  ];
  for (const [label, prompt, inputs] of prompts) {
    assertForbidsBrackets(prompt, label);
    for (const input of inputs) assertOk(prompt.user.includes(input), `${label} must carry "${input.slice(0, 32)}" to the model`);
  }
  assertOk(/1 sentence that/.test(prompts[1][1].system), 'buildCondensePrompt must state the target density');
  console.log(`PASS [9/${TOTAL}] Expand, condense and steer prompts forbid parenthetical brackets and carry their inputs`);

  const arbitrary = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  let woven = 0;
  const sources: ApertureDocument[] = [baseline, deep];
  for (const source of sources) {
    for (const span of Object.values(source.spans)) {
      const words = [...span.text.matchAll(/\S+/g)];
      for (let first = 0; first < words.length; first++) {
        for (let last = first; last < Math.min(words.length, first + 4); last++) {
          const start = words[first].index;
          const end = words[last].index + words[last][0].length;
          const expansion = await arbitrary.expandRange(source, span.id, start, end);
          const rendered = span.text.slice(0, start) + expansion + span.text.slice(end);
          assertOk(!BRACKETS.test(expansion), `Bracketed artifact expanding "${span.text.slice(start, end)}": ${expansion}`);
          assertOk(!BROKEN_PUNCTUATION.test(rendered), `Broken punctuation expanding "${span.text.slice(start, end)}": ${rendered}`);
          woven++;
        }
      }
    }
  }
  for (const text of [objectionPremise, ...objectionRipple.map((p) => p.after)]) {
    assertOk(!BRACKETS.test(text), `Objection prose inserts brackets: ${text}`);
  }
  console.log(`PASS [10/${TOTAL}] Zero bracket or broken-punctuation artifacts across ${woven} arbitrary expansions and objection rewrites`);

  const ladder = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  const renderedParagraph = (doc: ApertureDocument) => paragraphRoots(doc).map((id) => renderSpan(doc.spans, id)).join(' ');
  const statementDoc = await towardDensity(baseline, 'statement', ladder);
  const statement = renderedParagraph(statementDoc);
  assertEqual(densityOf(statementDoc), 'statement', 'Collapse must land on the single statement');
  assertEqual(statement.match(SENTENCE_END)?.length, 1, `Single statement must be one sentence: ${statement}`);
  assertOk(statement.split(/\s+/).length <= STATEMENT_WORD_LIMIT, `Single statement exceeds ${STATEMENT_WORD_LIMIT} words: ${statement}`);
  const compactDoc = await towardDensity(baseline, 'compact', ladder);
  const compactSentences = renderedParagraph(compactDoc).match(SENTENCE_END)?.length ?? 0;
  assertOk(compactSentences > 1 && compactSentences <= DIGEST_SENTENCES.compact, `Compact must hold 2-${DIGEST_SENTENCES.compact} sentences`);
  assertOk(paragraphWords(compactDoc).length < baseWords.length, 'Compact must be shorter than the full essay');
  const collapse = alignWords(keyed(initial), paragraphWords(statementDoc), initial.nextId);
  assertAlignment(keyed(initial), paragraphWords(statementDoc), collapse, 'collapse');
  assertOk(collapse.words.some((w) => w.motion === 'staying') && collapse.exiting.length > 0, 'Collapse glides shared words and ghosts the rest');
  const reopened = await towardDensity(statementDoc, 'full', ladder);
  assertDeepEqual(paragraphWords(reopened), baseWords, 'Breathing back open restores the full essay word for word');
  const breathe = alignWords(keyed(collapse), paragraphWords(reopened), collapse.nextId);
  assertAlignment(keyed(collapse), paragraphWords(reopened), breathe, 'breathe open');
  const digestTurn = zoomMove(statementDoc, [wholeSpan(statementDoc, statementDoc.digest!.spanId)], 'expand');
  assertDeepEqual(digestTurn, { kind: 'density', level: 'compact' }, 'Turning the dial on the statement opens the paragraph one stop');
  const expandedDoc2 = await towardDensity(statementDoc, 'expanded', ladder);
  assertEqual(densityOf(expandedDoc2), 'expanded', 'The ladder must reach Expanded');
  assertOk(expandedDoc2.rootIds.every((id) => expandedDoc2.spans[id].anchors.length > 0), 'Expanded unfolds every sentence');
  const expandedText = renderedParagraph(expandedDoc2);
  assertOk(!BRACKETS.test(expandedText) && !BROKEN_PUNCTUATION.test(expandedText), `Expanded paragraph has artifacts: ${expandedText}`);
  const recollapsed = await towardDensity(expandedDoc2, 'statement', ladder);
  assertEqual(Object.keys(recollapsed.spans).length, spanIds.length + 1, 'Collapsing from Expanded leaves no stale expansion spans');
  let unwound: ApertureDocument = recollapsed;
  while (unwound.history.length > 0) unwound = undoDocument(unwound);
  assertEqual(JSON.stringify(unwound), JSON.stringify(baseline), 'Undo across the whole density ladder restores byte-identical state');
  console.log(`PASS [11/${TOTAL}] Paragraph collapses to one ${statement.split(/\s+/).length}-word statement, glides back open through every density, and undoes losslessly`);

  const dialer = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  const direction = 'Name the cost each step adds.';
  for (const id of baseline.rootIds) {
    const asWritten = baseline.spans[id].text;
    const sentence = wholeSpan(baseline, id);
    const unfold = zoomMove(baseline, [sentence], 'expand');
    assertEqual(unfold.kind, 'deepen', `Clockwise on ${id} unfolds a phrase inside it`);
    const unfolded = await applyZoom(baseline, unfold, dialer);
    const unfoldedText = renderSpan(unfolded.spans, id);
    assertOk(unfoldedText.length > asWritten.length, `Clockwise must enrich ${id}`);
    assertOk(!BRACKETS.test(unfoldedText) && !BROKEN_PUNCTUATION.test(unfoldedText), `Unfolding ${id} leaves artifacts: ${unfoldedText}`);
    const grown = alignWords(keyed(initial), paragraphWords(unfolded), initial.nextId);
    assertAlignment(keyed(initial), paragraphWords(unfolded), grown, `unfold ${id}`);
    assertEqual(grown.exiting.length, 0, `Unfolding ${id} keeps every word`);
    const tightened = await applyZoom(unfolded, zoomMove(unfolded, [sentence], 'condense'), dialer);
    assertEqual(renderSpan(tightened.spans, id), asWritten, `Counter-clockwise folds ${id} back as written`);
    const condensed = await applyZoom(tightened, zoomMove(tightened, [sentence], 'condense'), dialer);
    assertEqual(densityOf(condensed), 'compact', `Counter-clockwise past as-written condenses the paragraph from ${id}`);

    const rewrite = await dialer.rewritePremise(baseline, id, direction);
    const ripple = await dialer.proposeRipple(baseline, id, { kind: 'objection', text: direction });
    const directed = applyRipple(baseline, { causeSpanId: id, label: 'direct', dialValue: null, premise: rewrite, proposals: ripple });
    assertOk(rewrite.includes('name the cost each step adds') && !BRACKETS.test(rewrite), `Direction must rewrite ${id} cleanly: ${rewrite}`);
    assertEqual(directed.dials[id].premise, rewrite, `Directing ${id} morphs it in place`);
    assertDeepEqual(
      directed.patches.map((p) => p.targetSpanId).sort(),
      [...computeTransitiveRipple(baseline.edges, id).affectedSpanIds].sort(),
      `Directing ${id} ripples exactly to its dependents`,
    );
    const morphed = paragraphWords(baseline, { [id]: rewrite });
    assertAlignment(keyed(initial), morphed, alignWords(keyed(initial), morphed, initial.nextId), `direct ${id}`);
  }
  console.log(`PASS [12/${TOTAL}] Every sentence, premise or not, unfolds, tightens, condenses the paragraph and takes a custom direction with valid word keys`);

  const flicks: Array<[number, number, string | null]> = [
    [0, 0, null],
    [0, -19, null],
    [13, 14, null],
    [0, -20, 'expand:1'],
    [0, -75, 'expand:1'],
    [0, -76, 'expand:2'],
    [0, 140, 'condense:2'],
    [0, 40, 'condense:1'],
    [30, 0, 'redirect:1'],
    [200, 0, 'redirect:1'],
    [-40, 0, 'fork:1'],
    [-200, 0, 'fork:1'],
    [30, -29, 'redirect:1'],
    [29, -30, 'expand:1'],
  ];
  for (const [dx, dy, expected] of flicks) {
    const action = resolveRadialAction(dx, dy);
    assertEqual(action && `${action.sector}:${action.depth}`, expected, `Flick (${dx}, ${dy})`);
  }
  const compass: RadialSector[] = ['redirect', 'condense', 'fork', 'expand'];
  for (let degrees = 0; degrees < 360; degrees++) {
    if (degrees % 45 === 0 && degrees % 90 !== 0) continue;
    const nearest = compass[Math.round(degrees / 90) % 4];
    let deepest = 0;
    for (let reach = 21; reach <= 161; reach += 4) {
      const radians = (degrees * Math.PI) / 180;
      const action = resolveRadialAction(reach * Math.cos(radians), reach * Math.sin(radians));
      assertEqual(action?.sector, nearest, `${degrees}deg at ${reach}px lands in the nearest cardinal sector`);
      assertOk(action !== null && action.depth >= deepest, `${degrees}deg: dragging outward never dials shallower`);
      deepest = action.depth;
    }
    assertEqual(deepest, nearest === 'expand' || nearest === 'condense' ? 2 : 1, `${degrees}deg outer ring depth`);
  }
  console.log(`PASS [13/${TOTAL}] Radial flicks map North/South/East/West with a deadzone and an outer ring for Expand and Condense only`);

  const researcher = new ReplayTransport(DAG_ARCHITECTURE_RECORDING);
  for (const rootId of baseline.rootIds) {
    const report = await researcher.forkResearch(baseline, rootId);
    const sentences = report.finding.match(SENTENCE_END)?.length ?? 0;
    assertOk(sentences >= 1 && sentences <= 2, `${rootId} side branch must find 1-2 sentences: ${report.finding}`);
    assertOk(!BRACKETS.test(report.finding), `${rootId} side branch finding has brackets: ${report.finding}`);
    assertOk(report.sources.length > 0 && report.transcript.length > 0 && report.tokensKept > 0, `${rootId} side branch must log its work`);
  }
  const statementOnly = await towardDensity(baseline, 'statement', researcher);
  await assertRejects(researcher.forkResearch(statementOnly, statementOnly.digest!.spanId), /No side branch is recorded/);

  const layersPhrase = 'inside-out layering';
  const layersAt = layersText.indexOf(layersPhrase);
  const unfoldedLayers = expandSpanRange(
    baseline,
    'n-layers',
    layersAt,
    layersAt + layersPhrase.length,
    await researcher.expandRange(baseline, 'n-layers', layersAt, layersAt + layersPhrase.length),
  );
  const layersBefore = renderSpan(unfoldedLayers.spans, 'n-layers');
  let board: ForkBoard = {};
  board = launchFork(board, 'n-layers');
  board = launchFork(board, 'n-parallel');
  assertDeepEqual(board, { 'n-layers': 'forking', 'n-parallel': 'forking' }, 'Two side branches run at once');
  assertThrows(() => launchFork(board, 'n-layers'), /already researching n-layers/);
  board = advanceFork(board, 'n-parallel');
  assertDeepEqual(board, { 'n-layers': 'forking', 'n-parallel': 'checking' }, 'Side branches advance independently');
  board = advanceFork(advanceFork(board, 'n-parallel'), 'n-layers');
  assertThrows(() => advanceFork(board, 'n-parallel'), /already folding/);
  const [layersReport, parallelReport] = await Promise.all([
    researcher.forkResearch(unfoldedLayers, 'n-layers'),
    researcher.forkResearch(unfoldedLayers, 'n-parallel'),
  ]);
  let forked = foldSideBranch(unfoldedLayers, parallelReport);
  board = settleFork(board, 'n-parallel');
  forked = foldSideBranch(forked, layersReport);
  board = settleFork(board, 'n-layers');
  assertDeepEqual(board, {}, 'Folding settles every side branch');
  const layersAfter = renderSpan(forked.spans, 'n-layers');
  const parallelAfter = renderSpan(forked.spans, 'n-parallel');
  assertEqual(
    layersAfter,
    `${layersBefore} Hexagonal and onion architectures make the same bet, keeping the domain core free of framework and I/O code so outer adapters can change without touching it.`,
    'The layers finding folds in after the sentence and keeps its unfolded phrase',
  );
  assertEqual(
    parallelAfter,
    `${baseline.spans['n-parallel'].text} Git worktrees give each concurrent task its own checkout over one shared object store, so isolation costs a directory rather than a full clone.`,
    'The concurrency finding folds in after its sentence',
  );
  for (const id of baseline.rootIds.filter((id) => id !== 'n-layers' && id !== 'n-parallel')) {
    assertDeepEqual(forked.spans[id], baseline.spans[id], `Forking leaves ${id} untouched`);
  }
  const forkedParagraph = paragraphRoots(forked).map((id) => renderSpan(forked.spans, id)).join(' ');
  assertOk(!BRACKETS.test(forkedParagraph) && !BROKEN_PUNCTUATION.test(forkedParagraph), `Folded paragraph has artifacts: ${forkedParagraph}`);
  const sideThread = forked.folds.flatMap((fold) => [fold.report.question, ...fold.report.transcript, ...fold.report.sources.map((s) => s.label)]);
  assertDeepEqual(sideThread.filter((line) => forkedParagraph.includes(line)), [], 'Side-branch research stays out of the main paragraph');
  assertEqual(
    forked.folds.reduce((sum, fold) => sum + fold.report.tokensKept, 0),
    14230 + 12955,
    'Each fold records the tokens its side branch kept out of the main context',
  );
  const foldGlide = alignWords(keyed(initial), paragraphWords(forked), initial.nextId);
  assertEqual(foldGlide.exiting.length, 0, 'Folding a finding keeps every word in place');

  const layersFold = forked.folds.find((fold) => fold.report.spanId === 'n-layers')!;
  const revertedFold = revertSideBranch(forked, layersFold.id);
  assertEqual(renderSpan(revertedFold.spans, 'n-layers'), layersBefore, 'Revert fold restores the sentence and its unfolded phrase');
  assertEqual(renderSpan(revertedFold.spans, 'n-parallel'), parallelAfter, 'Reverting one fold leaves the parallel fold in place');
  assertThrows(() => revertSideBranch(revertedFold, layersFold.id), /is reverted, not folded/);
  let unforked: ApertureDocument = revertedFold;
  while (unforked.history.length > 0) unforked = undoDocument(unforked);
  assertEqual(JSON.stringify(unforked), JSON.stringify(baseline), 'Undo across parallel folds and a revert restores byte-identical state');
  console.log(`PASS [14/${TOTAL}] Two parallel side branches fold bracket-free findings into their own sentences, revert one at a time, and undo losslessly`);

  const files = [...ts.sys.readDirectory('src', ['.ts', '.tsx']), ...ts.sys.readDirectory('server', ['.ts'])];
  const commented = files.filter((f) => commentCount(f) > 0);
  assertEqual(commented.length, 0, `Comments found in ${commented.join(', ')}`);
  const isolatedPrototypes = 'src/prototypes/jarvis/';
  const prototypeImporters = files.filter(
    (f) => !f.startsWith(isolatedPrototypes) && /prototypes\/|ProtoPicker|PrototypeShell/.test(ts.sys.readFile(f) ?? ''),
  );
  assertDeepEqual(prototypeImporters, ['src/main.tsx'], 'Only src/main.tsx may import the isolated prototype shell');
  const strayPrototypes = ts.sys.readDirectory('src/prototypes').filter((f) => !f.startsWith(isolatedPrototypes));
  assertDeepEqual(strayPrototypes, [], 'Prototypes live only under src/prototypes/jarvis/');
  console.log(`PASS [15/${TOTAL}] Zero comments across ${files.length} files in src/ and server/, and only src/main.tsx mounts the isolated src/prototypes/jarvis/ shell (tsc and vite build run next)`);

  const bridgeStartedAt = performance.now();
  const [{ startBridge }, { stubProvider }] = await Promise.all([
    serverModule<BridgeModule>('bridge'),
    serverModule<ProvidersModule>('providers'),
  ]);
  const stubBridge = await startBridge(stubProvider(), 0);
  const bracketed: BridgeProvider = {
    name: 'bracketed',
    models: { fast: 'bracketed', deep: 'bracketed' },
    complete: async () => 'A finding (with an aside) the paragraph must never show.',
  };
  const brokenBridge = await startBridge(bracketed, 0);
  try {
    const health = await probeLive(stubBridge.url);
    assertEqual(health?.provider, 'stub', 'GET /health names the stub provider');
    const live = new LiveTransport(stubBridge.url);
    const question = 'Why do causal paragraphs help readers?';
    const generated = await live.generate(question);
    assertEqual(generated.prompt, question, 'The generated document keeps the question as its prompt line');
    assertOk(generated.rootIds.length >= 4 && generated.rootIds.length <= 6, 'POST /generate yields 4 to 6 sentences');
    assertOk(generated.edges.every((e) => generated.rootIds.indexOf(e.from) < generated.rootIds.indexOf(e.to)), 'Generated edges run forward');
    const sentenceTwo = generated.spans['s-2'].text;
    const phraseAt = sentenceTwo.indexOf('premise');
    const expansion = await live.expandRange(generated, 's-2', phraseAt, phraseAt + 'premise'.length);
    assertOk(expansion.startsWith('premise') && !BRACKETS.test(expansion), `POST /expand flows on from the phrase: ${expansion}`);
    const expanded = expandSpanRange(generated, 's-2', phraseAt, phraseAt + 'premise'.length, expansion);
    const deepened = await live.deepenSpan(expanded, 's-1');
    assertOk(deepened && !BRACKETS.test(deepened.expansion), 'deepenSpan unfolds a fresh phrase over POST /expand');
    assertEqual(
      await live.condenseParagraph(generated, 'statement'),
      'One premise picks the evidence, and the conclusion stands or falls with it.',
      'The single statement comes back with the generated paragraph',
    );
    const compact = await live.condenseParagraph(expanded, 'compact');
    assertOk(compact.length > 0 && !BRACKETS.test(compact), 'POST /condense returns a bracket-free digest');
    const objection = 'premises can be revised';
    const proposals = await live.proposeRipple(generated, 's-1', { kind: 'objection', text: objection });
    assertDeepEqual(proposals.map((p) => p.targetSpanId).sort(), ['s-2', 's-3', 's-4'], 'POST /steer rewrites every transitive dependent');
    const premise = await live.rewritePremise(generated, 's-1', objection);
    const steered = applyRipple(generated, { causeSpanId: 's-1', label: 'direct s-1', dialValue: null, premise, proposals });
    const steeredText = steered.rootIds.map((id) => renderSpan(steered.spans, id)).join(' ');
    assertOk(!BRACKETS.test(steeredText), `Steered paragraph stays bracket-free: ${steeredText}`);
    const report = await live.forkResearch(generated, 's-3');
    assertOk(report.tokensKept > 0 && report.sources.length > 0 && report.transcript.length > 0, 'POST /fork returns steps, sources and kept tokens');
    const forked = foldSideBranch(generated, report);
    assertOk(renderSpan(forked.spans, 's-3').endsWith(report.finding), 'The fork finding folds into its sentence');
    assertDeepEqual(
      [
        await bridgeStatus(stubBridge.url, 'generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
        await bridgeStatus(stubBridge.url, 'generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'nope' }),
        await bridgeStatus(stubBridge.url, 'generate', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"prompt":"x"}' }),
        await bridgeStatus(stubBridge.url, 'health', { headers: { origin: 'https://example.com' } }),
        await bridgeStatus(stubBridge.url, 'unknown', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }),
      ],
      [400, 400, 415, 403, 404],
      'The bridge refuses a missing field, broken JSON, a non-JSON body, a foreign origin and an unknown route',
    );
    const broken = new LiveTransport(brokenBridge.url);
    await assertRejects(broken.expandRange(generated, 's-1', 0, 5), /brackets in expansion/);
    await assertRejects(broken.generate(question), /not JSON/);
    await assertRejects(broken.forkResearch(generated, 's-1'), /not JSON/);
  } finally {
    await Promise.all([stubBridge.close(), brokenBridge.close()]);
  }
  const bridgeMs = performance.now() - bridgeStartedAt;
  assertOk(bridgeMs < BRIDGE_BUDGET_MS, `Bridge round trip took ${bridgeMs.toFixed(1)}ms, over ${BRIDGE_BUDGET_MS}ms`);
  console.log(
    `PASS [16/${TOTAL}] Live bridge serves health, generate, expand, condense, steer and fork over loopback, refuses bad input and bracketed LLM prose, in ${bridgeMs.toFixed(1)}ms`,
  );

  const expandNorth = resolveRadialAction(0, -40);
  const deepNorth = resolveRadialAction(0, -100);
  assertDeepEqual([expandNorth, deepNorth], [{ sector: 'expand', depth: 1 }, { sector: 'expand', depth: 2 }], 'North flicks resolve to Clarify and Deep dive');
  const drifted = aimAt(aimAt(RESTING_AIM, expandNorth, 1000), resolveRadialAction(0, -5), 1010);
  assertDeepEqual(releasedAction(drifted, 1010 + 120), { sector: 'expand', depth: 1 }, 'Release 120ms after drifting into the deadzone commits the last sector');
  assertEqual(releasedAction(drifted, 1010 + 121), null, 'Release 121ms after drifting into the deadzone respects the deadzone');
  const outerDrift = aimAt(aimAt(aimAt(RESTING_AIM, deepNorth, 0), null, 40), null, 90);
  assertDeepEqual(releasedAction(outerDrift, 150), { sector: 'expand', depth: 2 }, 'Coyote time keeps the outer ring, measured from leaving it, not from the last idle move');
  assertEqual(releasedAction(aimAt(RESTING_AIM, null, 0), 10), null, 'A dial never aimed commits nothing');
  assertEqual(COYOTE_MS, 120, 'Coyote window is 120ms');
  console.log(`PASS [17/${TOTAL}] Coyote time commits the last sector within 120ms of drifting into the deadzone and drops it after`);

  const seen: Op[][] = [];
  const queue = new OpQueue((ops) => seen.push(ops), manualClock().clock);
  const s1 = [{ spanId: 'n-thesis', start: 0, end: 12 }];
  const older = queue.begin({ kind: 'expand', target: s1 });
  const olderReply = deferred<string>();
  const olderRun = haltOf(queue.run(older, () => olderReply.promise));
  const newer = queue.begin({ kind: 'condense', target: s1 });
  const newerReply = deferred<string>();
  const landed: string[] = [];
  const newerRun = queue.run(newer, () => newerReply.promise).then((value) => landed.push(value));
  const elsewhere = queue.begin({ kind: 'redirect', target: [{ spanId: 'n-layers', start: 0, end: 4 }] });
  const elsewhereRun = queue.run(elsewhere, async () => 'elsewhere').then((value) => landed.push(value));
  assertOk(older.seq < newer.seq && newer.seq < elsewhere.seq, 'opSeq is strictly increasing');
  assertDeepEqual(queue.active().map((op) => op.kind), ['condense', 'redirect'], 'The newer op on the same span supersedes the older one');
  newerReply.resolve('newer');
  await newerRun;
  olderReply.resolve('stale');
  assertEqual(await olderRun, 'superseded', 'A stale reply arriving after the newer one is refused');
  await elsewhereRun;
  assertDeepEqual(landed.sort(), ['elsewhere', 'newer'], 'Only the newer intent and the unrelated span land; the stale reply never does');
  const pending = queue.begin({ kind: 'fork', target: [{ spanId: 'n-goals', start: 0, end: 4 }] });
  let pendingWorked = false;
  queue.begin({ kind: 'generate', target: 'paragraph' });
  assertEqual(
    await haltOf(queue.run(pending, async () => void (pendingWorked = true))),
    'superseded',
    'A paragraph-wide op supersedes queued span ops before they start',
  );
  assertOk(!pendingWorked, 'A superseded op never calls the transport');
  console.log(`PASS [18/${TOTAL}] Linearizability: monotonic opSeq and per-span abort refuse stale replies that land after newer intent`);

  const timed = manualClock();
  const changes: Op[][] = [];
  const guarded = new OpQueue((ops) => changes.push(ops), timed.clock);
  let shown: ApertureDocument = baseline;
  const land = (run: Promise<ApertureDocument>) => haltOf(run.then((next) => void (shown = next)));
  const hanging = () => new Promise<ApertureDocument>(() => {});
  const cancelled = [
    land(guarded.run(guarded.begin({ kind: 'expand', target: s1 }), hanging)),
    land(guarded.run(guarded.begin({ kind: 'fork', target: [{ spanId: 'n-layers', start: 0, end: 4 }] }), hanging)),
  ];
  assertEqual(guarded.cancel().length, 2, 'Esc halts every in-flight op at once');
  assertDeepEqual(await Promise.all(cancelled), ['cancelled', 'cancelled'], 'Cancelled ops settle immediately instead of waiting on the bridge');
  const failing = guarded.begin({ kind: 'condense', target: s1 });
  const failed = await land(guarded.run(failing, async () => Promise.reject(new LiveBridgeError('bridge down'))));
  assertOk(failed instanceof LiveBridgeError, 'A bridge error surfaces as LiveBridgeError so the UI offers Switch to Demo');
  const slow = land(guarded.run(guarded.begin({ kind: 'redirect', target: s1 }), hanging));
  timed.advance(LIVE_TIMEOUT_MS - 1);
  assertEqual(guarded.active().length, 1, 'An op is still live 1ms before the 25s liveness timeout');
  timed.advance(1);
  assertEqual(guarded.active().length, 0, 'The 25s liveness timeout releases the op');
  assertEqual(await slow, 'timeout', 'The hard 25s timeout halts a hanging op');
  assertOk(shown === baseline, 'Cancel, error and timeout leave the exact prior document');
  assertDeepEqual(changes.at(-1), [], 'No pending flag is left behind after cancel, error and timeout');
  console.log(`PASS [19/${TOTAL}] Deadlock freedom and graceful degradation: Esc, a bridge error and the 25s timeout roll back cleanly`);

  const dagPhrase = 'causal DAG';
  const dagAt = thesisText.indexOf(dagPhrase);
  const expandedThesis = expandSpanRange(baseline, 'n-thesis', dagAt, dagAt + dagPhrase.length, await transport.expandRange(baseline, 'n-thesis', dagAt, dagAt + dagPhrase.length));
  assertOk(requireChange(baseline, expandedThesis, 'expand') === expandedThesis, 'A real expansion passes the guard');
  assertDeepEqual(
    [
      vacuous(() => requireChange(baseline, baseline, 'identity')),
      vacuous(() => requireChange(baseline, expandSpanRange(baseline, 'n-thesis', dagAt, dagAt + dagPhrase.length, dagPhrase), 'echoed expansion')),
      vacuous(() => requireChange(baseline, condenseSpanRange(baseline, 'n-thesis', 0, thesisText.length), 'condense of unexpanded text')),
    ],
    [true, true, true],
    'The guard rejects an identical document, an expansion that echoes its phrase and a condense with nothing to fold',
  );
  const rippled = applyRipple(baseline, { causeSpanId: 'n-layers', label: 'scrub', dialValue: 1, proposals: dialProposals });
  assertOk(!vacuous(() => requireChange(baseline, rippled, 'steer')), 'A steer that proposes rewrites passes the guard');
  assertOk(vacuous(() => requireChange(rippled, rippled, 'steer again')), 'Re-applying the same steer is rejected');
  console.log(`PASS [20/${TOTAL}] Non-vacuous guard rejects empty and no-op mutations and passes real expansions and steers`);

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(`ALL ${TOTAL} CHECKS PASSED in ${elapsedMs}ms`);
}

await main();
