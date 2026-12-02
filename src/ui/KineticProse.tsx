import { useRef, type ReactNode, type RefObject } from 'react';
import { splitWords } from '../core/wordTokens.ts';
import type { SpanPoint } from './paragraphModel.ts';
import { useWordFlip } from './useWordFlip.ts';

interface WordsProps {
  text: string;
  at?: SpanPoint;
}

export function Words({ text, at }: WordsProps) {
  return splitWords(text).map((piece) =>
    piece.kind === 'space' ? (
      piece.text
    ) : (
      <span
        key={piece.start}
        className="word"
        data-word=""
        data-span={at?.spanId}
        data-offset={at && at.offset + piece.start}
      >
        {piece.text}
      </span>
    ),
  );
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
