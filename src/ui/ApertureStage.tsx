import { useCallback, useEffect, useRef, useState } from 'react';
import type { ZoomDirection } from '../core/zoom.ts';
import { createCollabPlan } from '../data/collabPlan.ts';
import { COPY, type StageMode } from './copy.ts';
import { clearSelection, isTyping, readSelection, type PlanSelection } from './domSelection.ts';
import { PlanProse } from './PlanProse.tsx';
import { PromptLine } from './PromptLine.tsx';
import { QuietFooter, type Theme } from './QuietFooter.tsx';
import { SelectionBar } from './SelectionBar.tsx';
import { useHeightGlide } from './useHeightGlide.ts';
import { useOpInk } from './useOpInk.ts';
import { usePinch } from './usePinch.ts';
import { usePlanSession } from './usePlanSession.ts';
import { useStageMode } from './useStageMode.ts';

const PLAN_ZOOM_KEYS: Record<string, ZoomDirection> = { [COPY.zoomKeys.in]: 'in', [COPY.zoomKeys.out]: 'out' };

export function ApertureStage() {
  const { mode, setMode, write, transport } = useStageMode();
  const session = usePlanSession(createCollabPlan, transport);
  const { plan, ops, landing, zoom, cancel, undo } = session;
  const [theme, setTheme] = useState<Theme>('dark');
  const [selection, setSelection] = useState<PlanSelection | null>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const glideRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useHeightGlide(glideRef, plan);
  useOpInk(hostRef, ops, landing, plan);
  usePinch((direction) => void zoom('plan', direction));

  const dismiss = useCallback(() => {
    clearSelection();
    setSelection(null);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    const follow = () => {
      const host = hostRef.current;
      const next = host && readSelection(host);
      if (next) setSelection(next);
      else if (!barRef.current?.contains(document.activeElement)) setSelection(null);
    };
    document.addEventListener('selectionchange', follow);
    return () => document.removeEventListener('selectionchange', follow);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        cancel();
        dismiss();
        return;
      }
      if (isTyping(event.target)) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault();
        undo();
        return;
      }
      const direction = PLAN_ZOOM_KEYS[event.key];
      if (direction && !event.metaKey && !event.ctrlKey && !event.altKey) void zoom('plan', direction);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cancel, dismiss, undo, zoom]);

  const ask = (question: string) => {
    if (mode !== 'live') session.notify(COPY.askDemo);
    else void session.generate((signal) => write(question, signal));
  };

  const switchMode = (next: StageMode) => {
    if (next === mode) return;
    setMode(next);
    dismiss();
    if (next === 'demo') session.restart(createCollabPlan());
  };

  return (
    <div className="stage">
      <main className="column">
        <PromptLine busy={ops.some((op) => op.kind === 'generate')} onAsk={ask} />
        <h1 className="plan-title">{plan.prompt}</h1>
        <div ref={glideRef} className="glide">
          <PlanProse plan={plan} hostRef={hostRef} selectedIds={selection?.ids ?? []} />
        </div>
      </main>
      {selection && (
        <SelectionBar
          selection={selection}
          containerRef={barRef}
          onZoom={(direction) => {
            void zoom(selection.ids, direction);
            dismiss();
          }}
          onReconcile={(thought) => {
            void session.reconcile(selection.ids, selection.highlight, thought);
            dismiss();
          }}
          onClose={dismiss}
        />
      )}
      <QuietFooter
        canUndo={session.canUndo}
        theme={theme}
        notice={session.notice}
        ops={ops}
        mode={mode}
        onUndo={undo}
        onReset={() => {
          dismiss();
          session.reset();
        }}
        onTheme={() => setTheme((current) => (current === 'dark' ? 'light' : 'dark'))}
        onMode={switchMode}
      />
    </div>
  );
}
