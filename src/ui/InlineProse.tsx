import { Fragment, useMemo } from 'react';
import { diffWords } from '../core/engine.ts';
import type { ConceptSpan } from '../core/types.ts';

interface InlineProseProps {
  text: string;
  proposedAfter?: string;
  concepts: ConceptSpan[];
  activeConceptId: string | null;
  onToggleConcept: (concept: ConceptSpan) => void;
}

interface TextSegment {
  text: string;
  concept?: ConceptSpan;
}

function splitWithConcepts(text: string, concepts: ConceptSpan[]): TextSegment[] {
  if (concepts.length === 0) return [{ text }];

  const sorted = [...concepts].sort((a, b) => b.term.length - a.term.length);
  const segments: TextSegment[] = [];
  let cursor = 0;
  const lower = text.toLowerCase();

  while (cursor < text.length) {
    let bestIndex = -1;
    let bestConcept: ConceptSpan | null = null;

    for (const concept of sorted) {
      const idx = lower.indexOf(concept.term.toLowerCase(), cursor);
      if (idx !== -1 && (bestIndex === -1 || idx < bestIndex)) {
        bestIndex = idx;
        bestConcept = concept;
      }
    }

    if (bestIndex === -1 || !bestConcept) {
      segments.push({ text: text.slice(cursor) });
      break;
    }

    if (bestIndex > cursor) {
      segments.push({ text: text.slice(cursor, bestIndex) });
    }

    segments.push({
      text: text.slice(bestIndex, bestIndex + bestConcept.term.length),
      concept: bestConcept,
    });
    cursor = bestIndex + bestConcept.term.length;
  }

  return segments;
}

export function InlineProse({
  text,
  proposedAfter,
  concepts,
  activeConceptId,
  onToggleConcept,
}: InlineProseProps) {
  const diffTokens = useMemo(() => {
    if (proposedAfter === undefined) return null;
    return diffWords(text, proposedAfter);
  }, [text, proposedAfter]);

  const segments = useMemo(() => {
    if (proposedAfter !== undefined) return [];
    return splitWithConcepts(text, concepts);
  }, [text, proposedAfter, concepts]);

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

  return (
    <p className="node-prose">
      {segments.map((seg, idx) => {
        if (!seg.concept) {
          return <Fragment key={idx}>{seg.text}</Fragment>;
        }
        const isOpen = activeConceptId === seg.concept.id;
        return (
          <button
            key={`${seg.concept.id}-${idx}`}
            type="button"
            className={`concept-trigger ${isOpen ? 'is-open' : ''}`}
            onClick={() => onToggleConcept(seg.concept!)}
            aria-expanded={isOpen}
          >
            {seg.text}
          </button>
        );
      })}
    </p>
  );
}
