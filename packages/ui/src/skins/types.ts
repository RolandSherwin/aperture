import type { ReactNode } from "react";

import type { ApertureSkinId } from "@aperture/core";
import type { ApertureRingController } from "../useApertureRingController";
import type { ApertureOpticalIds } from "./ApertureOpticalDefs";

export interface ApertureRingSkinProps {
  readonly ring: ApertureRingController;
  readonly optics: ApertureOpticalIds;
}

export interface ApertureRingSkin {
  readonly id: ApertureSkinId;
  readonly name: string;
  readonly summary: string;
  /** The dial's drawn size; unset is the classic 236px square. */
  readonly box?: { readonly width: number; readonly height: number };
  readonly render: (props: ApertureRingSkinProps) => ReactNode;
}
