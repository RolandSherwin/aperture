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
import { alignWords, splitWords, type KeyedWord, type WordAlignment } from '../src/core/wordTokens.ts';
import { densityOf, DIGEST_SENTENCES, paragraphRoots, STATEMENT_WORD_LIMIT } from '../src/core/density.ts';
import { applyZoom, towardDensity, wholeSpan, zoomMove } from '../src/ui/zoom.ts';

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
const TOTAL = 13;
const SENTENCE_END = /[.!?](?=\s|$)/g;

function assertForbidsBrackets(prompt: LlmPrompt, label: string): void {
  assertOk(/never insert parenthetical asides/i.test(prompt.system), `${label} must forbid parenthetical asides`);
  assertOk(prompt.system.includes('( )') && prompt.system.includes('[ ]'), `${label} must name the forbidden bracket characters`);
  assertOk(/never append a definition/i.test(prompt.system), `${label} must forbid appending a definition`);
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

  const files = ts.sys.readDirectory('src', ['.ts', '.tsx']);
  const commented = files.filter((f) => commentCount(f) > 0);
  assertEqual(commented.length, 0, `Comments found in ${commented.join(', ')}`);
  const pickerLeftovers = files.filter((f) => /prototypes\/|ProtoPicker|PrototypeShell/.test(ts.sys.readFile(f) ?? ''));
  assertOk(!ts.sys.directoryExists('src/prototypes'), 'src/prototypes must be gone');
  assertDeepEqual(pickerLeftovers, [], 'No file may import the prototype picker');
  console.log(`PASS [13/${TOTAL}] Zero comments and zero prototype picker imports across ${files.length} files in src/ (tsc and vite build run next)`);

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(`ALL ${TOTAL} CHECKS PASSED in ${elapsedMs}ms`);
}

await main();
