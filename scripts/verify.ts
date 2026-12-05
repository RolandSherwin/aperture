import ts from 'typescript';
import { LIVE_TIMEOUT_MS, OpHalted, OpQueue, requireChange, VacuousMutation, type Op, type OpClock, type OpHalt } from '../src/core/opQueue.ts';
import { createPlan, PlanError, planTexts, sentencesOf, undoPlan, type LivingPlan, type PlanRefusal } from '../src/core/plan.ts';
import { buildCondensePrompt, buildExpandPrompt, buildReconcilePrompt, type PlanParagraph } from '../src/core/prompts.ts';
import { reconcilePlan } from '../src/core/reconcile.ts';
import { alignWords, splitWords, type KeyedWord } from '../src/core/wordTokens.ts';
import { wholePlanZoom, zoomParagraphs, type ZoomDirection, type ZoomStep } from '../src/core/zoom.ts';
import { COLLAB_RECORDING, createCollabPlan } from '../src/data/collabPlan.ts';
import { LIVE_API, LiveBridgeError, LiveTransport, probeLive, type LiveRoute, type LiveTier } from '../src/transport/live.ts';
import { ReplayTransport } from '../src/transport/replay.ts';
import { TransportGap } from '../src/transport/types.ts';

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

function refusal(fn: () => unknown): PlanRefusal | 'none' | unknown {
  try {
    fn();
    return 'none';
  } catch (error) {
    return error instanceof PlanError ? error.reason : error;
  }
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
    return 'resolved';
  } catch (error) {
    return error;
  }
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

const BRACKETS = /[()[\]{}]/;
const TOTAL = 14;
const BRIDGE_BUDGET_MS = 100;
const WARM_DEADLINE_MS = 3000;
const NEVER = new AbortController().signal;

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

interface BridgeProvider {
  name: string;
  models: Record<LiveTier, string>;
  complete(systemPrompt: string, userPrompt: string, opts: { tier: LiveTier; task: LiveRoute }): Promise<string>;
  close(): void;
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
  cachedProvider(inner: BridgeProvider, capacity?: number): BridgeProvider;
  claudeCliProvider(binary?: string): BridgeProvider;
  WARM_SYSTEM_PROMPT: string;
}

interface NodeHost {
  mkdtempSync(prefix: string): string;
  writeFileSync(path: string, text: string): void;
  chmodSync(path: string, mode: number): void;
  rmSync(path: string, options: { recursive: true; force: true }): void;
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  tmpdir(): string;
  join(...parts: string[]): string;
}

async function nodeHost(): Promise<NodeHost> {
  const load = (name: string) => import(name) as Promise<Record<string, unknown>>;
  const [fs, os, path] = await Promise.all([load('node:fs'), load('node:os'), load('node:path')]);
  return { ...fs, ...os, ...path } as unknown as NodeHost;
}

function serverModule<T>(name: string): Promise<T> {
  return import(new URL(`../server/${name}.ts`, import.meta.url).href) as Promise<T>;
}

async function bridgeStatus(base: string, path: string, init: RequestInit): Promise<number> {
  const response = await fetch(`${base}${LIVE_API}/${path}`, init);
  await response.body?.cancel();
  return response.status;
}

