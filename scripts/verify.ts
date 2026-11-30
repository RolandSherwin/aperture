import {
  applyDisputeToDocument,
  assertAcyclic,
  clampZoomLevel,
  computeTransitiveRipple,
  diffWords,
  resolveAllPatches,
  undoDocument,
} from '../src/core/engine.ts';
import type { AperturePatch, ZoomLevel } from '../src/core/types.ts';
import {
  createDagArchitectureDocument,
  DAG_ARCHITECTURE_PATCH_BANK,
} from '../src/data/dagArchitectureTrace.ts';
import { ReplayTransport } from '../src/transport/replay.ts';

function assertOk(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message?: string): void {
  if (!Object.is(actual, expected)) {
    throw new Error(
      `Assertion failed${message ? `: ${message}` : ''} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`,
    );
  }
}

function assertDeepEqual(actual: unknown, expected: unknown, message?: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) {
    throw new Error(
      `Deep equality failed${message ? `: ${message}` : ''}\n  actual:   ${a}\n  expected: ${b}`,
    );
  }
}

function assertNotDeepEqual(actual: unknown, expected: unknown, message?: string): void {
  if (JSON.stringify(actual) === JSON.stringify(expected)) {
    throw new Error(`Expected values to differ${message ? `: ${message}` : ''}`);
  }
}

function assertThrows(fn: () => void, pattern: RegExp): void {
  let threw = false;
  try {
    fn();
  } catch (err) {
    threw = true;
    const msg = err instanceof Error ? err.message : String(err);
    if (!pattern.test(msg)) {
      throw new Error(`Expected error matching ${pattern}, got: ${msg}`);
    }
  }
  if (!threw) {
    throw new Error(`Expected function to throw error matching ${pattern}`);
  }
}

const startedAt = performance.now();

async function main(): Promise<void> {
  const baseline = createDagArchitectureDocument();
  const transport = new ReplayTransport(baseline, DAG_ARCHITECTURE_PATCH_BANK);

  assertAcyclic(baseline.nodes, baseline.edges);
  assertThrows(
    () =>
      assertAcyclic(baseline.nodes, [
        ...baseline.edges,
        {
          id: 'e-synthetic-cycle',
          from: 'n-progress',
          to: 'n-thesis',
          kind: 'premise',
          label: 'cycle',
        },
      ]),
    /Cycle detected/,
  );
  console.log('PASS [1/6] assertAcyclic accepts fixture DAG and rejects synthetic cycle');

  const zoomSequence: ZoomLevel[] = [0, 1, 2, 0].map((lvl) => clampZoomLevel(lvl));
  for (const level of zoomSequence) {
    for (const node of baseline.nodes) {
      assertOk(node.levels[level].length > 0, `Empty prose at L${level} for ${node.id}`);
    }
  }
  assertEqual(transport.callCount, 0, 'Zoom switching must make 0 transport calls');
  console.log('PASS [2/6] Zoom L0 -> L1 -> L2 -> L0 made 0 ReplayTransport calls');

  const ripple = computeTransitiveRipple(baseline.edges, 'n-layers');
  const expectedDependents = ['n-goals', 'n-parallel', 'n-progress', 'n-tasks'];
  const actualDependents = [...new Set(ripple.affectedNodeIds)].sort();
  assertDeepEqual(actualDependents, expectedDependents, 'Transitive dependent set mismatch');

  const layersPatches = await transport.proposeDisagreementPatches(
    baseline,
    'n-layers',
    'alt-outside-in',
  );
  assertEqual(layersPatches.length, 3, 'Expected 3 patches for n-layers dispute');
  const expectedSet = new Set(expectedDependents);
  for (const patch of layersPatches) {
    assertOk(
      expectedSet.has(patch.targetNodeId),
      `Patch ${patch.id} targets invalid node ${patch.targetNodeId}`,
    );
  }
  console.log('PASS [3/6] Disputing n-layers hits exact transitive dependents and valid patch targets');

  const outOfScopePatch: AperturePatch = {
    id: 'p-illegal-upstream',
    targetNodeId: 'n-thesis',
    causeClaimId: 'n-layers',
    causeEdgeIds: [],
    reason: 'Illegal upstream mutation',
    beforeByLevel: { ...baseline.nodes[0].levels },
    afterByLevel: { 0: 'x', 1: 'y', 2: 'z' },
    state: 'proposed',
  };
  assertThrows(
    () => applyDisputeToDocument(baseline, 'n-layers', 'alt-outside-in', [outOfScopePatch]),
    /not a downstream dependent/,
  );
  console.log('PASS [4/6] Out-of-scope patch targeting upstream node throws cleanly');

  const disputed = applyDisputeToDocument(baseline, 'n-layers', 'alt-outside-in', layersPatches);
  const accepted = resolveAllPatches(disputed, 'accepted');
  const targetedIds = new Set(['n-layers', ...layersPatches.map((p) => p.targetNodeId)]);

  for (const baseNode of baseline.nodes) {
    const nextNode = accepted.nodes.find((n) => n.id === baseNode.id)!;
    if (targetedIds.has(baseNode.id)) {
      assertNotDeepEqual(nextNode.levels, baseNode.levels, `Expected ${baseNode.id} to mutate`);
    } else {
      assertDeepEqual(nextNode.levels, baseNode.levels, `Expected ${baseNode.id} to stay untouched`);
    }
  }

  const undoneAccept = undoDocument(accepted);
  const undoneDispute = undoDocument(undoneAccept);
  assertDeepEqual(undoneDispute.nodes, baseline.nodes, 'Undo must restore identical nodes');
  assertDeepEqual(undoneDispute.patches, baseline.patches, 'Undo must restore identical patches');
  console.log('PASS [5/6] Accepting patches mutates only targeted nodes and undo restores byte-identical state');

  const tasksPatches = await transport.proposeDisagreementPatches(
    baseline,
    'n-tasks',
    'alt-speculative',
  );
  const allProposedPatches = [...layersPatches, ...tasksPatches];
  for (const patch of allProposedPatches) {
    for (const lvl of [0, 1, 2] as ZoomLevel[]) {
      const tokens = diffWords(patch.beforeByLevel[lvl], patch.afterByLevel[lvl]);
      const hasRemoved = tokens.some((t) => t.kind === 'removed' && t.text.trim().length > 0);
      const hasAdded = tokens.some((t) => t.kind === 'added' && t.text.trim().length > 0);
      assertOk(hasRemoved, `Expected removed tokens for ${patch.id} at L${lvl}`);
      assertOk(hasAdded, `Expected added tokens for ${patch.id} at L${lvl}`);
    }
  }
  console.log('PASS [6/6] diffWords produces non-empty removed and added tokens across all 3 levels');

  const elapsedMs = (performance.now() - startedAt).toFixed(1);
  console.log(`ALL 6 CHECKS PASSED in ${elapsedMs}ms`);
}

await main();
