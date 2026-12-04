export interface LlmPrompt {
  system: string;
  user: string;
}

export interface ExpandRequest {
  paragraph: string;
  sentence: string;
  phrase: string;
}

export interface CondenseRequest {
  paragraph: string;
  passage: string;
  sentences: number;
}

export interface SteerRequest {
  premise: string;
  position: string;
  dependent: string;
}

export interface GenerateRequest {
  question: string;
}

export interface ForkRequest {
  paragraph: string;
  sentence: string;
}

export const GENERATED_SENTENCES = { min: 4, max: 6 } as const;

const PROSE_RULES = [
  'Write seamless, published prose that a careful editor would print as is.',
  'Never insert parenthetical asides, brackets of any kind ( ) [ ] { }, footnotes, or meta-commentary about the edit.',
  'Never append a definition after the original text; rewrite the enclosing clause so the new meaning is woven into it.',
  'Write plain text with no markdown, asterisks, or quotation marks around the answer.',
] as const;

export const SEAMLESS_PROSE_RULES = [
  ...PROSE_RULES,
  'Keep the voice, tense, and terminology of the surrounding paragraph, and return only the rewritten text.',
] as const;

function numbered(rules: readonly string[]): string[] {
  return rules.map((rule, index) => `${index + 1}. ${rule}`);
}

function system(task: string): string {
  return [task, ...numbered(SEAMLESS_PROSE_RULES)].join('\n');
}

function jsonSystem(task: string, shape: string): string {
  return [
    task,
    `Reply with exactly one JSON object and nothing else, no code fence, of this shape: ${shape}`,
    'Every string value in it must follow these rules:',
    ...numbered(PROSE_RULES),
  ].join('\n');
}

export function buildExpandPrompt({ paragraph, sentence, phrase }: ExpandRequest): LlmPrompt {
  return {
    system: system(
      'You deepen one phrase of a paragraph. Rewrite the phrase so it reads at a higher density, starting with the phrase itself and flowing on into the sentence that follows it. Return only the replacement for the phrase: never repeat the words of the sentence that come before or after it.',
    ),
    user: [`Paragraph: ${paragraph}`, `Sentence: ${sentence}`, `Phrase to deepen: ${phrase}`].join('\n'),
  };
}

export function buildCondensePrompt({ paragraph, passage, sentences }: CondenseRequest): LlmPrompt {
  return {
    system: system(
      `You condense a passage in place. Rewrite it as at most ${sentences} sentence${sentences === 1 ? '' : 's'} that keep its load-bearing claim and drop everything else.`,
    ),
    user: [`Paragraph: ${paragraph}`, `Passage to condense: ${passage}`].join('\n'),
  };
}

export function buildSteerPrompt({ premise, position, dependent }: SteerRequest): LlmPrompt {
  return {
    system: system(
      'You keep an argument consistent after its premise changes. Rewrite the dependent sentence so it follows from the new position, changing only what the new position forces.',
    ),
    user: [`Original premise: ${premise}`, `New position: ${position}`, `Dependent sentence: ${dependent}`].join('\n'),
  };
}

export function buildGeneratePrompt({ question }: GenerateRequest): LlmPrompt {
  const { min, max } = GENERATED_SENTENCES;
  return {
    system: jsonSystem(
      `You answer a question as one living paragraph of ${min} to ${max} sentences, each a self-contained claim, where later sentences build on earlier ones. List the causal edges between sentences by zero-based index, always from an earlier sentence to a later one, with kind premise, supports or elaborates. Also give the whole paragraph as one single statement of at most 25 words.`,
      '{"sentences": ["..."], "edges": [{"from": 0, "to": 1, "kind": "premise"}], "statement": "..."}',
    ),
    user: `Question: ${question}`,
  };
}

export function buildForkPrompt({ paragraph, sentence }: ForkRequest): LlmPrompt {
  return {
    system: jsonSystem(
      'You research one sentence of a paragraph in an isolated side branch. The paragraph is context only: do not rewrite it. Ask the one question that would most strengthen or correct the sentence, list the research steps you took, name only the sources you actually checked with kind docs, benchmark, paper or tool, leaving the list empty if you checked none, and fold the verified finding into one sentence that can follow the original sentence as is.',
      '{"asked": "...", "steps": ["..."], "sources": [{"kind": "docs", "label": "..."}], "foldedProse": "..."}',
    ),
    user: [`Paragraph: ${paragraph}`, `Sentence to research: ${sentence}`].join('\n'),
  };
}
