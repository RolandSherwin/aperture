import { createApertureDocument } from '../core/document.ts';
import type { ApertureDocument, CausalEdge, SpanNode } from '../core/types.ts';
import type { ReplayRecording } from '../transport/replay.ts';

const SPANS: SpanNode[] = [
  {
    id: 'n-thesis',
    tag: 'THESIS',
    title: 'Work, Computation, and Architecture Share One Topology',
    text: 'Every non-trivial engineering effort decomposes into a causal DAG of dependencies, just like compiled computation. Treating architecture as the same explicit graph replaces ad-hoc coordination with inspectable structure.',
    anchors: [],
    alternatives: [],
  },
  {
    id: 'n-layers',
    tag: 'R0 -> R2',
    title: 'Strictly-Nested Inside-Out Architectural Layers',
    text: 'Structure the system using inside-out layering across R0 / R1 / R2 rings: freeze R0 domain primitives first, wrap them in R1 transport contracts, and only then build R2 interface surfaces.',
    anchors: [],
    alternatives: [
      {
        id: 'alt-outside-in',
        label: 'Prototype outside-in on recorded fixtures first, then freeze R0',
        summary:
          'Validate the interactive surface against a lightweight recorded fixture before locking R0 core invariants.',
      },
    ],
  },
  {
    id: 'n-goals',
    tag: 'LAYER DAG',
    title: 'Goals Form a Dependency DAG Inside Each Layer',
    text: 'Within every ring, milestones form a goal DAG whose dependency frontier advances only after the inner layer contract is frozen and verified.',
    anchors: [],
    alternatives: [],
  },
  {
    id: 'n-tasks',
    tag: 'TASK DAG',
    title: 'Strict Topological Execution Inside Each Goal',
    text: 'Inside each goal, tasks execute strictly in topological order with zero speculative branch overlap until upstream outputs pass verification.',
    anchors: [],
    alternatives: [
      {
        id: 'alt-speculative',
        label: 'Allow speculative parallel branches with automated rollback on stable contracts',
        summary:
          'Launch downstream tasks early against versioned contracts and auto-rollback only if the contract breaks.',
      },
    ],
  },
  {
    id: 'n-parallel',
    tag: 'CONCURRENCY',
    title: 'Frontier Parallelism & Deterministic Verification',
    text: 'All sibling tasks on the active frontier run concurrently in isolated workspaces, gated only by a fast deterministic oracle before merging.',
    anchors: [],
    alternatives: [],
  },
  {
    id: 'n-progress',
    tag: 'TELEMETRY',
    title: 'Real-Time DAG Progress Visualization',
    text: 'Because code, goals, and tasks share one DAG, real-time agent progress renders directly on the architecture map, highlighting the active critical path.',
    anchors: [],
    alternatives: [],
  },
];

const EDGES: CausalEdge[] = [
  { id: 'e-thesis-layers', from: 'n-thesis', to: 'n-layers', kind: 'premise', label: 'grounds' },
  { id: 'e-layers-goals', from: 'n-layers', to: 'n-goals', kind: 'premise', label: 'scopes' },
  { id: 'e-goals-tasks', from: 'n-goals', to: 'n-tasks', kind: 'premise', label: 'decomposes' },
  { id: 'e-tasks-parallel', from: 'n-tasks', to: 'n-parallel', kind: 'premise', label: 'schedules' },
  { id: 'e-parallel-progress', from: 'n-parallel', to: 'n-progress', kind: 'supports', label: 'streams' },
  { id: 'e-layers-progress', from: 'n-layers', to: 'n-progress', kind: 'elaborates', label: 'anchors' },
  { id: 'e-tasks-progress', from: 'n-tasks', to: 'n-progress', kind: 'supports', label: 'reports' },
];

export const DAG_ARCHITECTURE_RECORDING: ReplayRecording = {
  ripples: {
    'n-layers::alt-outside-in': [
      {
        targetSpanId: 'n-goals',
        reason: 'Outside-in fixtures decouple R2 interaction goals from waiting on a frozen R0 core.',
        after:
          'Within every ring, milestones form a goal DAG whose dependency frontier starts with a fixture-backed R2 prototype and converges back into a frozen R0 contract.',
      },
      {
        targetSpanId: 'n-tasks',
        reason: 'Fixture-first prototyping lets UI and core tasks overlap via a shared recorded trace.',
        after:
          'Inside each goal, tasks run in topological order anchored to a recorded fixture, letting surface validation inform core extraction before final lock.',
      },
      {
        targetSpanId: 'n-progress',
        reason: 'Progress visualization now highlights fixture convergence from R2 back into R0.',
        after:
          'Because fixtures, goals, and tasks share one DAG, real-time agent progress renders outside-in convergence from R2 prototypes to frozen R0 primitives along the critical path.',
      },
    ],
    'n-tasks::alt-speculative': [
      {
        targetSpanId: 'n-parallel',
        reason: 'Speculative branches expand concurrency beyond the strict frontier with rollback guards.',
        after:
          'Both frontier siblings and speculative downstream branches run concurrently in isolated workspaces, gated by a fast deterministic oracle that auto-rolls back any contract drift.',
      },
      {
        targetSpanId: 'n-progress',
        reason: 'Telemetry must distinguish committed frontier nodes from speculative in-flight branches.',
        after:
          'Real-time agent progress renders directly on the architecture map, distinguishing committed frontier nodes from speculative branches and rollback events along the critical path.',
      },
    ],
  },
  expansions: {
    'causal dag':
      'A directed acyclic graph where every edge A -> B means B depends on A being true or complete. Acyclicity guarantees a valid build order and clean blast-radius tracing.',
    'r0 / r1 / r2':
      'Concentric dependency rings: R0 is pure domain logic, R1 is the I/O or transport adapter boundary, and R2 is the presentation shell. Dependencies point strictly inward.',
    'inside-out layering':
      'Starting implementation at the innermost ring so every outer layer compiles against an already-verified contract instead of mocking unstable internals.',
    'dependency frontier':
      'The set of nodes whose upstream prerequisites are all satisfied, representing the exact work that is safe to start right now.',
    'topological order':
      'A linear ordering of DAG nodes such that for every directed edge u -> v, node u completes before node v begins.',
    'speculative branch':
      'Starting a downstream task against a provisional contract before its upstream producer finishes, with an explicit plan to reconcile or roll back.',
    'deterministic oracle':
      'A fast, repeatable check (typecheck, invariant assertions, fixture replay) that gives an unambiguous pass or fail with zero flakiness.',
    'critical path':
      'The longest chain of dependent nodes from start to finish; shortening any node on this path reduces total delivery time.',
  },
};

export function createDagArchitectureDocument(): ApertureDocument {
  return createApertureDocument({
    id: 'doc-dag-architecture',
    prompt: 'All work is DAG-structured, as is all computation. Software architecture should be too.',
    subtitle: 'Interactive multi-resolution synthesis backed by a live causal claim graph.',
    sourceAttribution: 'Recorded trace · DAG-structured software architecture',
    rootIds: SPANS.map((span) => span.id),
    spans: SPANS.map((span) => ({ ...span, anchors: [], alternatives: [...span.alternatives] })),
    edges: EDGES.map((edge) => ({ ...edge })),
  });
}
