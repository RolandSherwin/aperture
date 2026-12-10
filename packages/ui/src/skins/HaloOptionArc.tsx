import { useGT } from "../i18n";
import { useId } from "react";

import {
  type Point,
  type RingBand,
  polarPoint,
  ringBandBounds,
  ringBandPath,
} from "@aperture/core";
import type { ApertureRingController } from "../useApertureRingController";
import type { ApertureOpticalIds } from "./ApertureOpticalDefs";

export const HALO_ARC_INNER = 117;
const ARC_OUTER = 138;
const ARC_MID = (HALO_ARC_INNER + ARC_OUTER) / 2;
const ARC_CORNER = 6;
const CHAR_WIDTH = 5.7;
const SEGMENT_PADDING = 14;
const MIN_SEGMENT_DEGREES = 15;
const PENCIL_GAP_DEGREES = 8;
const BRIDGE_INNER = 104;

const degreesFor = (label: string) =>
  Math.max(
    MIN_SEGMENT_DEGREES,
    ((label.length * CHAR_WIDTH + SEGMENT_PADDING) / ARC_MID) * (180 / Math.PI),
  );

// Text follows the arc's midline, run backwards on the lower half so it never reads upside down.
function midlinePath(
  { start, end, mid }: { start: number; end: number; mid: number },
  origin: Point,
) {
  const lower = Math.cos((mid * Math.PI) / 180) < 0;
  const [from, to] = (lower ? [end, start] : [start, end]).map((angle) => {
    const point = polarPoint(ARC_MID, angle);
    return `${(point.x - origin.x).toFixed(2)} ${(point.y - origin.y).toFixed(2)}`;
  });
  return `M ${from} A ${ARC_MID} ${ARC_MID} 0 0 ${lower ? 0 : 1} ${to}`;
}

export interface HaloArcLayout {
  readonly segments: ReadonlyArray<RingBand & { readonly mid: number }>;
  readonly pencil: Point;
}

export function haloArcLayout(angle: number, labels: ReadonlyArray<string>): HaloArcLayout {
  const widths = labels.map(degreesFor);
  const total = widths.reduce((sum, width) => sum + width, 0);
  let cursor = angle - total / 2;
  const segments = widths.map((width) => {
    const start = cursor;
    cursor += width;
    return { start, end: cursor, mid: start + width / 2, inner: HALO_ARC_INNER, outer: ARC_OUTER };
  });
  const upward = angle > 0 && angle <= 180;
  const pencilAngle = upward
    ? angle - total / 2 - PENCIL_GAP_DEGREES
    : angle + total / 2 + PENCIL_GAP_DEGREES;
  return { segments, pencil: polarPoint(ARC_MID, pencilAngle) };
}

export function HaloOptionArc({
  ring,
  optics,
  layout,
}: {
  ring: ApertureRingController;
  optics: ApertureOpticalIds;
  layout: HaloArcLayout;
}) {
  const gt = useGT();
  const idPrefix = useId().replaceAll(":", "");
  const { segments } = layout;
  const first = segments[0];
  const last = segments.at(-1);
  if (!first || !last) return null;
  const whole = { start: first.start, end: last.end, inner: HALO_ARC_INNER, outer: ARC_OUTER };
  const outline = ringBandPath(whole, [ARC_CORNER, ARC_CORNER]);
  const bridge = { ...whole, inner: BRIDGE_INNER };
  const bridgeBox = ringBandBounds(bridge);

  return (
    <div
      role="group"
      aria-label={gt`${{ action: ring.fanPetal?.label ?? "" }} options`}
      data-aperture-halo-arc=""
      className="absolute inset-0 z-20"
    >
      <div
        aria-hidden="true"
        className="pointer-events-auto absolute"
        style={{
          ...bridgeBox,
          clipPath: `path("${ringBandPath(bridge, [0, 0], { x: bridgeBox.left, y: bridgeBox.top })}")`,
        }}
        onPointerEnter={ring.holdFan}
        onPointerLeave={ring.releaseFanSoon}
      />
      <svg
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full animate-aperture-chip overflow-visible motion-reduce:animate-none"
      >
        <path d={outline} filter={optics.softShadow.url} />
        <path d={outline} fill={optics.satin.url} />
        <path d={outline} fill="none" stroke={optics.specular.url} strokeWidth={2} />
        <path d={outline} fill="none" className="stroke-(--aperture-option-edge)" strokeWidth={1} />
        {segments.slice(1).map((segment) => {
          const from = polarPoint(HALO_ARC_INNER, segment.start);
          const to = polarPoint(ARC_OUTER, segment.start);
          return (
            <line
              key={segment.start}
              x1={from.x}
              y1={from.y}
              x2={to.x}
              y2={to.y}
              className="stroke-(--aperture-plate-rim)"
            />
          );
        })}
      </svg>
      {segments.map((segment, index) => {
        const label = ring.fanItems[index]!;
        const box = ringBandBounds(segment);
        const corners = [
          index === 0 ? ARC_CORNER : 0,
          index === segments.length - 1 ? ARC_CORNER : 0,
        ] as const;
        const origin = { x: box.left, y: box.top };
        const path = ringBandPath(segment, corners, origin);
        const midlineId = `${idPrefix}-halo-option-${index}`;
        return (
          <button
            key={label}
            type="button"
            aria-label={label}
            className="group pointer-events-auto absolute animate-aperture-chip text-2xs font-medium text-(--aperture-ink) outline-none motion-reduce:animate-none"
            style={{ ...box, clipPath: `path("${path}")` }}
            onPointerEnter={ring.holdFan}
            onPointerLeave={ring.releaseFanSoon}
            onFocus={ring.holdFan}
            onBlur={ring.releaseFanSoon}
            onClick={() => ring.pickFan(index)}
          >
            <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
              <path
                d={path}
                fill={optics.iceWash.url}
                className="opacity-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 motion-reduce:transition-none"
              />
              <path id={midlineId} d={midlinePath(segment, origin)} fill="none" />
              <text className="fill-current" dominantBaseline="central">
                <textPath href={`#${midlineId}`} startOffset="50%" textAnchor="middle">
                  {label}
                </textPath>
              </text>
            </svg>
          </button>
        );
      })}
    </div>
  );
}
