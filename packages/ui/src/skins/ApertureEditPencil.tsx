import { useGT } from "../i18n";
import { PencilIcon } from "lucide-react";

import type { Point } from "@aperture/core";
import type { ApertureRingController } from "../useApertureRingController";

/** Without `at` the pencil flows inline, inside a skin's own label or option stack. */
export function ApertureEditPencil({ ring, at }: { ring: ApertureRingController; at?: Point }) {
  const gt = useGT();
  const petal = ring.activePetal;
  if (!petal) return null;
  return (
    <button
      type="button"
      aria-label={gt`Edit ${{ petal: petal.label }} action`}
      data-placed={at ? "" : undefined}
      className="aperture-glass pointer-events-auto relative z-30 flex size-6 shrink-0 items-center justify-center rounded-full border border-(--aperture-edge) bg-(--aperture-glass-strong) text-(--aperture-ink) shadow-aperture-chip before:absolute before:-inset-2 before:rounded-full active:scale-90 data-placed:absolute data-placed:-translate-1/2"
      style={at ? { left: at.x, top: at.y } : undefined}
      onPointerEnter={() => ring.enterPetal(petal)}
      onClick={() => ring.openEditor(petal)}
    >
      <PencilIcon aria-hidden="true" className="size-3" />
    </button>
  );
}
