import { useGT } from "./i18n";

import type { AperturePetal } from "@aperture/core";

export function ApertureOverflowList({
  petals,
  onPick,
}: {
  petals: ReadonlyArray<AperturePetal>;
  onPick: (petal: AperturePetal) => void;
}) {
  const gt = useGT();
  return (
    <nav
      aria-label={gt`More actions`}
      className="aperture-glass flex w-48 animate-aperture-bloom flex-col rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass-strong) p-1 shadow-aperture-card motion-reduce:animate-none"
    >
      {petals.map((petal) => (
        <button
          key={petal.id}
          type="button"
          className="rounded-lg px-2 py-1.5 text-start text-xs outline-none hover:bg-(--aperture-active) focus-visible:bg-(--aperture-active)"
          onClick={() => onPick(petal)}
        >
          {petal.label}
        </button>
      ))}
    </nav>
  );
}
