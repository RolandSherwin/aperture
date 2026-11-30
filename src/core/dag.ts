import type { CausalEdge, SpanId } from './types.ts';

export function assertAcyclic(spanIds: readonly SpanId[], edges: readonly CausalEdge[]): void {
  const known = new Set(spanIds);
  const adjacency = new Map<SpanId, SpanId[]>(spanIds.map((id) => [id, []]));
  for (const edge of edges) {
    const next = adjacency.get(edge.from);
    if (!next || !known.has(edge.to)) {
      throw new Error(`Edge ${edge.id} references an unknown span (${edge.from} -> ${edge.to})`);
    }
    next.push(edge.to);
  }
  const visiting = new Set<SpanId>();
  const finished = new Set<SpanId>();
  const visit = (id: SpanId): void => {
    if (finished.has(id)) return;
    if (visiting.has(id)) throw new Error(`Cycle detected involving span ${id}`);
    visiting.add(id);
    for (const next of adjacency.get(id) ?? []) visit(next);
    visiting.delete(id);
    finished.add(id);
  };
  for (const id of spanIds) visit(id);
}

export interface TransitiveRipple {
  affectedSpanIds: SpanId[];
  traversedEdgeIds: string[];
  depthBySpanId: Map<SpanId, number>;
}

export function computeTransitiveRipple(
  edges: readonly CausalEdge[],
  causeSpanId: SpanId,
): TransitiveRipple {
  const outgoing = new Map<SpanId, CausalEdge[]>();
  for (const edge of edges) {
    const list = outgoing.get(edge.from) ?? [];
    list.push(edge);
    outgoing.set(edge.from, list);
  }

  const depthBySpanId = new Map<SpanId, number>([[causeSpanId, 0]]);
  const affectedSpanIds: SpanId[] = [];
  const traversedEdgeIds: string[] = [];
  const queue: Array<{ id: SpanId; depth: number }> = [{ id: causeSpanId, depth: 0 }];

  for (let head = 0; head < queue.length; head++) {
    const current = queue[head];
    for (const edge of outgoing.get(current.id) ?? []) {
      traversedEdgeIds.push(edge.id);
      if (depthBySpanId.has(edge.to)) continue;
      depthBySpanId.set(edge.to, current.depth + 1);
      affectedSpanIds.push(edge.to);
      queue.push({ id: edge.to, depth: current.depth + 1 });
    }
  }

  return { affectedSpanIds, traversedEdgeIds, depthBySpanId };
}
