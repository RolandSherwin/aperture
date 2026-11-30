export const DAG_ARCHITECTURE_EXPANSIONS: Record<string, string> = {
  'non-trivial engineering effort':
    'anything larger than a one-line fix, where at least one piece of work has to wait on another',
  'causal dag':
    'a directed acyclic graph in which an edge records that one piece of work cannot finish until another has',
  'directed acyclic graph':
    'a graph in which every edge points one way and no path ever loops back, so some valid build order always exists',
  'every edge':
    'each arrow from a producer to its consumer, which is exactly what a reviewer traces to find the blast radius of a change',
  'blast radius': 'everything downstream that a single change can break',
  'build order': 'a sequence in which nothing starts before the things it depends on are done',
  dependencies: 'the facts, interfaces, and outputs each step must have in hand before it can begin',
  'compiled computation':
    'which a compiler already lowers into a dataflow graph before it schedules a single instruction',
  'dataflow graph': 'a graph whose edges carry values from the operation that computes them to the ones that consume them',
  'explicit graph': "one written down as data, where tools can query it, rather than kept in people's heads",
  'ad-hoc coordination':
    'the standups, pings, and tribal knowledge a team leans on when the real dependencies are invisible',
  'inspectable structure':
    'a map that anyone, human or agent, can read to see what is blocked, what is safe to start, and why',
  'inside-out layering':
    'building the innermost ring first, so every outer layer compiles against a contract that is already verified',
  'r0 / r1 / r2':
    'three concentric rings, with R0 as pure domain logic, R1 as the transport boundary, and R2 as the interface, where every dependency points inward',
  'r0 domain primitives':
    'the handful of types and invariants that would still hold if the interface and the network vanished',
  'r1 transport contracts':
    'the typed seam through which the core talks to storage, the network, or a model, and nothing else',
  'r2 interface surfaces': 'the screens, commands, and gestures a person actually touches',
  'concentric rings': 'layers nested like an onion, each allowed to know only about the ones inside it',
  freeze: 'stop changing their shape, so everything built on top can rely on it',
  milestones: 'checkpoints a user could actually notice, each one shippable on its own',
  'goal dag': "a graph of milestones in which an edge means one goal needs another's result before it can be met",
  'dependency frontier':
    'the set of goals whose prerequisites are all met, which is exactly the work that is safe to start right now',
  'inner layer contract': 'the interface the ring beneath exposes, including every invariant it promises to keep',
  'frozen and verified': "locked against change and proven by a deterministic oracle, not by anyone's say-so",
  'topological order': 'a sequence in which every task runs only after everything it depends on has finished',
  'speculative branch overlap': 'starting downstream work on a guess about an upstream result that has not landed yet',
  'speculative branch': 'a downstream task started against a provisional contract, with a plan to reconcile or roll back',
  'upstream outputs': 'the artifacts, types, and data that earlier tasks hand forward',
  'pass verification': 'clear the same fast, repeatable checks every time, with no human judgment in the loop',
  'sibling tasks': "tasks that share a parent goal but not each other's outputs, so neither can block the other",
  'active frontier': 'the dependency frontier at this moment, which shifts forward each time a task merges',
  'isolated workspaces': "separate checkouts or worktrees, so concurrent tasks cannot trample each other's files",
  'deterministic oracle':
    'a fast, repeatable check such as a typecheck, invariant assertions, or fixture replay, which answers pass or fail with zero flakiness',
  'fixture replay': 'running recorded inputs back through the system and diffing the result against what was recorded',
  merging: 'folding a finished task back into the shared trunk, which advances the active frontier',
  'real-time agent progress': "each agent's state as it happens: queued, running, verifying, or merged",
  'architecture map': 'the same graph of layers, goals, and tasks, drawn so a person can take it in at a glance',
  'critical path': 'the longest chain of dependent work from start to finish, where any delay delays everything',
  'one dag': 'a single graph, so a module in the code, a goal, and a task are the same kind of node',
  'recorded fixture': 'a captured, replayable trace of real inputs and outputs that stands in for a part not yet built',
  'versioned contracts': 'interfaces stamped with a version, so a consumer knows exactly which promise it was built against',
};
