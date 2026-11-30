import type {
  ApertureDocument,
  ApertureNode,
  AperturePatch,
  ClaimEdge,
  DiffToken,
  ZoomLevel,
} from './types.ts';

export function assertAcyclic(nodes: ApertureNode[], edges: ClaimEdge[]): void {
  const validIds = new Set(nodes.map((n) => n.id));
  const adj = new Map<string, string[]>();
  for (const id of validIds) adj.set(id, []);
  for (const edge of edges) {
    if (!validIds.has(edge.from) || !validIds.has(edge.to)) {
      throw new Error(`Edge ${edge.id} references unknown node (${edge.from} -> ${edge.to})`);
    }
    adj.get(edge.from)!.push(edge.to);
  }
  const color = new Map<string, 0 | 1 | 2>();
  const visit = (id: string): void => {
    color.set(id, 1);
    for (const next of adj.get(id) ?? []) {
      const state = color.get(next) ?? 0;
      if (state === 1) throw new Error(`Cycle detected involving node ${next}`);
      if (state === 0) visit(next);
    }
    color.set(id, 2);
  };
  for (const id of validIds) {
    if ((color.get(id) ?? 0) === 0) visit(id);
  }
}

export interface RippleResult {
  affectedNodeIds: string[];
  traversedEdgeIds: string[];
  depthByNodeId: Record<string, number>;
}

export function computeTransitiveRipple(
  edges: ClaimEdge[],
  rootClaimId: string,
): RippleResult {
  const outgoing = new Map<string, ClaimEdge[]>();
  for (const e of edges) {
    const list = outgoing.get(e.from) ?? [];
    list.push(e);
    outgoing.set(e.from, list);
  }

  const visited = new Set<string>([rootClaimId]);
  const affected: string[] = [];
  const traversedEdges: string[] = [];
  const depthByNodeId: Record<string, number> = { [rootClaimId]: 0 };
  const queue: Array<{ id: string; depth: number }> = [{ id: rootClaimId, depth: 0 }];

  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of outgoing.get(current.id) ?? []) {
      traversedEdges.push(edge.id);
      if (!visited.has(edge.to)) {
        visited.add(edge.to);
        affected.push(edge.to);
        depthByNodeId[edge.to] = current.depth + 1;
        queue.push({ id: edge.to, depth: current.depth + 1 });
      }
    }
  }

  return {
    affectedNodeIds: affected,
    traversedEdgeIds: traversedEdges,
    depthByNodeId,
  };
}

export function cloneNodes(nodes: ApertureNode[]): ApertureNode[] {
  return nodes.map((n) => ({
    ...n,
    levels: { ...n.levels },
    concepts: n.concepts.map((c) => ({ ...c, lenses: { ...c.lenses } })),
    alternatives: n.alternatives?.map((a) => ({
      ...a,
      replacementByLevel: { ...a.replacementByLevel },
    })),
    position: { ...n.position },
  }));
}

export function clonePatches(patches: AperturePatch[]): AperturePatch[] {
  return patches.map((p) => ({
    ...p,
    causeEdgeIds: [...p.causeEdgeIds],
    beforeByLevel: { ...p.beforeByLevel },
    afterByLevel: { ...p.afterByLevel },
  }));
}

export function pushSnapshot(doc: ApertureDocument, label: string): ApertureDocument {
  return {
    ...doc,
    history: [
      ...doc.history,
      {
        label,
        nodes: cloneNodes(doc.nodes),
        patches: clonePatches(doc.patches),
      },
    ],
  };
}

