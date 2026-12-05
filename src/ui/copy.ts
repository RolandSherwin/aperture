import type { OpKind } from '../core/opQueue.ts';
import type { ZoomDirection } from '../core/zoom.ts';

export type StageMode = 'live' | 'demo';

export const COPY = {
  undo: 'Undo',
  reset: 'Reset',
  lightTheme: 'Light',
  darkTheme: 'Dark',
  documentControls: 'Plan controls',
  modesLabel: 'Model source',
  stageModes: { live: 'Live', demo: 'Demo' } satisfies Record<StageMode, string>,
  opStages: {
    'zoom-in': 'Zooming in',
    'zoom-out': 'Zooming out',
    reconcile: 'Reconciling plan',
    generate: 'Writing plan',
  } satisfies Record<OpKind, string>,
  escToCancel: 'Esc to cancel',
  timedOut: 'The live model took over 25s, so it was stopped and your plan is unchanged',
  switchToDemo: 'Switch to Demo',
  askPlaceholder: 'Ask or paste a plan…',
  askLabel: 'Ask for a new living plan',
  askDemo: 'Demo replays the recorded plan; switch to Live to plan anything',
  zoom: { in: 'Zoom in', out: 'Zoom out' } satisfies Record<ZoomDirection, string>,
  zoomKeys: { in: ']', out: '[' } satisfies Record<ZoomDirection, string>,
  selectionBar: 'Selection actions',
  thoughtPlaceholder: 'Tell it what you think…',
  thoughtLabel: 'Tell it what you think about the selection, then press Enter to reconcile the plan',
  alreadyOneSentence: 'The plan is already one sentence',
  planLabel: 'Living plan',
} as const;
