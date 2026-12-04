import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { computeTransitiveRipple } from '../core/dag.ts';
import type { ApertureDocument, SpanId } from '../core/types.ts';
import { COPY } from './copy.ts';

export interface ThreadView {
  doc: ApertureDocument;
  hostRef: RefObject<HTMLParagraphElement | null>;
  steerId: SpanId | null;
  previewStop: number | null;
}

interface Thread {
  id: SpanId;
  d: string;
  side: 'left' | 'right';
}

const SENTENCE = '[data-sentence]';
const GUTTER_PX = 10;
const BOW_PX = 28;

function lineOf(svg: SVGSVGElement, host: HTMLElement, id: SpanId): { y: number } | null {
  const first = host.querySelector(`[data-sentence="${id}"]`)?.getClientRects()[0];
  if (!first) return null;
  return { y: first.top + first.height / 2 - svg.getBoundingClientRect().top };
}

function arc(fromY: number, toY: number, depth: number, side: Thread['side'], width: number): string {
  const edge = side === 'left' ? -GUTTER_PX : width + GUTTER_PX;
  const bow = side === 'left' ? edge - BOW_PX * depth : edge + BOW_PX * depth;
  return `M ${edge} ${fromY} C ${bow} ${fromY}, ${bow} ${toY}, ${edge} ${toY}`;
}

function useHoveredPremise(view: ThreadView): SpanId | null {
  const [hovered, setHovered] = useState<SpanId | null>(null);
  useEffect(() => {
    const host = view.hostRef.current;
    if (!host) return;
    const over = (event: PointerEvent) => {
      const sentence = event.target instanceof Element ? event.target.closest<HTMLElement>(SENTENCE) : null;
      const id = sentence?.dataset.sentence ?? null;
      setHovered(id && view.doc.spans[id]?.alternatives.length ? id : null);
    };
    const leave = () => setHovered(null);
    host.addEventListener('pointerover', over);
    host.addEventListener('pointerleave', leave);
    return () => {
      host.removeEventListener('pointerover', over);
      host.removeEventListener('pointerleave', leave);
    };
  }, [view.hostRef, view.doc]);
  return hovered;
}

export function CausalThreads(view: ThreadView) {
  const svg = useRef<SVGSVGElement>(null);
  const hovered = useHoveredPremise(view);
  const cause = view.steerId ?? hovered;
  const [threads, setThreads] = useState<Thread[]>([]);

  useLayoutEffect(() => {
    const draw = () => {
      const host = view.hostRef.current;
      const canvas = svg.current;
      if (!host || !canvas || !cause) {
        setThreads([]);
        return;
      }
      const ripple = computeTransitiveRipple(view.doc.edges, cause);
      const from = lineOf(canvas, host, cause);
      const span = canvas.getBoundingClientRect().width;
      setThreads(
        ripple.affectedSpanIds.flatMap((id, order) => {
          const to = lineOf(canvas, host, id);
          const depth = ripple.depthBySpanId.get(id) ?? 1;
          const side = order % 2 === 0 ? 'left' : 'right';
          return from && to ? [{ id, side, d: arc(from.y, to.y, depth, side, span) }] : [];
        }),
      );
    };
    draw();
    window.addEventListener('resize', draw);
    return () => window.removeEventListener('resize', draw);
  }, [cause, view.doc, view.previewStop, view.hostRef]);

  const tag = cause ? view.doc.spans[cause].tag : null;
  return (
    <>
      <svg ref={svg} className="threads" data-live={cause ? '' : undefined} aria-hidden>
        {threads.map((thread, index) => (
          <g
            key={`${thread.id}:${view.previewStop ?? 'rest'}`}
            className={`thread is-${thread.side}`}
            style={{ '--thread-delay': `${index * 70}ms` } as CSSProperties}
          >
            <path className="thread-line" d={thread.d} pathLength={1} />
            <path className="thread-spark" d={thread.d} pathLength={1} />
          </g>
        ))}
      </svg>
      <p className="console-strip" data-live={cause ? '' : undefined} aria-live="polite">
        <span className="console-led" />
        {tag ? `${tag} · ${threads.length} ${COPY.downstream}` : COPY.consoleIdle}
      </p>
    </>
  );
}