export function applyDisputeToDocument(
  doc: ApertureDocument,
  claimId: string,
  alternativeId: string,
  proposedPatches: AperturePatch[],
): ApertureDocument {
  const withHistory = pushSnapshot(doc, `Dispute ${claimId}`);
  const allowedTargets = new Set(computeTransitiveRipple(doc.edges, claimId).affectedNodeIds);

  for (const patch of proposedPatches) {
    if (!allowedTargets.has(patch.targetNodeId)) {
      throw new Error(
        `Patch ${patch.id} targets ${patch.targetNodeId}, which is not a downstream dependent of ${claimId}`,
      );
    }
  }

  const nextNodes = cloneNodes(withHistory.nodes).map((node) => {
    if (node.id !== claimId) return node;
    const alt = node.alternatives?.find((a) => a.id === alternativeId);
    if (!alt) {
      throw new Error(`Unknown alternative ${alternativeId} for claim ${claimId}`);
    }
    return {
      ...node,
      stance: 'disputed' as const,
      activeAlternativeId: alt.id,
      levels: { ...alt.replacementByLevel },
    };
  });

  const remainingPatches = withHistory.patches.filter(
    (p) => p.causeClaimId !== claimId && !proposedPatches.some((np) => np.targetNodeId === p.targetNodeId),
  );

  return {
    ...withHistory,
    nodes: nextNodes,
    patches: [...remainingPatches, ...clonePatches(proposedPatches)],
  };
}

export function resolvePatch(
  doc: ApertureDocument,
  patchId: string,
  decision: 'accepted' | 'rejected',
): ApertureDocument {
  const targetPatch = doc.patches.find((p) => p.id === patchId);
  if (!targetPatch || targetPatch.state !== 'proposed') return doc;

  const withHistory = pushSnapshot(doc, `${decision} patch ${patchId}`);
  const nextNodes = cloneNodes(withHistory.nodes).map((node) => {
    if (node.id !== targetPatch.targetNodeId || decision !== 'accepted') return node;
    return {
      ...node,
      stance: 'edited' as const,
      levels: { ...targetPatch.afterByLevel },
    };
  });

  const nextPatches = withHistory.patches.map((p) =>
    p.id === patchId ? { ...p, state: decision } : p,
  );

  return {
    ...withHistory,
    nodes: nextNodes,
    patches: nextPatches,
  };
}

export function resolveAllPatches(
  doc: ApertureDocument,
  decision: 'accepted' | 'rejected',
): ApertureDocument {
  const pending = doc.patches.filter((p) => p.state === 'proposed');
  if (pending.length === 0) return doc;

  const withHistory = pushSnapshot(doc, `${decision} all (${pending.length})`);
  const patchByTarget = new Map<string, AperturePatch>();
  for (const p of pending) patchByTarget.set(p.targetNodeId, p);

  const nextNodes = cloneNodes(withHistory.nodes).map((node) => {
    const p = patchByTarget.get(node.id);
    if (!p || decision !== 'accepted') return node;
    return {
      ...node,
      stance: 'edited' as const,
      levels: { ...p.afterByLevel },
    };
  });

  const nextPatches = withHistory.patches.map((p) =>
    p.state === 'proposed' ? { ...p, state: decision } : p,
  );

  return {
    ...withHistory,
    nodes: nextNodes,
    patches: nextPatches,
  };
}

export function undoDocument(doc: ApertureDocument): ApertureDocument {
  if (doc.history.length === 0) return doc;
  const previous = doc.history[doc.history.length - 1];
  return {
    ...doc,
    nodes: cloneNodes(previous.nodes),
    patches: clonePatches(previous.patches),
    history: doc.history.slice(0, -1),
  };
}

export function diffWords(before: string, after: string): DiffToken[] {
  const a = before.split(/(\s+)/).filter((t) => t.length > 0);
  const b = after.split(/(\s+)/).filter((t) => t.length > 0);
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const raw: DiffToken[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      raw.push({ kind: 'same', text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      raw.push({ kind: 'removed', text: a[i] });
      i++;
    } else {
      raw.push({ kind: 'added', text: b[j] });
      j++;
    }
  }
  while (i < m) raw.push({ kind: 'removed', text: a[i++] });
  while (j < n) raw.push({ kind: 'added', text: b[j++] });

  const merged: DiffToken[] = [];
  for (const token of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === token.kind) {
      prev.text += token.text;
    } else {
      merged.push({ ...token });
    }
  }
  return merged;
}

export function clampZoomLevel(value: number): ZoomLevel {
  if (value <= 0) return 0;
  if (value >= 2) return 2;
  return 1;
}
