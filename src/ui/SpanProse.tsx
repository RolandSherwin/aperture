import { useMemo, type ReactNode } from 'react';
import { diffWords } from '../core/diff.ts';
import type { ApertureDocument, DiffToken, InlineRipplePatch, SpanId, SpanNode } from '../core/types.ts';
import { Words } from './KineticProse.tsx';

interface SpanProseProps {
  doc: ApertureDocument;
  spanId: SpanId;
  pending: Map<SpanId, InlineRipplePatch>;
  morphs: Map<SpanId, string>;
}

const DIFF_TAG = { same: 'span', removed: 'del', added: 'ins' } as const;

const WHITESPACE = /^\s+$/;
const SPACE: DiffToken = { kind: 'same', text: ' ' };

function changeRuns(tokens: DiffToken[]): DiffToken[] {
  const runs: DiffToken[] = [];
  let removed = '';
  let added = '';
  const flush = () => {
    const edges = [removed, added];
    const changed: DiffToken[] = [
      { kind: 'removed', text: removed.trim() },
      { kind: 'added', text: added.trim() },
    ];
    const parts = changed.filter((part) => part.text.length > 0);
    if (edges.some((text) => /^\s/.test(text))) runs.push(SPACE);
    parts.forEach((part, index) => runs.push(...(index > 0 ? [SPACE, part] : [part])));
    if (edges.some((text) => /\s$/.test(text))) runs.push(SPACE);
    removed = '';
    added = '';
  };
  tokens.forEach((token, index) => {
    const bridges = (removed || added) && WHITESPACE.test(token.text) && tokens[index + 1]?.kind !== 'same';
    if (token.kind === 'removed') removed += token.text;
    else if (token.kind === 'added') added += token.text;
    else if (bridges) {
      removed += token.text;
      added += token.text;
    } else {
      flush();
      runs.push(token);
    }
  });
  flush();
  return runs;
}

function InlineDiff({ before, after }: { before: string; after: string }) {
  const tokens = useMemo(() => changeRuns(diffWords(before, after)), [before, after]);
  return (
    <span className="diff">
      {tokens.map((token, index) => {
        const Tag = DIFF_TAG[token.kind];
        return (
          <Tag key={index} className={`diff-${token.kind}`}>
            <Words text={token.text} />
          </Tag>
        );
      })}
    </span>
  );
}

function pieces(props: SpanProseProps, span: SpanNode, from: number, to: number): ReactNode[] {
  const out: ReactNode[] = [];
  let cursor = from;
  const segment = (end: number) => (
    <Words key={`${span.id}:${cursor}:${end}`} text={span.text.slice(cursor, end)} at={{ spanId: span.id, offset: cursor }} />
  );
  for (const anchor of span.anchors) {
    if (anchor.start < cursor || anchor.end > to) continue;
    if (anchor.start > cursor) out.push(segment(anchor.start));
    out.push(
      <span key={anchor.childId} className="unfolded">
        <SpanProse {...props} spanId={anchor.childId} />
      </span>,
    );
    cursor = anchor.end;
  }
  if (to > cursor) out.push(segment(to));
  return out;
}

export function SpanProse(props: SpanProseProps) {
  const span = props.doc.spans[props.spanId];
  const morph = props.morphs.get(span.id);
  if (morph !== undefined) return <InlineDiff key={morph} before={span.text} after={morph} />;
  const patch = props.pending.get(span.id);
  if (!patch) return <>{pieces(props, span, 0, span.text.length)}</>;
  return (
    <>
      {pieces(props, span, 0, patch.start)}
      <InlineDiff key={patch.id} before={patch.before} after={patch.after} />
      {pieces(props, span, patch.end, span.text.length)}
    </>
  );
}
