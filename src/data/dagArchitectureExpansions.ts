export const DAG_ARCHITECTURE_EXPANSIONS: Record<string, string> = {
  'non-trivial engineering effort': ', anything larger than a one-line fix where some piece of work must wait on another,',
  'causal dag':
    ', a directed acyclic graph whose every edge records one piece of work that waits on another, built entirely',
  'directed acyclic graph':
    ', a graph in which every edge points one way so that no path ever loops back and some valid build order always exists, and',
  'every edge': ", each arrow a reviewer traces from producer to consumer to find a change's blast radius,",
  'blast radius': ', meaning everything downstream it can break',
  'build order': ', a sequence in which nothing starts before what it depends on is done,',
  dependencies: ', meaning whatever each step needs in hand before it can begin',
  'compiled computation': ', which a compiler already lowers into a dataflow graph before it schedules a single instruction',
  'dataflow graph': ', its edges carrying each value from the operation that computes it to the operations that consume it,',
  'explicit graph': ", written down as data that tools can query rather than kept in people's heads,",
  'ad-hoc coordination':
    ', the standups and pings and tribal knowledge a team leans on while its real dependencies stay invisible,',
  'inspectable structure': ', a map that anyone, human or agent, can read to see what is blocked, what is safe to start, and why',
  'inside-out layering':
    ', which builds the innermost of its concentric rings first so every outer layer compiles against a contract that is already verified,',
  'r0 / r1 / r2': ', the pure domain logic, the transport boundary, and the interface, laid out as three nested',
  'r0 domain primitives': ' and their invariants, the part that would still hold with no interface or network at all,',
  'r1 transport contracts': ', the typed seam through which the core reaches storage, the network, or a model',
  'r2 interface surfaces': ', the screens, commands, and gestures a person actually touches',
  'concentric rings': ', each allowed to know only about the ones inside it,',
  freeze: ' and permanently lock the shape of',
  milestones: ', checkpoints a user could actually notice and each shippable on its own,',
  'goal dag': " in which an edge means one goal needs another's result before it can be met, and",
  'dependency frontier': ', the set of goals whose prerequisites are all met and so are safe to start now,',
  'inner layer contract': ', the interface the ring beneath exposes along with every invariant it promises,',
  'frozen and verified':
    " by a deterministic oracle and locked against change, proven by checks rather than anyone's say-so",
  'topological order': ', where each task runs only after everything it depends on has finished,',
  'speculative branch overlap':
    ', meaning no downstream work started on a guess about an upstream result that has not landed,',
  'speculative branch':
    ' of downstream work, started against a provisional contract and reconciled or rolled back later, and no such',
  'upstream outputs': ', the artifacts, types, and data that earlier tasks hand forward,',
  'pass verification': ', clearing the same fast, repeatable checks every time with no human judgment in the loop',
  'sibling tasks': ", which share a parent goal but not each other's outputs so neither can block the other,",
  'active frontier': ', the dependency frontier at this moment that shifts forward each time a task merges,',
  'isolated workspaces': ", separate checkouts or worktrees where concurrent tasks cannot trample each other's files",
  'deterministic oracle':
    ', such as a typecheck, invariant assertions, or fixture replay, that answers pass or fail with zero flakiness,',
  'fixture replay': ', which runs recorded inputs back through the system and diffs the result against the recording',
  merging: ' the finished work back into the shared trunk, which advances the active frontier',
  'real-time agent progress': ', showing each agent as queued, running, verifying, or merged as it happens,',
  'architecture map': ', the same graph of layers, goals, and tasks drawn so a person can take it in at a glance',
  'critical path': ', the longest chain of dependent work from start to finish, where any delay delays everything',
  'one dag': ', so a module in the code, a goal, and a task are all the same kind of node',
  'recorded fixture': ', a captured and replayable trace of real inputs and outputs standing in for a part not yet built,',
  'versioned contracts': ', each stamped with a version so a consumer knows exactly which promise it was built against',
};
