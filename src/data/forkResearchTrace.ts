import type { SpanId } from '../core/types.ts';
import type { RecordedFork } from '../transport/replay.ts';

const FORKED_WITH = 'Forked with this sentence and its causal parents only, not the whole conversation.';

export const FORK_RESEARCH_TRACE: Record<SpanId, RecordedFork> = {
  'n-thesis': {
    question: 'Do production build systems and compilers already schedule work as a DAG?',
    transcript: [
      FORKED_WITH,
      'Asked whether real build systems and compilers plan work as an explicit dependency graph.',
      'Read how Bazel builds an action graph and how LLVM lowers code into a SelectionDAG.',
      'Verified that both run a step only once every input it depends on is ready.',
    ],
    sources: [
      { kind: 'docs', label: 'Bazel docs · Action graph and execution' },
      { kind: 'docs', label: 'LLVM docs · SelectionDAG instruction selection' },
    ],
    tokensKept: 18412,
    finding:
      'Production build systems already work this way: Bazel plans every build as a directed acyclic action graph and runs any action whose inputs are ready.',
  },
  'n-layers': {
    question: 'Which established architectures freeze the domain core before the outer layers?',
    transcript: [
      FORKED_WITH,
      'Asked which named architectures keep the domain core free of transport and interface code.',
      'Read the original hexagonal and onion architecture write-ups.',
      'Verified that both point every dependency inward, toward the domain core.',
    ],
    sources: [
      { kind: 'paper', label: 'Cockburn 2005 · Hexagonal Architecture' },
      { kind: 'paper', label: 'Palermo 2008 · The Onion Architecture' },
    ],
    tokensKept: 14230,
    finding:
      'Hexagonal and onion architectures make the same bet, keeping the domain core free of framework and I/O code so outer adapters can change without touching it.',
  },
  'n-goals': {
    question: 'Is there a proven method for advancing milestones only after their prerequisites land?',
    transcript: [
      FORKED_WITH,
      'Asked how project scheduling treats milestones that depend on one another.',
      'Read the 1959 critical-path method paper and its network rules.',
      'Verified that an activity starts only once every predecessor is complete.',
    ],
    sources: [{ kind: 'paper', label: 'Kelley & Walker 1959 · Critical-path planning and scheduling' }],
    tokensKept: 11876,
    finding:
      'The critical path method has scheduled milestone networks this way since 1959, starting each milestone only once every predecessor is complete.',
  },
  'n-tasks': {
    question: 'How cheaply can a strict topological order be computed and checked?',
    transcript: [
      FORKED_WITH,
      'Asked for the standard algorithm behind a strict topological execution order.',
      'Read Kahn 1962 and replayed his algorithm on the six claims of this paragraph.',
      'Verified that it ordered all six and would have flagged a cycle by leaving nodes behind.',
    ],
    sources: [
      { kind: 'paper', label: 'Kahn 1962 · Topological sorting of large networks' },
      { kind: 'tool', label: "Replayed Kahn's algorithm on this paragraph's DAG" },
    ],
    tokensKept: 9640,
    finding:
      "Kahn's 1962 algorithm produces such an order in time linear in tasks plus dependencies, and it fails loudly the moment a cycle sneaks in.",
  },
  'n-parallel': {
    question: 'What is the cheapest way to give concurrent tasks isolated workspaces?',
    transcript: [
      FORKED_WITH,
      'Asked how concurrent tasks can work on one repository without trampling each other.',
      'Read the git worktree manual and listed the worktrees of a live checkout.',
      'Verified that every worktree shares one object store with its main repository.',
    ],
    sources: [
      { kind: 'docs', label: 'git-worktree manual page' },
      { kind: 'tool', label: 'Shell · git worktree list' },
    ],
    tokensKept: 12955,
    finding:
      'Git worktrees give each concurrent task its own checkout over one shared object store, so isolation costs a directory rather than a full clone.',
  },
  'n-progress': {
    question: 'Why should the progress map highlight the critical path first?',
    transcript: [
      FORKED_WITH,
      'Asked what makes the critical path the chain worth watching.',
      'Read the critical-path method paper and the PMBOK chapter on schedule network analysis.',
      'Verified that only delays on the critical path move the finish date one for one.',
    ],
    sources: [
      { kind: 'paper', label: 'Kelley & Walker 1959 · Critical-path planning and scheduling' },
      { kind: 'docs', label: 'PMBOK Guide · Schedule network analysis' },
    ],
    tokensKept: 10318,
    finding:
      'A slip on the critical path moves the finish date one for one, while work off it can absorb a slip up to its slack, which is why the map lights that chain first.',
  },
};
