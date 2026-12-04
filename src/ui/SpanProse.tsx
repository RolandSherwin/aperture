import type { ReactNode } from 'react';
import type { ApertureDocument, InlineRipplePatch, SpanId, SpanNode } from '../core/types.ts';
import { Words } from './KineticProse.tsx';

interface SpanProseProps {
  doc: ApertureDocument;
  spanId: SpanId;
  pending: Map<SpanId, InlineRipplePatch>;
  morphs: Map<SpanId, string>;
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
      <span key={anchor.childId} className="unfolded" data-unfolded={anchor.childId}>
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
  if (morph !== undefined) return <Words text={morph} />;
  const patch = props.pending.get(span.id);
  if (!patch) return <>{pieces(props, span, 0, span.text.length)}</>;
  return (
    <>
      {pieces(props, span, 0, patch.start)}
      <Words text={patch.after} />
      {pieces(props, span, patch.end, span.text.length)}
    </>
  );
}
