import { editScript } from './diff.ts';

export type WordKey = `w${number}`;

export interface WordPiece {
  kind: 'word' | 'space';
  text: string;
  start: number;
}

export interface KeyedWord {
  key: WordKey;
  text: string;
}

export interface PlacedWord extends KeyedWord {
  motion: 'staying' | 'entering';
}

export interface ExitingWord extends KeyedWord {
  motion: 'exiting';
}

export interface WordAlignment {
  words: PlacedWord[];
  exiting: ExitingWord[];
  nextId: number;
}

const PIECE = /[.,;:!?]+(?=\s|$)|(?:(?![.,;:!?]+(?:\s|$))\S)+|\s+/g;

export function splitWords(text: string): WordPiece[] {
  return [...text.matchAll(PIECE)].map((match) => ({
    kind: /\S/.test(match[0]) ? 'word' : 'space',
    text: match[0],
    start: match.index,
  }));
}

export function alignWords(before: readonly KeyedWord[], after: readonly string[], nextId: number): WordAlignment {
  const words: PlacedWord[] = [];
  const exiting: ExitingWord[] = [];
  let minted = nextId;
  for (const edit of editScript(before.map((word) => word.text), after)) {
    switch (edit.kind) {
      case 'same':
        words.push({ ...before[edit.from], motion: 'staying' });
        break;
      case 'removed':
        exiting.push({ ...before[edit.from], motion: 'exiting' });
        break;
      case 'added':
        words.push({ key: `w${minted++}`, text: after[edit.to], motion: 'entering' });
        break;
    }
  }
  return { words, exiting, nextId: minted };
}
