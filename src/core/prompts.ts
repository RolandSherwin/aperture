import type { ZoomScope } from './zoom.ts';

export interface LlmPrompt {
  system: string;
  user: string;
}

export interface PlanParagraph {
  id: string;
  text: string;
}

export interface GenerateRequest {
  question: string;
}

export interface ZoomRequest {
  plan: PlanParagraph[];
  targetIds: string[];
  scope: ZoomScope;
}

export interface ReconcileRequest {
  plan: PlanParagraph[];
  selectedIds: string[];
  highlight: string;
  thought: string;
}

export const GENERATED_PARAGRAPHS = { min: 3, max: 5 } as const;

export const PLAN_SENTENCE_WORD_LIMIT = 30;

export const RECONCILE_SUMMARY_WORD_LIMIT = 14;

const PROSE_RULES = [
  'Write seamless, published prose that a careful editor would print as is.',
  'Never use parentheses, brackets or braces of any kind, footnotes, or meta-commentary about the edit.',
  'Write plain text with no markdown, bullets, headings, asterisks, or quotation marks around a paragraph.',
  'Keep the voice, tense, names and terminology of the plan.',
] as const;

const EXPAND_RULES = [
  'Rewrite each targeted paragraph in full as flowing prose that goes one level deeper than it is now.',
  'Unpack the concrete mechanism: say how the thing actually works, step by step, in the terms an engineer would build it.',
  'Name the engineering trade-off it makes: what it buys, what it costs, and the alternative it rejects and why.',
  'Ground it in one specific, realistic example with real numbers, names or a concrete scenario.',
  'Every added sentence must carry a new fact, mechanism, trade-off or example. Never swap in synonyms, restate a sentence in other words, or pad with adjectives.',
  'Keep every claim the paragraph already makes, and keep it consistent with the paragraphs you do not rewrite.',
] as const;

const CONDENSE_RULES: Record<ZoomScope, readonly string[]> = {
  paragraphs: [
    'Distill each targeted paragraph ruthlessly to its sharpest lossless core: the decision, the reason it holds, and any number or name a reader would act on.',
    'Cut at least half of the words of each targeted paragraph.',
    'Cut examples, hedges, restatement, transitions and anything a reader could rebuild from what stays.',
    'A paragraph of several sentences becomes at most two; a paragraph that is already two sentences becomes one.',
    'Never drop a decision, constraint or number that another paragraph depends on.',
  ],
  plan: [
    `Distill the entire plan into exactly one crisp sentence of at most ${PLAN_SENTENCE_WORD_LIMIT} words.`,
    'That sentence must still carry what will be built, the key choice behind it, and how success is judged.',
    'Cut everything else.',
  ],
};

const RECONCILE_RULES = [
  "Treat the user's thought as the new ground truth for the highlighted selection, even where it contradicts the plan.",
  'Rewrite the selected paragraphs so they fully adopt the thought, as finished prose rather than a note about the change.',
  'Then read every other paragraph, earlier and later, and rewrite each one that would now contradict, ignore or be made obsolete by the new direction, so the whole plan reads as one coherent plan.',
  'Change only what coherence forces: leave a paragraph out of the updates when it still holds as written, and keep the length and density of each paragraph you rewrite.',
  'Use the paragraph ids exactly as given; never invent, merge, split or reorder paragraphs.',
  `Summarize what adjusted in one short line of at most ${RECONCILE_SUMMARY_WORD_LIMIT} words, in the plan's own terms and never by paragraph id.`,
] as const;

function numbered(rules: readonly string[]): string[] {
  return rules.map((rule, index) => `${index + 1}. ${rule}`);
}

function jsonSystem(task: string, rules: readonly string[], shape: string): string {
  return [
    task,
    ...numbered([...rules, ...PROSE_RULES]),
    `Reply with exactly one JSON object and nothing else, no code fence, of this shape: ${shape}`,
    'It must parse as strict JSON: escape every double quote inside a string as \\" and put no raw line break inside a string.',
  ].join('\n');
}

export function renderPlan(plan: readonly PlanParagraph[]): string {
  return plan.map(({ id, text }) => `${id}: ${text}`).join('\n');
}

export function zoomReplyCount({ targetIds, scope }: ZoomRequest): number {
  return scope === 'plan' ? 1 : targetIds.length;
}

function zoomUser(request: ZoomRequest): string {
  const count = zoomReplyCount(request);
  const order =
    request.scope === 'plan'
      ? 'the whole plan as one sentence'
      : `one per targeted paragraph, in this order: ${request.targetIds.join(', ')}`;
  return ['The plan, one paragraph per line:', renderPlan(request.plan), `Return exactly ${count} paragraph${count === 1 ? '' : 's'}, ${order}`].join('\n');
}

const PARAGRAPHS_SHAPE = '{"paragraphs": ["..."]}';

export function buildGeneratePrompt({ question }: GenerateRequest): LlmPrompt {
  const { min, max } = GENERATED_PARAGRAPHS;
  return {
    system: jsonSystem(
      `You write a living plan: a concrete architectural or product plan of ${min} to ${max} short paragraphs that answers the request.`,
      [
        'Each paragraph owns one part of the plan, in order: the goal and scope, the approach and its architecture, the rollout and its sequencing, then the risks and how success is measured.',
        'Each paragraph is two to four sentences of specific, decided claims, with real names, numbers and choices rather than options.',
        'Later paragraphs build on the decisions of earlier ones.',
      ],
      PARAGRAPHS_SHAPE,
    ),
    user: `Request: ${question}`,
  };
}

export function buildExpandPrompt(request: ZoomRequest): LlmPrompt {
  return {
    system: jsonSystem('You zoom into a living plan: you make the targeted paragraphs genuinely deeper.', EXPAND_RULES, PARAGRAPHS_SHAPE),
    user: zoomUser(request),
  };
}

export function buildCondensePrompt(request: ZoomRequest): LlmPrompt {
  return {
    system: jsonSystem(
      request.scope === 'plan'
        ? 'You zoom all the way out of a living plan: you distill the whole plan into one sentence.'
        : 'You zoom out of a living plan: you distill the targeted paragraphs without losing anything load-bearing.',
      CONDENSE_RULES[request.scope],
      PARAGRAPHS_SHAPE,
    ),
    user: zoomUser(request),
  };
}

export function buildReconcilePrompt({ plan, selectedIds, highlight, thought }: ReconcileRequest): LlmPrompt {
  return {
    system: jsonSystem(
      'You reconcile a living plan after the user reacts to part of it: you rewrite the selected paragraphs to follow the reaction and every other paragraph that must change to stay coherent.',
      RECONCILE_RULES,
      '{"updates": {"<paragraphId>": "<new paragraph text>"}, "summary": "<one short line of what adjusted>"}',
    ),
    user: [
      'The plan, one paragraph per line:',
      renderPlan(plan),
      `Selected paragraphs: ${selectedIds.join(', ')}`,
      `Highlighted text: ${highlight}`,
      `Thought: ${thought}`,
    ].join('\n'),
  };
}
