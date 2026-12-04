import { commit, stateOf } from './history.ts';
import { replaceSpanRange, requireSpan } from './span.ts';
import type { ApertureDocument, SideBranchFold, SideBranchReport, SpanId } from './types.ts';

export const FORK_STAGES = ['forking', 'checking', 'folding'] as const;

export type ForkStage = (typeof FORK_STAGES)[number];

export type ForkBoard = Readonly<Record<SpanId, ForkStage>>;

const FINDING_GAP = ' ';

export function launchFork(board: ForkBoard, spanId: SpanId): ForkBoard {
  if (Object.hasOwn(board, spanId)) throw new Error(`A side branch is already researching ${spanId}`);
  return { ...board, [spanId]: FORK_STAGES[0] };
}

export function advanceFork(board: ForkBoard, spanId: SpanId): ForkBoard {
  const stage = board[spanId];
  if (stage === undefined) throw new Error(`No side branch is researching ${spanId}`);
  const next = FORK_STAGES[FORK_STAGES.indexOf(stage) + 1];
  if (next === undefined) throw new Error(`The side branch on ${spanId} is already ${stage}`);
  return { ...board, [spanId]: next };
}

export function settleFork(board: ForkBoard, spanId: SpanId): ForkBoard {
  return Object.fromEntries(Object.entries(board).filter(([id]) => id !== spanId));
}

function freshFoldId(folds: readonly SideBranchFold[]): string {
  let k = folds.length + 1;
  while (folds.some((fold) => fold.id === `f-${k}`)) k++;
  return `f-${k}`;
}

export function foldSideBranch(doc: ApertureDocument, report: SideBranchReport): ApertureDocument {
  const span = requireSpan(doc.spans, report.spanId);
  const finding = report.finding.trim();
  if (finding.length === 0) throw new Error(`The side branch on ${span.id} found nothing to fold`);
  const insertion = FINDING_GAP + finding;
  const spans = replaceSpanRange(doc.spans, span.id, span.text.length, span.text.length, insertion);
  const fold: SideBranchFold = { id: freshFoldId(doc.folds), report, insertion, state: 'folded' };
  return commit(doc, `Fold side branch ${fold.id} into ${span.id}`, { ...stateOf(doc), spans, folds: [...doc.folds, fold] });
}

function requireFold(doc: ApertureDocument, foldId: string): SideBranchFold {
  const fold = doc.folds.find((f) => f.id === foldId);
  if (!fold) throw new Error(`Unknown side branch ${foldId}`);
  return fold;
}

export function revertSideBranch(doc: ApertureDocument, foldId: string): ApertureDocument {
  const fold = requireFold(doc, foldId);
  if (fold.state !== 'folded') throw new Error(`Side branch ${foldId} is ${fold.state}, not folded`);
  const span = requireSpan(doc.spans, fold.report.spanId);
  const at = span.text.lastIndexOf(fold.insertion);
  if (at < 0) throw new Error(`Side branch ${foldId} cannot revert: ${span.id} no longer holds its finding`);
  const spans = replaceSpanRange(doc.spans, span.id, at, at + fold.insertion.length, '');
  const folds = doc.folds.map((f) => (f.id === foldId ? { ...f, state: 'reverted' as const } : f));
  return commit(doc, `Revert side branch ${foldId}`, { ...stateOf(doc), spans, folds });
}

export function liveFolds(doc: ApertureDocument): Map<SpanId, SideBranchFold[]> {
  const live = new Map<SpanId, SideBranchFold[]>();
  for (const fold of doc.folds) {
    if (fold.state !== 'folded') continue;
    live.set(fold.report.spanId, [...(live.get(fold.report.spanId) ?? []), fold]);
  }
  return live;
}
