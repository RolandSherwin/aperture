import { useId } from "react";

const OPTICAL_PARTS = [
  "specular",
  "satin",
  "rimGlow",
  "iceWash",
  "softShadow",
  "metalRadial",
  "metalSheen",
  "bevel",
  "sector",
] as const;

export type ApertureOpticalIds = Readonly<
  Record<(typeof OPTICAL_PARTS)[number], { readonly id: string; readonly url: string }>
>;

// The useId prefix keeps two rings (or a ring and its preview) from sharing gradient ids.
export function useApertureOpticalIds(): ApertureOpticalIds {
  const prefix = useId().replaceAll(":", "");
  return Object.fromEntries(
    OPTICAL_PARTS.map((part) => {
      const id = `${prefix}-aperture-${part}`;
      return [part, { id, url: `url(#${id})` }];
    }),
  ) as ApertureOpticalIds;
}

/**
 * Shared lighting kit for every skin. Colours come from the `--aperture-*` theme variables, so one
 * set of defs serves Dark and Light. Gradients use the bounding box of the shape they paint.
 */
export function ApertureOpticalDefs({ ids }: { ids: ApertureOpticalIds }) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute size-0 overflow-hidden">
      <defs>
        <linearGradient id={ids.specular.id} x1={0} y1={0} x2={1} y2={1}>
          <stop offset={0} stopColor="var(--aperture-specular)" />
          <stop offset={0.45} stopColor="var(--aperture-specular)" stopOpacity={0.18} />
          <stop offset={1} stopColor="var(--aperture-specular)" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={ids.satin.id} x1={0} y1={0} x2={0.35} y2={1}>
          <stop offset={0} stopColor="var(--aperture-satin-from)" />
          <stop offset={1} stopColor="var(--aperture-satin-to)" />
        </linearGradient>
        <linearGradient id={ids.rimGlow.id} x1={0} y1={0} x2={1} y2={1}>
          <stop offset={0} stopColor="var(--aperture-halo-from)" />
          <stop offset={1} stopColor="var(--aperture-halo-to)" />
        </linearGradient>
        <radialGradient id={ids.iceWash.id} cx={0.3} cy={0.2} r={0.95}>
          <stop offset={0} stopColor="var(--aperture-ice-from)" />
          <stop offset={1} stopColor="var(--aperture-ice-to)" />
        </radialGradient>
        <filter id={ids.softShadow.id} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow
            dx={0}
            dy={3}
            stdDeviation={4}
            floodColor="var(--aperture-shadow)"
            floodOpacity={0.9}
          />
        </filter>
        <radialGradient id={ids.metalRadial.id} cx={0.5} cy={0.5} r={0.5}>
          <stop offset={0.7} stopColor="var(--aperture-metal-dark)" />
          <stop offset={0.86} stopColor="var(--aperture-metal-light)" />
          <stop offset={0.94} stopColor="var(--aperture-metal-dark)" />
          <stop offset={1} stopColor="var(--aperture-metal-light)" />
        </radialGradient>
        <linearGradient id={ids.metalSheen.id} x1={0} y1={0} x2={1} y2={1}>
          <stop offset={0} stopColor="var(--aperture-metal-light)" />
          <stop offset={0.35} stopColor="var(--aperture-metal-dark)" />
          <stop offset={0.55} stopColor="var(--aperture-metal-light)" />
          <stop offset={1} stopColor="var(--aperture-metal-dark)" />
        </linearGradient>
        <linearGradient id={ids.bevel.id} x1={0} y1={0} x2={0} y2={1}>
          <stop offset={0} stopColor="var(--aperture-specular)" />
          <stop offset={0.3} stopColor="var(--aperture-specular)" stopOpacity={0.25} />
          <stop offset={0.6} stopColor="var(--aperture-specular)" stopOpacity={0} />
        </linearGradient>
        <linearGradient id={ids.sector.id} x1={0} y1={0} x2={0.35} y2={1}>
          <stop offset={0} stopColor="var(--aperture-sector-from)" />
          <stop offset={1} stopColor="var(--aperture-sector-to)" />
        </linearGradient>
      </defs>
    </svg>
  );
}
