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
  readonly render: (props: ApertureRingSkinProps) => ReactNode;
}
