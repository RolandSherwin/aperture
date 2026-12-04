import { Fragment, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { ForkBoard } from '../core/forkResearch.ts';
import type { ApertureDocument, InlineRipplePatch, SideBranchFold, SpanId } from '../core/types.ts';
import { ForkOrbit } from './ForkOrbit.tsx';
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
  beamId: SpanId | null;
  forks: ForkBoard;
  folds: Map<SpanId, SideBranchFold[]>;
  steering: { spanId: SpanId; capsule: ReactNode } | null;
  onResolve: (patchId: string, decision: 'accepted' | 'rejected') => void;
  onPeek: (foldId: string) => void;
}

export function LivingParagraph({
  doc,
  roots,
  hostRef,
  pending,
  morphs,
  shifted,
  wash,
  beamId,
  forks,
  folds,
  steering,
  onResolve,
  onPeek,
}: LivingParagraphProps) {
  return (
    <KineticProse hostRef={hostRef} changes={[doc, roots, pending, morphs, steering?.spanId]}>
      {roots.map((id, index) => {
        const patch = pending.get(id);
        const order = wash.get(id);
        const rippleStyle = { '--ripple-order': order ?? 0 } as CSSProperties;
        const className = [
          'sentence',
          order === undefined ? '' : 'is-washed',
          shifted.has(id) ? 'is-shifted' : '',
          beamId === id ? 'is-beamed' : '',
        ].join(' ');
        return (
          <Fragment key={id}>
            {index > 0 && ' '}
            {patch && <ShiftMark patch={patch} rippleStyle={rippleStyle} onResolve={onResolve} />}
            <ForkOrbit stage={forks[id]} folds={folds.get(id)} onPeek={onPeek} />
            <span data-sentence={id} className={className} style={rippleStyle} tabIndex={0}>
              <SpanProse doc={doc} spanId={id} pending={pending} morphs={morphs} />
            </span>
            {steering?.spanId === id && steering.capsule}
          </Fragment>
        );
      })}
    </KineticProse>
  );
}
