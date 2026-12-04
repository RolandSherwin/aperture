import type { ForkStage } from '../core/forkResearch.ts';
import type { SideBranchSourceKind } from '../core/types.ts';
import type { RadialSector } from './radialSectors.ts';

export type DialMode = 'steer' | 'direct';

export type StageMode = 'live' | 'demo';

export const COPY = {
  keep: 'Keep',
  revert: 'Revert',
  was: 'Was',
  shiftPeek: 'This sentence shifted: peek at what it said before',
  keepAll: 'Keep all',
  revertAll: 'Revert all',
  undo: 'Undo',
  reset: 'Reset',
  lightTheme: 'Light',
  darkTheme: 'Dark',
  asWritten: 'As written',
  modes: { steer: 'Steer', direct: 'Direct' } satisfies Record<DialMode, string>,
  modeGroup: 'Dial mode',
  steerLabel: 'Premise dial',
  objectionPlaceholder: 'Object in your own words…',
  objectionLabel: 'Your objection to this premise',
  directionPlaceholder: 'Direct this sentence in your own words…',
  directionLabel: 'Your direction for this sentence',
  nothingToUnfold: 'Nothing here is left to unfold',
  rippleReview: 'Ripple review',
  documentControls: 'Document',
  downstream: 'downstream',
  cue: 'Hold Ctrl anywhere to open the radial dial',
  radialLabel: 'Radial dial',
  radialSectors: {
    expand: 'Expand',
    redirect: 'Redirect',
    condense: 'Condense',
    fork: 'Fork',
  } satisfies Record<RadialSector, string>,
  radialActions: {
    expand: ['Clarify', 'Deep dive'],
    redirect: ['Redirect'],
    condense: ['Tighten', 'Single statement'],
    fork: ['Fork & research'],
  } satisfies Record<RadialSector, readonly string[]>,
  radialHeld: 'Flick, then release Ctrl',
  radialPinned: 'Choose a sector',
  forkStages: {
    forking: 'Forking main context…',
    checking: 'Checking benchmarks & docs…',
    folding: 'Folding verified insight…',
  } satisfies Record<ForkStage, string>,
  forkReceipt: 'Folded from a side branch: peek at its research',
  sideBranch: 'Side branch',
  sideBranchAsked: 'Asked',
  sideBranchThread: 'Isolated thread',
  sideBranchSources: 'Checked',
  sideBranchKept: 'tokens kept out of the main context',
  sideBranchFolded: 'Folded',
  sourceKinds: {
    docs: 'Docs',
    benchmark: 'Benchmark',
    paper: 'Paper',
    tool: 'Tool',
  } satisfies Record<SideBranchSourceKind, string>,
  revertFold: 'Revert fold',
  closeDrawer: 'Close',
  modesLabel: 'Transport',
  stageModes: { live: 'Live', demo: 'Demo' } satisfies Record<StageMode, string>,
  thinking: 'Thinking…',
  askLabel: 'Ask any question to generate a new living paragraph',
  askPlaceholder: 'Ask anything, then press Enter…',
} as const;
