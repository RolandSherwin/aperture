import {
  changedParagraphIds,
  cleanText,
  commit,
  PlanError,
  requireParagraphs,
  retext,
  type LivingPlan,
  type ParagraphId,
} from './plan.ts';

export interface Reconciliation {
  plan: LivingPlan;
  changedIds: ParagraphId[];
}

export function reconcilePlan(
  plan: LivingPlan,
  selectedIds: readonly ParagraphId[],
  userThought: string,
  updatedParagraphsById: Readonly<Record<ParagraphId, string>>,
): Reconciliation {
  requireParagraphs(plan, selectedIds);
  const thought = userThought.trim();
  if (thought.length === 0) throw new PlanError('empty-thought', 'Tell it what you think before reconciling');
  const updates = new Map(
    Object.entries(updatedParagraphsById).map(([id, text]) => [id, cleanText(text, `The reconciled text of ${id}`)]),
  );
  if (updates.size > 0) requireParagraphs(plan, [...updates.keys()]);
  const paragraphs = plan.paragraphs.map((paragraph) => retext(paragraph, updates.get(paragraph.id) ?? paragraph.text));
  const next = commit(plan, `Reconcile ${selectedIds.join(', ')}: ${thought}`, paragraphs);
  const changedIds = changedParagraphIds(plan, next);
  return changedIds.length === 0 ? { plan, changedIds } : { plan: next, changedIds };
}
