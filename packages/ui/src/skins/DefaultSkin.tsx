import { MicIcon } from "lucide-react";
import { useGT } from "../i18n";

import { ApertureFanChips } from "../ApertureFanChips";
import { AperturePetalButton } from "../AperturePetalButton";
import { RING_SIZE, computeRingGeometry } from "@aperture/core";
import { ApertureEditPencil } from "./ApertureEditPencil";
import type { ApertureRingSkinProps } from "./types";

export function DefaultSkin({ ring }: ApertureRingSkinProps) {
  const gt = useGT();
  const geometry = computeRingGeometry(ring.primaryPetals.length);
  const geometryOf = (id: string | undefined) =>
    geometry[ring.primaryPetals.findIndex((petal) => petal.id === id)];
  const active = ring.activePetal ? geometryOf(ring.activePetal.id) : undefined;
  const fan = ring.fanPetal ? geometryOf(ring.fanPetal.id)?.fan(ring.fanItems.length) : undefined;
  const pencil =
    active && ring.activeFanItems.length > 0
      ? active.fan(ring.activeFanItems.length).pencil
      : active?.pencil;

  return (
    <>
      <div aria-hidden="true" className="absolute inset-0 rounded-full shadow-aperture-ring" />
      {active ? (
        <svg
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 size-full overflow-visible"
          viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
        >
          <path
            d={active.path}
            fill="none"
            strokeWidth={8}
            className="stroke-(--aperture-glow) blur-sm"
          />
        </svg>
      ) : null}
      {ring.primaryPetals.map((petal, index) => (
        <AperturePetalButton
          key={petal.id}
          petal={petal}
          geometry={geometry[index]!}
          active={ring.activeId === petal.id}
          disabled={ring.disabled}
          onEnter={() => ring.enterPetal(petal)}
          onLeave={() => ring.leavePetal(petal)}
          onPress={() => ring.pressPetal(petal)}
        />
      ))}
      {fan ? (
        <ApertureFanChips
          labels={ring.fanItems}
          points={fan.chips}
          bridge={fan.bridge}
          onHold={ring.holdFan}
          onRelease={ring.releaseFanSoon}
          onPick={ring.pickFan}
        />
      ) : null}
      <button
        type="button"
        disabled={ring.disabled}
        aria-label={gt`Ask or tell it about the selection`}
        className="aperture-glass pointer-events-auto absolute top-1/2 left-1/2 z-20 flex size-18.5 -translate-1/2 items-center justify-center rounded-full border border-(--aperture-edge) bg-(--aperture-glass-strong) text-(--aperture-ink-muted) shadow-aperture-chip outline-none transition-[color,scale] duration-150 hover:text-(--aperture-ink) focus-visible:text-(--aperture-ink) active:scale-95 disabled:opacity-60 motion-reduce:transition-none"
        onClick={ring.openAsk}
      >
        <MicIcon aria-hidden="true" className="size-5.5" strokeWidth={1.5} />
      </button>
      {pencil ? <ApertureEditPencil ring={ring} at={pencil} /> : null}
    </>
  );
}
