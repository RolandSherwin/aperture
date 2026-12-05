export type ParagraphId = string;

export interface Paragraph {
  readonly id: ParagraphId;
  readonly text: string;
  readonly history: readonly string[];
}

export interface PlanSnapshot {
  readonly label: string;
  readonly paragraphs: readonly Paragraph[];
  readonly minted: number;
}

export interface LivingPlan {
  readonly id: string;
  readonly prompt: string;
  readonly paragraphs: readonly Paragraph[];
  readonly minted: number;
  readonly history: readonly PlanSnapshot[];
}

export interface PlanSeed {
  id: string;
  prompt: string;
  paragraphs: readonly string[];
}

export type PlanRefusal =
  | 'empty-plan'
  | 'empty-text'
  | 'unknown-paragraph'
  | 'duplicate-paragraph'
  | 'empty-selection'
  | 'empty-thought'
  | 'wrong-direction'
  | 'scattered-targets';

export class PlanError extends Error {
  readonly reason: PlanRefusal;

  constructor(reason: PlanRefusal, message: string) {
    super(message);
    this.reason = reason;
  }
}

const SENTENCE = /[^.!?]+(?:[.!?]+(?=\s|$)|$)/g;

export function paragraphId(n: number): ParagraphId {
  return `p-${n}`;
}

export function cleanText(text: string, what: string): string {
  const clean = text.trim();
  if (clean.length === 0) throw new PlanError('empty-text', `${what} is empty`);
  return clean;
}

export function createPlan(seed: PlanSeed): LivingPlan {
  if (seed.paragraphs.length === 0) throw new PlanError('empty-plan', `Plan ${seed.id} has no paragraphs`);
  return {
    id: seed.id,
    prompt: seed.prompt,
    paragraphs: seed.paragraphs.map((text, index) => ({
      id: paragraphId(index + 1),
      text: cleanText(text, `Paragraph ${index + 1} of ${seed.id}`),
      history: [],
    })),
    minted: seed.paragraphs.length,
    history: [],
  };
}

export function planTexts(plan: LivingPlan): string[] {
  return plan.paragraphs.map((paragraph) => paragraph.text);
}

export function requireParagraphs(plan: LivingPlan, ids: readonly ParagraphId[]): Paragraph[] {
  if (ids.length === 0) throw new PlanError('empty-selection', 'Select at least one paragraph');
  const wanted = new Set(ids);
  if (wanted.size !== ids.length) throw new PlanError('duplicate-paragraph', `Paragraph ids repeat in ${ids.join(', ')}`);
  for (const id of wanted) {
    if (!plan.paragraphs.some((paragraph) => paragraph.id === id)) {
      throw new PlanError('unknown-paragraph', `Paragraph ${id} is not in plan ${plan.id}`);
    }
  }
  return plan.paragraphs.filter((paragraph) => wanted.has(paragraph.id));
}

export function retext(paragraph: Paragraph, text: string): Paragraph {
  return text === paragraph.text ? paragraph : { ...paragraph, text, history: [...paragraph.history, paragraph.text] };
}

export function commit(plan: LivingPlan, label: string, paragraphs: readonly Paragraph[], minted = plan.minted): LivingPlan {
  return {
    ...plan,
    paragraphs,
    minted,
    history: [...plan.history, { label, paragraphs: plan.paragraphs, minted: plan.minted }],
  };
}

export function undoPlan(plan: LivingPlan): LivingPlan {
  const previous = plan.history.at(-1);
  if (!previous) return plan;
  return { ...plan, paragraphs: previous.paragraphs, minted: previous.minted, history: plan.history.slice(0, -1) };
}

export function changedParagraphIds(before: LivingPlan, after: LivingPlan): ParagraphId[] {
  const was = new Map(before.paragraphs.map((paragraph) => [paragraph.id, paragraph.text]));
  return after.paragraphs.filter((paragraph) => was.get(paragraph.id) !== paragraph.text).map((paragraph) => paragraph.id);
}

export function sentencesOf(text: string): string[] {
  return (text.match(SENTENCE) ?? []).map((sentence) => sentence.trim()).filter((sentence) => sentence.length > 0);
}

export function wordCount(texts: readonly string[]): number {
  return texts.reduce((total, text) => total + text.split(/\s+/).filter((word) => word.length > 0).length, 0);
}
