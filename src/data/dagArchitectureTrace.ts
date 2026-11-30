import { cloneNodes } from '../core/engine.ts';
import type { ApertureDocument, ApertureNode, ClaimEdge } from '../core/types.ts';
import { replayPatchKey, type ReplayPatchBank } from '../transport/replay.ts';

const INITIAL_NODES: ApertureNode[] = [
  {
    id: 'n-thesis',
    tag: 'THESIS',
    title: 'Work, Computation, and Architecture Share One Topology',
    isClaim: true,
    stance: 'agreed',
    position: { x: 40, y: 175 },
    levels: {
      0: 'All work and computation form a causal DAG; software architecture should mirror that exact graph.',
      1: 'Every non-trivial engineering effort decomposes into a causal DAG of dependencies, just like compiled computation. Treating architecture as the same explicit graph replaces ad-hoc coordination with inspectable structure.',
      2: 'Linear backlogs and flat service folders hide the real shape of software. Every build, dataflow, and human decision already executes as a causal DAG: upstream invariants unlock downstream work, and cycles signal entangled ownership. When architecture models that graph explicitly from the start, both humans and coding agents can read what blocks what without guessing.',
    },
    concepts: [
      {
        id: 'c-causal-dag',
        term: 'causal DAG',
        lenses: {
          explain:
            'A directed acyclic graph where every edge A -> B means B depends on A being true or complete. Acyclicity guarantees a valid build order and clean blast-radius tracing.',
          counter:
            'Real products occasionally contain tight feedback loops between UX discovery and core data models; forcing a strict DAG too early can hide healthy bidirectional iteration.',
          code: `interface CausalEdge {\n  from: NodeId;\n  to: NodeId;\n  kind: 'premise' | 'supports' | 'elaborates';\n}\n\nconst affected = computeTransitiveRipple(edges, 'n-layers');`,
        },
      },
    ],
  },
  {
    id: 'n-layers',
    tag: 'R0 -> R2',
    title: 'Strictly-Nested Inside-Out Architectural Layers',
    isClaim: true,
    stance: 'agreed',
    position: { x: 300, y: 80 },
    levels: {
      0: 'Build inside-out: freeze R0 / R1 / R2 invariants from the core outward before touching UI.',
      1: 'Structure the system using inside-out layering across R0 / R1 / R2 rings: freeze R0 domain primitives first, wrap them in R1 transport contracts, and only then build R2 interface surfaces.',
      2: 'Strict inside-out layering separates durable truth from volatile presentation. Ring R0 holds pure state transitions and invariants with zero I/O; R1 binds deterministic transports and adapters; R2 renders views and handles user input. Freezing R0 / R1 / R2 from the center outward prevents UI churn from leaking downward into core domain types.',
    },
    concepts: [
      {
        id: 'c-r0-r2',
        term: 'R0 / R1 / R2',
        lenses: {
          explain:
            'Concentric dependency rings: R0 is pure domain logic, R1 is the I/O or transport adapter boundary, and R2 is the presentation shell. Dependencies point strictly inward.',
          counter:
            'When the user-facing interaction is the main unknown, locking R0 first risks designing pristine primitives that miss the actual ergonomic shape required by R2.',
          code: `R0 (src/core/)       -> pure types, DAG math, diffs\nR1 (src/transport/)  -> swappable Replay / MCP adapters\nR2 (src/ui/)         -> interactive semantic zoom view`,
        },
      },
      {
        id: 'c-inside-out',
        term: 'inside-out layering',
        lenses: {
          explain:
            'Starting implementation at the innermost ring so every outer layer compiles against an already-verified contract instead of mocking unstable internals.',
          counter:
            'Outside-in prototyping often exposes missing fields in minutes rather than days, especially for novel spatial or interactive workflows.',
          code: `assertAcyclic(doc.nodes, doc.edges);\nconst next = applyDisputeToDocument(doc, claimId, altId, patches);`,
        },
      },
    ],
    alternatives: [
      {
        id: 'alt-outside-in',
        label: 'Prototype outside-in on recorded fixtures first, then freeze R0',
        summary:
          'Validate the interactive surface against a lightweight recorded fixture before locking R0 core invariants.',
        replacementByLevel: {
          0: 'Prototype outside-in on recorded fixtures first, then extract and freeze R0 once the interaction holds.',
          1: 'Start outside-in on recorded fixtures to prove the R2 interaction loop immediately, then distill the surviving nouns into a frozen R0 / R1 / R2 boundary.',
          2: 'Instead of freezing R0 in the dark, start outside-in with a realistic recorded fixture driving the R2 interface. Watching real interactions exposes which fields belong in the core and which are pure presentation noise. Once the ergonomic loop stabilizes, extract the minimal primitives and freeze the R0 / R1 / R2 rings cleanly.',
        },
      },
    ],
  },
  {
    id: 'n-goals',
    tag: 'LAYER DAG',
    title: 'Goals Form a Dependency DAG Inside Each Layer',
    isClaim: true,
    stance: 'agreed',
    position: { x: 560, y: 40 },
    levels: {
      0: 'Each architectural layer holds a DAG of goals unlocked only after its inner ring freezes.',
      1: 'Within every ring, milestones form a goal DAG whose dependency frontier advances only after the inner layer contract is frozen and verified.',
      2: 'Rather than scattering tickets across a flat sprint board, each ring owns a bounded goal graph. An R1 transport goal explicitly depends on the frozen R0 schema goal, and an R2 interaction goal depends on both. This dependency frontier keeps every active goal grounded in already-settled upstream types.',
    },
    concepts: [
      {
        id: 'c-frontier',
        term: 'dependency frontier',
        lenses: {
          explain:
            'The set of nodes whose upstream prerequisites are all satisfied, representing the exact work that is safe to start right now.',
          counter:
            'Strict frontiers can starve fast teams waiting on a single slow upstream sign-off if no fixture or stub contract exists.',
          code: `function readyNodes(nodes: Node[], done: Set<string>, edges: Edge[]) {\n  return nodes.filter((n) =>\n    edges.filter((e) => e.to === n.id).every((e) => done.has(e.from))\n  );\n}`,
        },
      },
    ],
  },
  {
    id: 'n-tasks',
    tag: 'TASK DAG',
    title: 'Strict Topological Execution Inside Each Goal',
    isClaim: true,
    stance: 'agreed',
    position: { x: 560, y: 250 },
    levels: {
      0: 'Execute tasks inside each goal strictly in topological order so every step reads verified inputs.',
      1: 'Inside each goal, tasks execute strictly in topological order with zero speculative branch overlap until upstream outputs pass verification.',
      2: 'Decomposing a goal into a task DAG guarantees deterministic handoffs. Each worker consumes only completed, verified artifacts from its immediate predecessors in topological order. Avoiding any speculative branch eliminates wasted rework when an upstream interface shifts mid-flight.',
    },
    concepts: [
      {
        id: 'c-topo-order',
        term: 'topological order',
        lenses: {
          explain:
            'A linear ordering of DAG nodes such that for every directed edge u -> v, node u completes before node v begins.',
          counter:
            'Pure topological scheduling leaves idle capacity whenever a downstream task only depends on a stable subset of its predecessor.',
          code: `while (queue.length > 0) {\n  const id = queue.shift()!;\n  order.push(id);\n  for (const next of outgoing.get(id) ?? []) {\n    if (--inDegree[next] === 0) queue.push(next);\n  }\n}`,
        },
      },
      {
        id: 'c-speculative',
        term: 'speculative branch',
        lenses: {
          explain:
            'Starting a downstream task against a provisional contract before its upstream producer finishes, with an explicit plan to reconcile or roll back.',
          counter:
            'If the provisional contract changes twice, speculative branches burn tokens and merge effort faster than waiting for the upstream check.',
          code: `const branch = spawnSpeculative(task, frozenInterface);\nif (!verifyContract(branch.output, upstream.contract)) {\n  rollback(branch.id);\n}`,
        },
      },
    ],
    alternatives: [
      {
        id: 'alt-speculative',
        label: 'Allow speculative parallel branches with automated rollback on stable contracts',
        summary:
          'Launch downstream tasks early against versioned contracts and auto-rollback only if the contract breaks.',
        replacementByLevel: {
          0: 'Run speculative parallel branches against stable contracts and roll back automatically on drift.',
          1: 'Inside each goal, allow a speculative branch to start ahead of strict topological order whenever the shared contract is versioned, backed by automated rollback on mismatch.',
          2: 'Strict topological order is safe but leaves wall-clock latency on the table when contracts rarely break. Allowing a speculative branch to run in an isolated workspace against a pinned schema unlocks early parallelism, while automated contract checks discard and replay the branch only on actual upstream drift.',
        },
      },
    ],
  },
  {
    id: 'n-parallel',
    tag: 'CONCURRENCY',
    title: 'Frontier Parallelism & Deterministic Verification',
    isClaim: true,
    stance: 'agreed',
    position: { x: 825, y: 150 },
    levels: {
      0: 'Independent siblings run in parallel and merge only after a fast deterministic oracle passes.',
      1: 'All sibling tasks on the active frontier run concurrently in isolated workspaces, gated only by a fast deterministic oracle before merging.',
      2: 'Because strict topological edges isolate independent branches, every task sitting on the current frontier can execute concurrently across separate workers without merge conflicts. Each worker proves its output against a sub-five-second deterministic oracle before advancing the frontier to the next layer.',
    },
    concepts: [
      {
        id: 'c-oracle',
        term: 'deterministic oracle',
        lenses: {
          explain:
            'A fast, repeatable check (typecheck, invariant assertions, fixture replay) that gives an unambiguous pass or fail with zero flakiness.',
          counter:
            'Deterministic checks catch structural regressions instantly, but visual polish and product taste still require human or high-judgment review.',
          code: `assertAcyclic(doc.nodes, doc.edges);\nassert.equal(transport.callCount, 0);\nassert.deepEqual(undoDocument(applied).nodes, baseline.nodes);`,
        },
      },
    ],
  },
  {
    id: 'n-progress',
    tag: 'TELEMETRY',
    title: 'Real-Time DAG Progress Visualization',
    isClaim: true,
    stance: 'agreed',
    position: { x: 1085, y: 150 },
    levels: {
      0: 'Visualize live agent work directly on the architecture DAG along its critical path.',
      1: 'Because code, goals, and tasks share one DAG, real-time agent progress renders directly on the architecture map, highlighting the active critical path.',
      2: 'Status updates stop being chat scroll when execution maps one-to-one onto the architecture graph. Operators watch R0 -> R2 rings lock in sequence, see which frontier tasks are executing in parallel, and trace bottlenecks directly along the critical path without reading raw logs.',
    },
    concepts: [
      {
        id: 'c-critical-path',
        term: 'critical path',
        lenses: {
          explain:
            'The longest chain of dependent nodes from start to finish; shortening any node on this path reduces total delivery time.',
          counter:
            'In agent-driven builds, verification bottlenecks and human review pauses often dominate wall-clock time more than raw task depth.',
          code: `const longestPath = (id: string): number =>\n  cost[id] + Math.max(0, ...children(id).map(longestPath));`,
        },
      },
    ],
  },
];

