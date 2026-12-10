import type { FanChipPoint } from "@aperture/core";

const CHIP_STAGGER_MS = 25;

export function ApertureFanChips({
  labels,
  points,
  bridge,
  onHold,
  onRelease,
  onPick,
}: {
  labels: ReadonlyArray<string>;
  points: ReadonlyArray<FanChipPoint>;
  bridge: { left: number; top: number; width: number; height: number };
  onHold: () => void;
  onRelease: () => void;
  onPick: (index: number) => void;
}) {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-auto absolute z-0"
        style={bridge}
        onPointerEnter={onHold}
        onPointerLeave={onRelease}
      />
      {labels.map((label, index) => {
        const point = points[index];
        return point ? (
          <button
            key={label}
            type="button"
            data-side={point.side}
            className="aperture-glass pointer-events-auto absolute z-20 flex -translate-y-1/2 animate-aperture-chip items-center gap-2 rounded-full border border-(--aperture-option-edge) bg-(--aperture-option) px-3 py-1.5 text-xs font-medium text-(--aperture-ink) whitespace-nowrap shadow-aperture-chip outline-none transition-[background-color,color,scale] duration-150 hover:bg-(--aperture-active) hover:text-(--aperture-active-ink) focus-visible:bg-(--aperture-active) active:scale-95 data-[side=end]:-translate-x-full motion-reduce:animate-none"
            style={{
              left: point.x,
              top: point.y,
              animationDelay: `${index * CHIP_STAGGER_MS}ms`,
            }}
            onPointerEnter={onHold}
            onPointerLeave={onRelease}
            onFocus={onHold}
            onBlur={onRelease}
            onClick={() => onPick(index)}
          >
            <span aria-hidden="true" className="size-1.5 rounded-full bg-(--aperture-ink-muted)" />
            {label}
          </button>
        ) : null;
      })}
    </>
  );
}
