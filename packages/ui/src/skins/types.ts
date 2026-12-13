import type { ReactNode } from "react";

import type { ApertureSkinId } from "@aperture/core";
import type { ApertureRingController } from "../useApertureRingController";

export interface ApertureRingSkinProps {
  readonly ring: ApertureRingController;
}

export interface ApertureRingSkin {
  readonly id: ApertureSkinId;
  readonly name: string;
  readonly summary: string;
  /** The dial's drawn size on the page. */
  readonly box: { readonly width: number; readonly height: number };
  readonly render: (props: ApertureRingSkinProps) => ReactNode;
}