function post(body: unknown): RequestInit {
  return { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

function fixedProvider(reply: string): BridgeProvider {
  return { name: 'fixed', models: { fast: 'fixed', deep: 'fixed' }, close: () => {}, complete: async () => reply };
}

function wire(plan: LivingPlan): PlanParagraph[] {
  return plan.paragraphs.map(({ id, text }) => ({ id, text }));
}

const FAKE_CLAUDE = `#!/usr/bin/env node
const bootedAt = Date.now();
require('node:fs').appendFileSync(require('node:path').join(__dirname, 'booted.log'), bootedAt + '\\n');
const emit = (event) => process.stdout.write(JSON.stringify(event) + '\\n');
emit({ type: 'system', subtype: 'init', model: 'fake' });
let pending = '';
process.stdin.setEncoding('utf8').on('data', (chunk) => {
  pending += chunk;
  const newline = pending.indexOf('\\n');
  if (newline < 0) return;
  const message = JSON.parse(pending.slice(0, newline));
  const content = message.message.content;
  emit({ type: 'stream_event', event: { type: 'message_start' } });
  if (content.includes('FAIL')) {
    emit({ type: 'result', subtype: 'error_during_execution', is_error: true, result: 'fake refused' });
  } else {
    emit({ type: 'result', subtype: 'success', is_error: false, result: JSON.stringify({ argv: process.argv.slice(2), content, bootedAt, askedAt: Date.now() }) });
  }
});
setInterval(() => {}, 1 << 30);
`;

interface FakeReply {
  argv: string[];
  content: string;
  bootedAt: number;
  askedAt: number;
}

function flagValue(argv: string[], flag: string): string | undefined {
  const at = argv.indexOf(flag);
  return at < 0 ? undefined : argv[at + 1];
}

async function bootsLogged({ existsSync, join, readFileSync }: NodeHost, dir: string, count: number): Promise<void> {
  const log = join(dir, 'booted.log');
  const deadline = Date.now() + WARM_DEADLINE_MS;
  const booted = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').length : 0);
  while (booted() < count) {
    if (Date.now() > deadline) throw new Error(`Only ${booted()} of ${count} claude standbys booted within ${WARM_DEADLINE_MS}ms`);
    await new Promise((resolve) => setTimeout(resolve, 2));
  }
}

async function withDeadline<T>(promise: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not resolve within ${WARM_DEADLINE_MS}ms`)), WARM_DEADLINE_MS);
  });
  try {
    return await Promise.race([promise, late]);
  } finally {
    clearTimeout(timer);
  }
}

const startedAt = performance.now();

async function main(): Promise<void> {
  const origin = createCollabPlan();
  const replay = new ReplayTransport(COLLAB_RECORDING, 0);
  const zoomed = async (plan: LivingPlan, step: ZoomStep, direction: ZoomDirection) =>
    zoomParagraphs(plan, step.targetIds, direction, await replay.zoom(plan, step, direction, NEVER));
  const ids = origin.paragraphs.map((paragraph) => paragraph.id);

  assertDeepEqual(ids, ['p-1', 'p-2', 'p-3', 'p-4'], 'The default plan is four paragraphs with stable ids');
  for (const paragraph of origin.paragraphs) {
    assertOk(sentencesOf(paragraph.text).length >= 3, `${paragraph.id} is a real paragraph, not one line`);
    assertOk(!BRACKETS.test(paragraph.text), `${paragraph.id} is bracket-free`);
  }
  for (const ladder of COLLAB_RECORDING.ladders) {
    assertEqual(sentencesOf(ladder.brief).length, 1, 'Every brief is one sentence');
    assertOk(ladder.deep.length > ladder.full.length * 1.6, 'Every deep take adds real depth');
    assertOk(!BRACKETS.test(ladder.brief + ladder.deep), 'Recorded takes are bracket-free');
  }
  assertEqual(refusal(() => createPlan({ id: 'x', prompt: 'x', paragraphs: [] })), 'empty-plan', 'An empty plan is refused');
  assertEqual(refusal(() => createPlan({ id: 'x', prompt: 'x', paragraphs: ['ok', '  '] })), 'empty-text', 'A blank paragraph is refused');
  console.log(`PASS [1/${TOTAL}] The default living plan is four bracket-free multi-sentence paragraphs with ids p-1..p-4`);

  const deeper = await zoomed(origin, { targetIds: ['p-2'], scope: 'paragraphs' }, 'in');
  assertEqual(deeper.paragraphs[1].text, COLLAB_RECORDING.ladders[1].deep, 'Zoom in on p-2 lands its deep take');
  assertDeepEqual(deeper.paragraphs[1].history, [COLLAB_RECORDING.ladders[1].full], 'The paragraph remembers its previous text');
  assertOk(deeper.paragraphs[0] === origin.paragraphs[0] && deeper.paragraphs[2] === origin.paragraphs[2], 'Untargeted paragraphs are untouched');
  const both = await zoomed(origin, { targetIds: ['p-1', 'p-3'], scope: 'paragraphs' }, 'out');
  assertDeepEqual(
    planTexts(both),
    [COLLAB_RECORDING.ladders[0].brief, origin.paragraphs[1].text, COLLAB_RECORDING.ladders[2].brief, origin.paragraphs[3].text],
    'Zoom out on two non-adjacent paragraphs distills both in place',
  );
  assertEqual(await rejection(replay.zoom(deeper, { targetIds: ['p-2'], scope: 'paragraphs' }, 'in', NEVER)) instanceof TransportGap, true, 'Demo refuses to invent a take past its deepest');
  assertEqual(refusal(() => zoomParagraphs(origin, ['p-1'], 'out', [origin.paragraphs[0].text + ' More.'])), 'wrong-direction', 'Zoom out that grows the text is refused');
  assertEqual(refusal(() => zoomParagraphs(origin, ['p-1'], 'in', ['Short.'])), 'wrong-direction', 'Zoom in that shrinks the text is refused');
  assertEqual(refusal(() => zoomParagraphs(origin, ['p-1', 'p-3'], 'out', ['One.'])), 'scattered-targets', 'Reshaping non-adjacent paragraphs into one is refused');
  assertEqual(refusal(() => zoomParagraphs(origin, ['p-9'], 'in', ['x'])), 'unknown-paragraph', 'An unknown paragraph is refused');
  assertEqual(refusal(() => zoomParagraphs(origin, [], 'in', ['x'])), 'empty-selection', 'An empty selection is refused');
  console.log(`PASS [2/${TOTAL}] Paragraph zoom in and out lands in place, keeps ids and history, and refuses wrong-direction, scattered and unknown targets`);

  const wholeOut = wholePlanZoom(origin, 'out');
  assertDeepEqual(wholeOut, { targetIds: ids, scope: 'paragraphs' }, 'The first whole-plan zoom out distills every paragraph');
  const briefs = await zoomed(origin, wholeOut!, 'out');
  assertOk(briefs.paragraphs.every((paragraph) => sentencesOf(paragraph.text).length === 1), 'Every paragraph is now one sentence');
  const toOne = wholePlanZoom(briefs, 'out');
  assertDeepEqual(toOne, { targetIds: ids, scope: 'plan' }, 'Once every paragraph is one sentence, zoom out targets the whole plan');
  const statement = await zoomed(briefs, toOne!, 'out');
  assertEqual(statement.paragraphs.length, 1, 'The whole plan collapses to one paragraph');
  assertEqual(sentencesOf(statement.paragraphs[0].text).length, 1, 'The whole plan reads as one crisp sentence');
  assertEqual(wholePlanZoom(statement, 'out'), null, 'Zoom out stops at one sentence');
  const reopened = await zoomed(statement, wholePlanZoom(statement, 'in')!, 'in');
  assertDeepEqual(planTexts(reopened), planTexts(briefs), 'Zoom in from the sentence breathes the plan back into four paragraphs');
  assertEqual(reopened.paragraphs[0].id, 'p-1', 'The first paragraph keeps its id through the round trip');
  assertEqual(new Set(reopened.paragraphs.map((p) => p.id)).size, 4, 'Reopened paragraphs get unique ids');
  const full = await zoomed(reopened, wholePlanZoom(reopened, 'in')!, 'in');
  assertDeepEqual(planTexts(full), planTexts(origin), 'One more zoom in restores the full plan');
  console.log(`PASS [3/${TOTAL}] Whole plan zooms out to one ${statement.paragraphs[0].text.split(/\s+/).length}-word sentence and back in to the full four paragraphs`);

  const thought = 'We cannot run our own WebSocket servers; use a managed realtime service';
  const reply = await replay.reconcile(origin, { selectedIds: ['p-2'], highlight: 'stateless relay tier written in Go', thought }, NEVER);
  const reconciled = reconcilePlan(origin, ['p-2'], thought, reply.updates);
  assertDeepEqual(reconciled.changedIds, ['p-2', 'p-3', 'p-4'], 'Reconcile updates the selection and every downstream paragraph that must follow');
  assertOk(reconciled.plan.paragraphs[0] === origin.paragraphs[0], 'A paragraph that still holds is untouched');
  assertOk(planTexts(reconciled.plan).slice(1).every((text) => !/Go,/.test(text) && !BRACKETS.test(text)), 'No reconciled paragraph keeps the rejected Go relay');
  assertEqual(reconciled.plan.history.length, 1, 'A whole-plan reconcile is one undo step');
  assertEqual(refusal(() => reconcilePlan(origin, ['p-2'], '  ', reply.updates)), 'empty-thought', 'An empty thought is refused');
  assertEqual(refusal(() => reconcilePlan(origin, ['p-2'], thought, { 'p-7': 'x' })), 'unknown-paragraph', 'An update to an invented paragraph is refused');
  assertEqual(refusal(() => reconcilePlan(origin, [], thought, {})), 'empty-selection', 'Reconcile needs a selection');
  const echoed = reconcilePlan(origin, ['p-1'], thought, { 'p-1': origin.paragraphs[0].text });
  assertOk(echoed.plan === origin && echoed.changedIds.length === 0, 'An echoed update changes nothing and commits nothing');
  assertOk(vacuous(() => requireChange(origin, echoed.plan, 'reconcile')), 'The guard refuses the echoed reconcile');
  assertOk((await rejection(replay.reconcile(origin, { selectedIds: ['p-1'], highlight: 'x', thought: 'make it purple' }, NEVER))) instanceof TransportGap, 'Demo says so when it has no recording for a thought');
  console.log(`PASS [4/${TOTAL}] Select-and-reconcile rewrites the selection and the paragraphs downstream of it, returns changedIds, and refuses empty, invented or echoed updates`);

  const steps: LivingPlan[] = [origin];
  steps.push(await zoomed(steps.at(-1)!, { targetIds: ['p-1'], scope: 'paragraphs' }, 'in'));
  steps.push(await zoomed(steps.at(-1)!, wholePlanZoom(steps.at(-1)!, 'out')!, 'out'));
  steps.push(reconcilePlan(steps.at(-1)!, ['p-2'], thought, reply.updates).plan);
  let rewound = steps.at(-1)!;
  for (let k = steps.length - 2; k >= 0; k--) {
    rewound = undoPlan(rewound);
    assertOk(rewound.paragraphs === steps[k].paragraphs, `Undo step ${steps.length - 1 - k} restores the exact earlier paragraphs`);
  }
  assertOk(undoPlan(rewound) === rewound, 'Undo at the origin is a no-op');
  assertEqual(rewound.history.length, 0, 'Undo unwinds every snapshot');
  console.log(`PASS [5/${TOTAL}] Multi-step undo through paragraph zoom, whole-plan zoom and reconcile restores each earlier plan by reference`);

  const expand = buildExpandPrompt({ plan: wire(origin), targetIds: ['p-2', 'p-4'], scope: 'paragraphs' });
  for (const demand of [/mechanism/i, /trade-off/i, /specific, realistic example/i, /never swap in synonyms/i, /never use parentheses, brackets or braces/i]) {
    assertOk(demand.test(expand.system), `The expand prompt demands ${demand}`);
  }
  assertOk(expand.user.includes(`p-2: ${origin.paragraphs[1].text}`) && expand.user.includes('in this order: p-2, p-4'), 'The expand prompt carries the numbered plan and target order');
  const condense = buildCondensePrompt({ plan: wire(origin), targetIds: ['p-3'], scope: 'paragraphs' });
  const condensePlan = buildCondensePrompt({ plan: wire(origin), targetIds: ids, scope: 'plan' });
  assertOk(/ruthlessly/i.test(condense.system) && /lossless/i.test(condense.system), 'The condense prompt demands ruthless lossless distillation');
  assertOk(/exactly one crisp sentence/i.test(condensePlan.system) && condensePlan.user.includes('Return exactly 1 paragraph'), 'Whole-plan condense asks for exactly one sentence');
  const reconcile = buildReconcilePrompt({ plan: wire(origin), selectedIds: ['p-2'], highlight: 'Go relay', thought });
  assertOk(reconcile.system.includes('{"updates": {"<paragraphId>": "<new paragraph text>"}, "summary"'), 'The reconcile prompt fixes the strict JSON shape');
  assertOk(/every other paragraph, earlier and later/i.test(reconcile.system), 'The reconcile prompt reaches past the selection');
  assertOk(['p-4: ', 'Selected paragraphs: p-2', 'Highlighted text: Go relay', `Thought: ${thought}`].every((part) => reconcile.user.includes(part)), 'The reconcile prompt carries plan, selection, highlight and thought');
  console.log(`PASS [6/${TOTAL}] Expand, condense and reconcile prompts demand depth, lossless distillation and strict whole-plan JSON`);

  const wordsOf = (plan: LivingPlan) => splitWords(planTexts(plan).join(' ')).filter((p) => p.kind === 'word').map((p) => p.text);
  const first = alignWords([], wordsOf(origin), 0);
  const before: KeyedWord[] = first.words.map(({ key, text }) => ({ key, text }));
  const after = alignWords(before, wordsOf(reconciled.plan), first.nextId);
  const survivors = after.words.filter((w) => w.motion === 'staying');
  const firstParagraphWords = splitWords(origin.paragraphs[0].text).filter((p) => p.kind === 'word').length;
  assertDeepEqual(survivors.slice(0, firstParagraphWords).map((w) => w.key), before.slice(0, firstParagraphWords).map((w) => w.key), 'Every word of the untouched paragraph keeps its FLIP key');
  assertOk(after.words.some((w) => w.motion === 'entering') && after.exiting.length > 0, 'Reconciled words enter and replaced words exit');
  assertEqual(new Set(after.words.map((w) => w.key)).size, after.words.length, 'FLIP keys stay unique across paragraphs');
  console.log(`PASS [7/${TOTAL}] Word-level FLIP keys survive a whole-plan reconcile across paragraph boundaries`);

  const seen: Op[][] = [];
  const queue = new OpQueue((ops) => seen.push(ops), manualClock().clock);
  const older = queue.begin({ kind: 'zoom-in', target: ['p-1'] });
  const olderReply = deferred<string>();
  const olderRun = haltOf(queue.run(older, () => olderReply.promise));
  const newer = queue.begin({ kind: 'zoom-out', target: ['p-1'] });
  const newerReply = deferred<string>();
  const landed: string[] = [];
  const newerRun = queue.run(newer, () => newerReply.promise).then((value) => landed.push(value));
  const elsewhere = queue.begin({ kind: 'zoom-in', target: ['p-3'] });
  const elsewhereRun = queue.run(elsewhere, async () => 'elsewhere').then((value) => landed.push(value));
  assertOk(older.seq < newer.seq && newer.seq < elsewhere.seq, 'opSeq is strictly increasing');
  assertDeepEqual(queue.active().map((op) => op.kind), ['zoom-out', 'zoom-in'], 'The newer op on the same paragraph supersedes the older one');
  newerReply.resolve('newer');
  await newerRun;
  olderReply.resolve('stale');
  assertEqual(await olderRun, 'superseded', 'A stale reply arriving after the newer one is refused');
  await elsewhereRun;
  assertDeepEqual(landed.sort(), ['elsewhere', 'newer'], 'Only the newer intent and the unrelated paragraph land');
  const pending = queue.begin({ kind: 'zoom-in', target: ['p-4'] });
  let pendingWorked = false;
  queue.begin({ kind: 'reconcile', target: 'plan', focus: ['p-2'] });
  assertEqual(await haltOf(queue.run(pending, async () => void (pendingWorked = true))), 'superseded', 'A whole-plan reconcile supersedes queued paragraph ops');
  assertOk(!pendingWorked, 'A superseded op never calls the transport');
  console.log(`PASS [8/${TOTAL}] Linearizability: monotonic opSeq and per-paragraph abort refuse stale replies; reconcile supersedes the whole plan`);

  const timed = manualClock();
  const changes: Op[][] = [];
  const guarded = new OpQueue((ops) => changes.push(ops), timed.clock);
  let shown: LivingPlan = origin;
  const land = (run: Promise<LivingPlan>) => haltOf(run.then((next) => void (shown = next)));
  const hanging = () => new Promise<LivingPlan>(() => {});
  const cancelled = [
    land(guarded.run(guarded.begin({ kind: 'zoom-in', target: ['p-1'] }), hanging)),
    land(guarded.run(guarded.begin({ kind: 'zoom-out', target: ['p-2'] }), hanging)),
  ];
  assertEqual(guarded.cancel().length, 2, 'Esc halts every in-flight op at once');
  assertDeepEqual(await Promise.all(cancelled), ['cancelled', 'cancelled'], 'Cancelled ops settle immediately instead of waiting on the bridge');
  const failed = await land(guarded.run(guarded.begin({ kind: 'reconcile', target: 'plan' }), async () => Promise.reject(new LiveBridgeError('bridge down'))));
  assertOk(failed instanceof LiveBridgeError, 'A bridge error surfaces as LiveBridgeError so the UI offers Switch to Demo');
  const slow = land(guarded.run(guarded.begin({ kind: 'reconcile', target: 'plan' }), hanging));
  timed.advance(LIVE_TIMEOUT_MS - 1);
  assertEqual(guarded.active().length, 1, 'An op is still live 1ms before the 25s timeout');
  timed.advance(1);
  assertEqual(await slow, 'timeout', 'The hard 25s timeout halts a hanging op');
  assertOk(shown === origin, 'Cancel, error and timeout leave the exact prior plan');
  assertDeepEqual(changes.at(-1), [], 'No pending op is left behind');
  console.log(`PASS [9/${TOTAL}] Deadlock freedom: Esc, a bridge error and the 25s timeout leave the plan exactly as it was`);

  assertOk(requireChange(origin, deeper, 'zoom') === deeper, 'A real zoom passes the guard');
  assertDeepEqual(
    [vacuous(() => requireChange(origin, origin, 'identity')), vacuous(() => requireChange(origin, undoPlan(deeper), 'undone'))],
    [true, true],
    'The guard refuses an identical plan and one whose text is unchanged',
  );
  console.log(`PASS [10/${TOTAL}] Non-vacuous guard refuses no-op mutations and passes real ones`);

  const files = [...ts.sys.readDirectory('src', ['.ts', '.tsx']), ...ts.sys.readDirectory('server', ['.ts'])];
  const commented = files.filter((f) => commentCount(f) > 0);
  assertEqual(commented.length, 0, `Comments found in ${commented.join(', ')}`);
  console.log(`PASS [11/${TOTAL}] Zero comments across ${files.length} files in src/ and server/ (tsc and vite build run next)`);

  const [{ startBridge }, providers] = await Promise.all([serverModule<BridgeModule>('bridge'), serverModule<ProvidersModule>('providers')]);
  const bridgeStartedAt = performance.now();
  const stubBridge = await startBridge(providers.stubProvider(), 0);
  const bracketBridge = await startBridge(fixedProvider('{"paragraphs": ["A plan (with an aside)."]}'), 0);
  const inventedBridge = await startBridge(fixedProvider('{"updates": {"p-9": "Invented."}, "summary": "Invented."}'), 0);
  try {
    const health = await probeLive(stubBridge.url);
    assertEqual(health?.provider, 'stub', 'GET /health names the stub provider');
    const live = new LiveTransport(stubBridge.url);
    const generated = await live.generate('Plan a pilot', NEVER);
    assertEqual(generated.paragraphs.length, 4, 'POST /generate yields a four-paragraph plan');
    const liveDeeper = zoomParagraphs(generated, ['p-2'], 'in', await live.zoom(generated, { targetIds: ['p-2'], scope: 'paragraphs' }, 'in', NEVER));
    assertOk(liveDeeper.paragraphs[1].text.length > generated.paragraphs[1].text.length, 'POST /expand deepens the targeted paragraph');
    const liveBriefs = zoomParagraphs(generated, ids, 'out', await live.zoom(generated, wholePlanZoom(generated, 'out')!, 'out', NEVER));
    const liveOne = await live.zoom(liveBriefs, wholePlanZoom(liveBriefs, 'out')!, 'out', NEVER);
    assertEqual(liveOne.length, 1, 'POST /condense with plan scope returns one sentence');
    const liveReply = await live.reconcile(generated, { selectedIds: ['p-2'], highlight: 'tools', thought: 'it must run offline' }, NEVER);
    const liveReconciled = reconcilePlan(generated, ['p-2'], 'it must run offline', liveReply.updates);
    assertDeepEqual(liveReconciled.changedIds, ['p-2', 'p-3'], 'POST /reconcile updates the selection and the paragraph downstream of it');
    assertOk(liveReply.summary.length > 0, 'POST /reconcile returns a summary line');
    const plan = wire(generated);
    assertDeepEqual(
      [
        await bridgeStatus(stubBridge.url, 'generate', post({})),
        await bridgeStatus(stubBridge.url, 'generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'nope' }),
        await bridgeStatus(stubBridge.url, 'generate', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{"prompt":"x"}' }),
        await bridgeStatus(stubBridge.url, 'health', { headers: { origin: 'https://example.com' } }),
        await bridgeStatus(stubBridge.url, 'unknown', post({})),
        await bridgeStatus(stubBridge.url, 'expand', post({ plan, targetIds: ['p-9'], scope: 'paragraphs' })),
        await bridgeStatus(stubBridge.url, 'condense', post({ plan, targetIds: ['p-1'], scope: 'everything' })),
        await bridgeStatus(stubBridge.url, 'reconcile', post({ plan, selectedIds: ['p-1'], highlight: 'x', thought: ' ' })),
        await bridgeStatus(bracketBridge.url, 'expand', post({ plan, targetIds: ['p-1'], scope: 'paragraphs' })),
        await bridgeStatus(stubBridge.url, 'expand', post({ plan: [...plan, plan[0]], targetIds: ['p-1'], scope: 'paragraphs' })),
        await bridgeStatus(bracketBridge.url, 'expand', post({ plan, targetIds: ['p-1', 'p-2'], scope: 'paragraphs' })),
        await bridgeStatus(inventedBridge.url, 'reconcile', post({ plan, selectedIds: ['p-1'], highlight: 'x', thought: 'y' })),
      ],
      [400, 400, 415, 403, 404, 400, 400, 400, 502, 400, 502, 502],
      'The bridge refuses bad input, foreign origins, unknown routes, bracketed prose, a wrong paragraph count and invented ids',
    );
  } finally {
    await Promise.all([stubBridge.close(), bracketBridge.close(), inventedBridge.close()]);
  }
  const bridgeMs = performance.now() - bridgeStartedAt;
  assertOk(bridgeMs < BRIDGE_BUDGET_MS, `Bridge round trips took ${bridgeMs.toFixed(1)}ms, over ${BRIDGE_BUDGET_MS}ms`);
  console.log(`PASS [12/${TOTAL}] Bridge serves health, generate, expand, condense and reconcile over loopback and refuses bad input and bad LLM replies, in ${bridgeMs.toFixed(1)}ms`);

  let calls = 0;
  const counting: BridgeProvider = {
    name: 'counting',
    models: { fast: 'c', deep: 'c' },
    close: () => {},
    complete: async (_system, user) => {
      calls += 1;
      if (user === 'fail') throw new Error('flaky');
      return `reply ${calls}`;
    },
  };
  const cached = providers.cachedProvider(counting, 2);
  const fast = { tier: 'fast', task: 'expand' } as const;
  const a1 = await cached.complete('s', 'a', fast);
  const a2 = await cached.complete('s', 'a', fast);
  assertDeepEqual([a1, a2, calls], ['reply 1', 'reply 1', 1], 'A repeated call is served from the cache');
  await cached.complete('s', 'a', { tier: 'deep', task: 'expand' });
  assertEqual(calls, 2, 'The cache key includes the tier');
  calls = 0;
  const lru = providers.cachedProvider(counting, 2);
  for (const user of ['x', 'y', 'x', 'z', 'x', 'y']) await lru.complete('s', user, fast);
  assertEqual(calls, 4, 'Touching x keeps it, so z evicts the least recently used y, not the oldest x');
  await rejection(lru.complete('s', 'fail', fast));
  await rejection(lru.complete('s', 'fail', fast));
  assertEqual(calls, 6, 'A failed call is never cached');
  console.log(`PASS [13/${TOTAL}] The content-addressed LRU cache serves repeats, keys on tier and prompt, evicts LRU and never caches failures`);

  const host = await nodeHost();
  const { mkdtempSync, writeFileSync, chmodSync, rmSync, tmpdir, join } = host;
  const fakeDir = mkdtempSync(join(tmpdir(), 'aperture-verify-'));
  const fakeClaude = join(fakeDir, 'claude');
  writeFileSync(fakeClaude, FAKE_CLAUDE);
  chmodSync(fakeClaude, 0o755);
  const claude = providers.claudeCliProvider(fakeClaude);
  try {
    await bootsLogged(host, fakeDir, 1);
    const firstAskedAt = Date.now();
    const warm = JSON.parse(await withDeadline(claude.complete('SYSTEM RULES', 'USER MATERIAL', { tier: 'fast', task: 'reconcile' }), 'A fast call')) as FakeReply;
    assertOk(warm.bootedAt <= firstAskedAt, 'The fast call lands on a process that booted before it was asked');
    for (const [flag, value] of [['--model', 'haiku'], ['--input-format', 'stream-json'], ['--output-format', 'stream-json'], ['--setting-sources', 'local'], ['--effort', 'low'], ['--system-prompt', providers.WARM_SYSTEM_PROMPT]]) {
      assertEqual(flagValue(warm.argv, flag), value, `The warm standby runs with ${flag} ${value}`);
    }
    assertOk(['--verbose', '--include-partial-messages', '--disable-slash-commands', '--no-session-persistence'].every((flag) => warm.argv.includes(flag)), 'The warm standby runs with the fast-path flags');
    assertEqual(warm.content, 'SYSTEM RULES\n\nUSER MATERIAL', 'The task rules and material travel in the one stream-json message');
    await bootsLogged(host, fakeDir, 2);
    const secondAskedAt = Date.now();
    const replenished = JSON.parse(await withDeadline(claude.complete('S', 'U2', { tier: 'fast', task: 'expand' }), 'A second fast call')) as FakeReply;
    assertOk(replenished.bootedAt <= secondAskedAt, 'The standby is replenished in the background before the next call');
    const deepReply = JSON.parse(await withDeadline(claude.complete('DEEP SYSTEM', 'Q', { tier: 'deep', task: 'generate' }), 'A deep call')) as FakeReply;
    assertDeepEqual([flagValue(deepReply.argv, '--model'), flagValue(deepReply.argv, '--system-prompt'), deepReply.argv.includes('--effort')], ['sonnet', 'DEEP SYSTEM', false], 'Deep calls run sonnet with their own system prompt');
    const failure = await rejection(withDeadline(claude.complete('S', 'FAIL', { tier: 'fast', task: 'expand' }), 'A failing call'));
    assertOk(failure instanceof Error && /fake refused/.test(failure.message), 'An error result line rejects with its message');
  } finally {
    claude.close();
    rmSync(fakeDir, { recursive: true, force: true });
  }
  console.log(`PASS [14/${TOTAL}] claude -p resolves on the stream-json result line from a pre-warmed haiku standby that never has to exit`);

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(`ALL ${TOTAL} CHECKS PASSED in ${elapsedMs}ms`);
}

await main();
