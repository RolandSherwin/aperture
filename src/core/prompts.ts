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

export const SEAMLESS_PROSE_RULES = [
  'Write seamless, published prose that a careful editor would print as is.',
  'Never insert parenthetical asides, brackets of any kind ( ) [ ] { }, footnotes, or meta-commentary about the edit.',
  'Never append a definition after the original text; rewrite the enclosing clause so the new meaning is woven into it.',
  'Keep the voice, tense, and terminology of the surrounding paragraph, and return only the rewritten text.',
] as const;

function system(task: string): string {
  return [task, ...SEAMLESS_PROSE_RULES.map((rule, index) => `${index + 1}. ${rule}`)].join('\n');
}

export function buildExpandPrompt({ paragraph, sentence, phrase }: ExpandRequest): LlmPrompt {
  return {
    system: system(
      'You deepen one phrase of a paragraph. Rewrite the phrase so it reads at a higher density, starting with the phrase itself and flowing on into the sentence that follows it.',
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
