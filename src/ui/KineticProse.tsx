import { useRef, type ReactNode, type RefObject } from 'react';
import { splitWords, type WordPiece } from '../core/wordTokens.ts';
import type { SpanPoint } from './paragraphModel.ts';
import { useWordFlip } from './useWordFlip.ts';

interface WordsProps {
  text: string;
  at?: SpanPoint;
}

function runsOf(pieces: WordPiece[]): WordPiece[][] {
  const runs: WordPiece[][] = [];
  for (const piece of pieces) {
    const open = runs.at(-1);
    if (piece.kind === 'word' && open?.[0].kind === 'word') open.push(piece);
    else runs.push([piece]);
  }
  return runs;
}

export function Words({ text, at }: WordsProps) {
  const word = (piece: WordPiece) => (
    <span key={piece.start} className="word" data-word="" data-span={at?.spanId} data-offset={at && at.offset + piece.start}>
      {piece.text}
    </span>
  );
  return runsOf(splitWords(text)).map((run) => {
    if (run[0].kind === 'space') return run[0].text;
    if (run.length === 1) return word(run[0]);
    return (
      <span key={run[0].start} className="word-run">
        {run.map(word)}
      </span>
    );
  });
}

interface KineticProseProps {
  hostRef: RefObject<HTMLParagraphElement | null>;
  changes: readonly unknown[];
  children: ReactNode;
}

export function KineticProse({ hostRef, changes, children }: KineticProseProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  useWordFlip(hostRef, layerRef, changes);
  return (
    <div className="kinetic">
      <p ref={hostRef} className="paragraph">
        {children}
      </p>
      <div ref={layerRef} className="paragraph ghost-layer" aria-hidden inert />
    </div>
  );
}
