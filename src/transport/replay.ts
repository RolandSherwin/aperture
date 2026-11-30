import { clonePatches } from '../core/engine.ts';
import type { ApertureDocument, AperturePatch, LensKind } from '../core/types.ts';
import type { ApertureTransport } from './types.ts';

export type ReplayPatchBank = Record<string, AperturePatch[]>;

export function replayPatchKey(claimId: string, alternativeId: string): string {
  return `${claimId}::${alternativeId}`;
}

export class ReplayTransport implements ApertureTransport {
  readonly name = 'Replay';
  private _callCount = 0;
  private readonly initialDoc: ApertureDocument;
  private readonly patchBank: ReplayPatchBank;

  constructor(initialDoc: ApertureDocument, patchBank: ReplayPatchBank) {
    this.initialDoc = initialDoc;
    this.patchBank = patchBank;
  }

  get callCount(): number {
    return this._callCount;
  }

  resetCallCount(): void {
    this._callCount = 0;
  }

  async proposeDisagreementPatches(
    doc: ApertureDocument,
    claimId: string,
    alternativeId: string,
  ): Promise<AperturePatch[]> {
    this._callCount += 1;
    const key = replayPatchKey(claimId, alternativeId);
    const recorded = this.patchBank[key];
    if (!recorded) {
      throw new Error(`No recorded replay patches for ${key}`);
    }
    const currentById = new Map(doc.nodes.map((n) => [n.id, n]));
    return clonePatches(recorded).map((patch) => {
      const liveNode = currentById.get(patch.targetNodeId);
      if (!liveNode) return patch;
      return {
        ...patch,
        beforeByLevel: { ...liveNode.levels },
      };
    });
  }

  async expandConcept(nodeId: string, conceptId: string, lens: LensKind): Promise<string> {
    this._callCount += 1;
    const node = this.initialDoc.nodes.find((n) => n.id === nodeId);
    if (!node) {
      throw new Error(`Unknown node ${nodeId}`);
    }
    const concept = node.concepts.find((c) => c.id === conceptId);
    if (!concept) {
      throw new Error(`Unknown concept ${conceptId} on node ${nodeId}`);
    }
    return concept.lenses[lens];
  }
}
