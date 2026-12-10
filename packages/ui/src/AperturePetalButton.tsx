import { useId } from "react";

import { APERTURE_ICONS } from "./apertureIcons";
import { RING_SIZE, type PetalGeometry } from "@aperture/core";
import type { AperturePetal } from "@aperture/core";

export function AperturePetalButton({
  petal,
  geometry,
  active,
  disabled,
  onEnter,
  onLeave,
  onPress,
}: {
  petal: AperturePetal;
  geometry: PetalGeometry;
  active: boolean;
  disabled: boolean;
  onEnter: () => void;
  onLeave: () => void;
  onPress: () => void;
}) {
  const Icon = APERTURE_ICONS[petal.icon];
  const idPrefix = useId().replaceAll(":", "");
  const specularId = `${idPrefix}-specular`;
  const haloId = `${idPrefix}-halo`;
  return (
    <button
      type="button"
      disabled={disabled}
      data-active={active ? "" : undefined}
      data-aperture-petal={petal.id}
      aria-keyshortcuts={petal.shortcut}
      className="aperture-glass pointer-events-auto absolute inset-0 z-10 bg-(--aperture-glass) outline-none transition-[background-color,color,scale,clip-path] duration-200 ease-aperture focus-visible:bg-(--aperture-active) active:scale-97 disabled:opacity-60 data-active:bg-(--aperture-active) data-active:text-(--aperture-active-ink) motion-reduce:transition-none"
      style={{
        clipPath: `path("${geometry.path}")`,
        transformOrigin: `${geometry.label.x}px ${geometry.label.y}px`,
      }}
      onPointerEnter={onEnter}
      onPointerLeave={onLeave}
      onFocus={onEnter}
      onBlur={onLeave}
      onClick={onPress}
    >
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
        viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
      >
        <defs>
          <linearGradient
            id={specularId}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={0}
            x2={RING_SIZE}
            y2={RING_SIZE}
          >
            <stop offset={0} stopColor="var(--aperture-specular)" />
            <stop offset={0.6} stopColor="var(--aperture-specular)" stopOpacity={0.15} />
            <stop offset={1} stopColor="var(--aperture-specular)" stopOpacity={0} />
          </linearGradient>
          <linearGradient
            id={haloId}
            gradientUnits="userSpaceOnUse"
            x1={0}
            y1={0}
            x2={RING_SIZE}
            y2={RING_SIZE}
          >
            <stop offset={0} stopColor="var(--aperture-halo-from)" />
            <stop offset={1} stopColor="var(--aperture-halo-to)" />
          </linearGradient>
        </defs>
        {active ? (
          <path d={geometry.path} fill="none" stroke={`url(#${haloId})`} strokeWidth={10} />
        ) : null}
        <path d={geometry.path} fill="none" stroke={`url(#${specularId})`} strokeWidth={4.5} />
        <path
          d={geometry.path}
          fill="none"
          className="stroke-(--aperture-edge)"
          strokeWidth={1.5}
        />
      </svg>
      <span
        className="absolute flex max-w-20 -translate-1/2 flex-col items-center gap-1 text-xs font-medium"
        style={{ left: geometry.label.x, top: geometry.label.y }}
      >
        <Icon aria-hidden="true" className="size-4.5" strokeWidth={1.5} />
        <span className="max-w-full truncate">{petal.label}</span>
      </span>
    </button>
  );
}
