import { useGT } from "../i18n";
import type { CSSProperties, ReactNode } from "react";

import type { ApertureRingController } from "../useApertureRingController";

const OPTION_STAGGER_MS = 25;

/**
 * The fanned petal's options as a compact stack of frosted pills. Its padding is the hover
 * bridge: the pointer can cross from the petal to an option without the fan's grace running out.
 */
export function ApertureOptionStack({
  ring,
  align,
  className = "",
  style,
  children,
}: {
  ring: ApertureRingController;
  align: "start" | "end";
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const gt = useGT();
  return (
    <div
      role="group"
      aria-label={gt`${{ action: ring.fanPetal?.label ?? "" }} options`}
      data-align={align}
      className={`pointer-events-auto flex flex-col items-start gap-1 p-2 data-[align=end]:items-end ${className}`}
      style={style}
      onPointerEnter={ring.holdFan}
      onPointerLeave={ring.releaseFanSoon}
    >
      {children}
      {ring.fanItems.map((label, index) => (
        <button
          key={label}
          type="button"
          className="aperture-glass flex h-7 animate-aperture-chip items-center rounded-full border border-(--aperture-option-edge) bg-(--aperture-option) px-3 text-xs whitespace-nowrap text-(--aperture-ink) shadow-aperture-chip outline-none transition-[background-color,color,scale] duration-150 hover:bg-(--aperture-active) hover:text-(--aperture-active-ink) focus-visible:bg-(--aperture-active) focus-visible:text-(--aperture-active-ink) active:scale-95 motion-reduce:animate-none"
          style={{ animationDelay: `${index * OPTION_STAGGER_MS}ms` }}
          onFocus={ring.holdFan}
          onBlur={ring.releaseFanSoon}
          onClick={() => ring.pickFan(index)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
