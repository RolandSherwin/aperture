import { Fragment, useMemo } from 'react';
import { diffWords } from '../core/diff.ts';

interface InlineProseProps {
  text: string;
  proposedAfter?: string;
}

export function InlineProse({ text, proposedAfter }: InlineProseProps) {
  const diffTokens = useMemo(() => {
    if (proposedAfter === undefined) return null;
    return diffWords(text, proposedAfter);
  }, [text, proposedAfter]);

  if (diffTokens) {
    return (
      <p className="node-prose is-diff">
        {diffTokens.map((token, idx) => {
          if (token.kind === 'removed') {
            return (
              <del key={idx} className="diff-removed">
                {token.text}
              </del>
            );
          }
          if (token.kind === 'added') {
            return (
              <ins key={idx} className="diff-added">
                {token.text}
              </ins>
            );
          }
          return <Fragment key={idx}>{token.text}</Fragment>;
        })}
      </p>
    );
  }

  return <p className="node-prose">{text}</p>;
}
