import { Fragment, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { ApertureDocument, InlineRipplePatch, SpanId } from '../core/types.ts';
import { COPY } from './copy.ts';
import { KineticProse } from './KineticProse.tsx';
import { SpanProse } from './SpanProse.tsx';

interface LivingParagraphProps {
  doc: ApertureDocument;
  hostRef: RefObject<HTMLParagraphElement | null>;
  pending: Map<SpanId, InlineRipplePatch>;
  morphs: Map<SpanId, string>;
  wash: Map<SpanId, number>;
  steering: { spanId: SpanId; capsule: ReactNode } | null;
  onPremise: (spanId: SpanId) => void;
  onResolve: (patchId: string, decision: 'accepted' | 'rejected') => void;
}

interface RippleActionsProps {
  patch: InlineRipplePatch;
  rippleStyle: CSSProperties;
  onResolve: LivingParagraphProps['onResolve'];
}

function RippleActions({ patch, rippleStyle, onResolve }: RippleActionsProps) {
  return (
    <span className="ripple-actions" style={rippleStyle} data-control="" data-ripple-review="" role="group" aria-label={COPY.rippleReview}>
      <button type="button" className="quiet-button" onClick={() => onResolve(patch.id, 'accepted')}>
        {COPY.keep}
      </button>
      <button type="button" className="quiet-button" onClick={() => onResolve(patch.id, 'rejected')}>
        {COPY.revert}
      </button>
    </span>
  );
}

export function LivingParagraph({ doc, hostRef, pending, morphs, wash, steering, onPremise, onResolve }: LivingParagraphProps) {
  return (
    <KineticProse hostRef={hostRef} changes={[doc, pending, morphs, steering?.spanId]}>
      {doc.rootIds.map((id, index) => {
        const patch = pending.get(id);
        const order = wash.get(id);
        const premise = doc.spans[id].alternatives.length > 0;
        const openSteer = () => {
          if (window.getSelection()?.isCollapsed !== false) onPremise(id);
        };
        const steerByKey = (event: KeyboardEvent<HTMLSpanElement>) => {
          if (event.target !== event.currentTarget || (event.key !== 'Enter' && event.key !== ' ')) return;
          event.preventDefault();
          onPremise(id);
        };
        const rippleStyle = { '--ripple-order': order ?? 0 } as CSSProperties;
        const className = [
          'sentence',
          premise ? 'is-premise' : '',
          order === undefined ? '' : 'is-washed',
          steering?.spanId === id ? 'is-steering' : '',
        ].join(' ');
        return (
          <Fragment key={id}>
            {index > 0 && ' '}
            <span
              className={className}
              style={rippleStyle}
              title={patch?.reason ?? (premise ? COPY.steerPremise : undefined)}
              tabIndex={premise ? 0 : undefined}
              onClick={premise ? openSteer : undefined}
              onKeyDown={premise ? steerByKey : undefined}
            >
              <SpanProse doc={doc} spanId={id} pending={pending} morphs={morphs} />
            </span>
            {patch && <RippleActions patch={patch} rippleStyle={rippleStyle} onResolve={onResolve} />}
            {steering?.spanId === id && steering.capsule}
          </Fragment>
        );
      })}
    </KineticProse>
  );
}
