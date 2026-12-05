import type { RefObject } from 'react';
import type { LivingPlan, ParagraphId } from '../core/plan.ts';
import { COPY } from './copy.ts';
import { KineticProse, Words } from './KineticProse.tsx';

interface PlanProseProps {
  plan: LivingPlan;
  hostRef: RefObject<HTMLDivElement | null>;
  selectedIds: readonly ParagraphId[];
}

export function PlanProse({ plan, hostRef, selectedIds }: PlanProseProps) {
  return (
    <KineticProse hostRef={hostRef} label={COPY.planLabel} changes={[plan.paragraphs]}>
      {plan.paragraphs.map((paragraph) => (
        <p
          key={paragraph.id}
          className="paragraph"
          data-paragraph={paragraph.id}
          data-selected={selectedIds.includes(paragraph.id) || undefined}
        >
          <Words text={paragraph.text} />
        </p>
      ))}
    </KineticProse>
  );
}
