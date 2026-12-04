import { Fragment, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { ApertureDocument, InlineRipplePatch, SpanId } from '../core/types.ts';
import { COPY, type DialMode } from './copy.ts';
import { KineticProse } from './KineticProse.tsx';
import { ShiftMark } from './ShiftMark.tsx';
import { SpanProse } from './SpanProse.tsx';

interface LivingParagraphProps {
  doc: ApertureDocument;
  roots: SpanId[];
  hostRef: RefObject<HTMLParagraphElement | null>;
  pending: Map<SpanId, InlineRipplePatch>;
  morphs: Map<SpanId, string>;
  shifted: ReadonlySet<SpanId>;
  wash: Map<SpanId, number>;
  steering: { spanId: SpanId; capsule: ReactNode } | null;
  onSummon: (spanId: SpanId, mode: DialMode) => void;
  onResolve: (patchId: string, decision: 'accepted' | 'rejected') => void;
}

export function LivingParagraph({ doc, roots, hostRef, pending, morphs, shifted, wash, steering, onSummon, onResolve }: LivingParagraphProps) {
  return (
    <KineticProse hostRef={hostRef} changes={[doc, roots, pending, morphs, steering?.spanId]}>
      {roots.map((id, index) => {
        const patch = pending.get(id);
        const order = wash.get(id);
        const premise = doc.spans[id].alternatives.length > 0;
        const mode: DialMode = premise ? 'steer' : 'zoom';
        const openSteer = () => {
          if (window.getSelection()?.isCollapsed !== false) onSummon(id, mode);
        };
        const summonByKey = (event: KeyboardEvent<HTMLSpanElement>) => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          onSummon(id, mode);
        };
        const rippleStyle = { '--ripple-order': order ?? 0 } as CSSProperties;
        const className = [
          'sentence',
          premise ? 'is-premise' : '',
          order === undefined ? '' : 'is-washed',
          shifted.has(id) ? 'is-shifted' : '',
          steering?.spanId === id ? 'is-steering' : '',
        ].join(' ');
        return (
          <Fragment key={id}>
            {index > 0 && ' '}
            {patch && <ShiftMark patch={patch} rippleStyle={rippleStyle} onResolve={onResolve} />}
            <span
              data-sentence={id}
              className={className}
              style={rippleStyle}
              title={premise ? COPY.steerPremise : undefined}
              tabIndex={0}
              onClick={premise ? openSteer : undefined}
              onKeyDown={summonByKey}
            >
              <SpanProse doc={doc} spanId={id} pending={pending} morphs={morphs} />
            </span>
            {steering?.spanId === id && steering.capsule}
          </Fragment>
        );
      })}
    </KineticProse>
  );
}
