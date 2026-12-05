import { useRef, type ReactNode, type RefObject } from 'react';
import { splitWords, type WordPiece } from '../core/wordTokens.ts';
import { useWordFlip } from './useWordFlip.ts';

function runsOf(pieces: WordPiece[]): WordPiece[][] {
  const runs: WordPiece[][] = [];
  for (const piece of pieces) {
    const open = runs.at(-1);
    if (piece.kind === 'word' && open?.[0].kind === 'word') open.push(piece);
    else runs.push([piece]);
  }
  return runs;
}

export function Words({ text }: { text: string }) {
  const word = (piece: WordPiece) => (
    <span key={piece.start} className="word" data-word="">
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
  hostRef: RefObject<HTMLDivElement | null>;
  label: string;
  changes: readonly unknown[];
  children: ReactNode;
}

export function KineticProse({ hostRef, label, changes, children }: KineticProseProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  useWordFlip(hostRef, layerRef, changes);
  return (
    <div className="kinetic">
      <div ref={hostRef} className="plan" aria-label={label}>
        {children}
      </div>
      <div ref={layerRef} className="plan ghost-layer" aria-hidden inert />
    </div>
  );
}
