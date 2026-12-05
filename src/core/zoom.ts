import {
  cleanText,
  commit,
  paragraphId,
  PlanError,
  requireParagraphs,
  retext,
  sentencesOf,
  wordCount,
  type LivingPlan,
  type Paragraph,
  type ParagraphId,
} from './plan.ts';

export type ZoomDirection = 'in' | 'out';

export type ZoomScope = 'paragraphs' | 'plan';

export interface ZoomStep {
  targetIds: ParagraphId[];
  scope: ZoomScope;
}

export function wholePlanZoom(plan: LivingPlan, direction: ZoomDirection): ZoomStep | null {
  const targetIds = plan.paragraphs.map((paragraph) => paragraph.id);
  if (direction === 'in') return { targetIds, scope: 'paragraphs' };
  if (plan.paragraphs.some((paragraph) => sentencesOf(paragraph.text).length > 1)) return { targetIds, scope: 'paragraphs' };
  return plan.paragraphs.length > 1 ? { targetIds, scope: 'plan' } : null;
}

function checkDirection(targets: readonly Paragraph[], texts: readonly string[], direction: ZoomDirection): void {
  const before = wordCount(targets.map((target) => target.text));
  const after = wordCount(texts);
  if (direction === 'in' ? after > before : after < before) return;
  throw new PlanError(
    'wrong-direction',
    `Zoom ${direction} must ${direction === 'in' ? 'deepen' : 'shorten'} the text, but it went from ${before} to ${after} words`,
  );
}

export function zoomParagraphs(
  plan: LivingPlan,
  targetIds: readonly ParagraphId[],
  direction: ZoomDirection,
  replacementTexts: readonly string[],
): LivingPlan {
  const targets = requireParagraphs(plan, targetIds);
  if (replacementTexts.length === 0) throw new PlanError('empty-text', `Zoom ${direction} returned no paragraphs`);
  const texts = replacementTexts.map((text, index) => cleanText(text, `Zoom ${direction} paragraph ${index + 1}`));
  checkDirection(targets, texts, direction);
  const label = `Zoom ${direction} ${targets.map((target) => target.id).join(', ')}`;

  if (texts.length === targets.length) {
    const replacement = new Map(targets.map((target, index) => [target.id, texts[index]]));
    return commit(
      plan,
      label,
      plan.paragraphs.map((paragraph) => retext(paragraph, replacement.get(paragraph.id) ?? paragraph.text)),
    );
  }

  const first = plan.paragraphs.indexOf(targets[0]);
  if (targets.some((target, k) => plan.paragraphs.indexOf(target) !== first + k)) {
    throw new PlanError('scattered-targets', `Zoom ${direction} can only reshape adjacent paragraphs, not ${label}`);
  }
  let minted = plan.minted;
  const block = texts.map((text, k) =>
    k < targets.length ? retext(targets[k], text) : { id: paragraphId(++minted), text, history: [] },
  );
  return commit(
    plan,
    label,
    [...plan.paragraphs.slice(0, first), ...block, ...plan.paragraphs.slice(first + targets.length)],
    minted,
  );
}