const INITIAL_EDGES: ClaimEdge[] = [
  { id: 'e-thesis-layers', from: 'n-thesis', to: 'n-layers', kind: 'premise', label: 'grounds' },
  { id: 'e-layers-goals', from: 'n-layers', to: 'n-goals', kind: 'premise', label: 'scopes' },
  { id: 'e-goals-tasks', from: 'n-goals', to: 'n-tasks', kind: 'premise', label: 'decomposes' },
  { id: 'e-tasks-parallel', from: 'n-tasks', to: 'n-parallel', kind: 'premise', label: 'schedules' },
  { id: 'e-parallel-progress', from: 'n-parallel', to: 'n-progress', kind: 'supports', label: 'streams' },
  { id: 'e-layers-progress', from: 'n-layers', to: 'n-progress', kind: 'elaborates', label: 'anchors' },
  { id: 'e-tasks-progress', from: 'n-tasks', to: 'n-progress', kind: 'supports', label: 'reports' },
];

const nodeById = new Map(INITIAL_NODES.map((n) => [n.id, n]));

export const DAG_ARCHITECTURE_PATCH_BANK: ReplayPatchBank = {
  [replayPatchKey('n-layers', 'alt-outside-in')]: [
    {
      id: 'p-outside-in-goals',
      targetNodeId: 'n-goals',
      causeClaimId: 'n-layers',
      causeEdgeIds: ['e-layers-goals'],
      reason: 'Outside-in fixtures decouple R2 interaction goals from waiting on a frozen R0 core.',
      beforeByLevel: { ...nodeById.get('n-goals')!.levels },
      afterByLevel: {
        0: 'Each architectural layer holds a DAG of goals where R2 fixture prototypes unlock R0 extraction.',
        1: 'Within every ring, milestones form a goal DAG whose dependency frontier starts with a fixture-backed R2 prototype and converges back into a frozen R0 contract.',
        2: 'Rather than waiting for an untested R0 freeze, each ring owns a goal graph anchored by a recorded fixture. An R2 interaction goal runs first against the replay adapter, revealing the exact primitives needed before the R0 schema goal locks down.',
      },
      state: 'proposed',
    },
    {
      id: 'p-outside-in-tasks',
      targetNodeId: 'n-tasks',
      causeClaimId: 'n-layers',
      causeEdgeIds: ['e-layers-goals', 'e-goals-tasks'],
      reason: 'Fixture-first prototyping lets UI and core tasks overlap via a shared recorded trace.',
      beforeByLevel: { ...nodeById.get('n-tasks')!.levels },
      afterByLevel: {
        0: 'Execute tasks in topological order around a shared fixture so UI validation informs core tasks.',
        1: 'Inside each goal, tasks run in topological order anchored to a recorded fixture, letting surface validation inform core extraction before final lock.',
        2: 'Decomposing a goal around a recorded fixture keeps handoffs deterministic while inverting the starting point. Interface tasks consume the fixture immediately, and core extraction tasks follow in topological order once real usage confirms which invariants matter.',
      },
      state: 'proposed',
    },
    {
      id: 'p-outside-in-progress',
      targetNodeId: 'n-progress',
      causeClaimId: 'n-layers',
      causeEdgeIds: ['e-layers-progress'],
      reason: 'Progress visualization now highlights fixture convergence from R2 back into R0.',
      beforeByLevel: { ...nodeById.get('n-progress')!.levels },
      afterByLevel: {
        0: 'Visualize live agent work as R2 fixtures converge inward onto R0 along the critical path.',
        1: 'Because fixtures, goals, and tasks share one DAG, real-time agent progress renders outside-in convergence from R2 prototypes to frozen R0 primitives along the critical path.',
        2: 'Status updates stop being chat scroll when execution maps directly onto the architecture graph. Operators watch R2 prototypes validate against recorded fixtures first, then see R0 contracts crystallize along the critical path without reading raw logs.',
      },
      state: 'proposed',
    },
  ],
  [replayPatchKey('n-tasks', 'alt-speculative')]: [
    {
      id: 'p-speculative-parallel',
      targetNodeId: 'n-parallel',
      causeClaimId: 'n-tasks',
      causeEdgeIds: ['e-tasks-parallel'],
      reason: 'Speculative branches expand concurrency beyond the strict frontier with rollback guards.',
      beforeByLevel: { ...nodeById.get('n-parallel')!.levels },
      afterByLevel: {
        0: 'Frontier and speculative branches run in parallel, gated by a deterministic oracle with rollback.',
        1: 'Both frontier siblings and speculative downstream branches run concurrently in isolated workspaces, gated by a fast deterministic oracle that auto-rolls back any contract drift.',
        2: 'Allowing speculative branches expands concurrency past the strict topological frontier. Isolated workers build downstream steps against pinned contracts while a sub-five-second deterministic oracle continuously verifies compatibility and rolls back only branches invalidated by upstream drift.',
      },
      state: 'proposed',
    },
    {
      id: 'p-speculative-progress',
      targetNodeId: 'n-progress',
      causeClaimId: 'n-tasks',
      causeEdgeIds: ['e-tasks-progress', 'e-parallel-progress'],
      reason: 'Telemetry must distinguish committed frontier nodes from speculative in-flight branches.',
      beforeByLevel: { ...nodeById.get('n-progress')!.levels },
      afterByLevel: {
        0: 'Visualize committed frontier nodes alongside speculative branches and rollbacks on the critical path.',
        1: 'Real-time agent progress renders directly on the architecture map, distinguishing committed frontier nodes from speculative branches and rollback events along the critical path.',
        2: 'Status updates stop being chat scroll when execution maps one-to-one onto the architecture graph. Operators distinguish committed R0 -> R2 rings from dashed speculative branches in flight, spotting rollback events and true bottlenecks along the critical path at a glance.',
      },
      state: 'proposed',
    },
  ],
};

export function createDagArchitectureDocument(): ApertureDocument {
  return {
    id: 'doc-dag-architecture',
    prompt: 'All work is DAG-structured, as is all computation. Software architecture should be too.',
    subtitle: 'Interactive multi-resolution synthesis backed by a live causal claim graph.',
    sourceAttribution: 'Recorded trace · DAG-structured software architecture',
    nodes: cloneNodes(INITIAL_NODES),
    edges: INITIAL_EDGES.map((e) => ({ ...e })),
    patches: [],
    history: [],
  };
}
