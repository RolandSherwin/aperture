import type { ApertureDocument, AperturePatch, LensKind } from '../core/types.ts';

export interface ApertureTransport {
  readonly name: string;
  proposeDisagreementPatches(
    doc: ApertureDocument,
    claimId: string,
    alternativeId: string,
  ): Promise<AperturePatch[]>;
  expandConcept(nodeId: string, conceptId: string, lens: LensKind): Promise<string>;
}
