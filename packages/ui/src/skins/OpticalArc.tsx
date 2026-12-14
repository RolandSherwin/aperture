import { PencilIcon } from "lucide-react";
import { useId } from "react";

import { useGT } from "../i18n";
import type { ApertureRingController } from "../useApertureRingController";
import { DIAL_PX, arcPath, bandBounds, bandPath, keyGlyph, lowerHalf, polar, textDegrees } from "./optical";

/* Everything that hangs outside the dial, drawn in page pixels: the active key's name on a curve,
   the curved arc of its options, and the edit pencil. Shared by every optical skin; optical.css
   gives each skin its segments. Which option is lit comes from the ring's polar tracking; one
   glide mark slides to it, so sweeping the arc reads as one moving highlight, not a row of flips. */

const R = DIAL_PX / 2;
const ARC_INNER = R + 9;
export const ARC_OUTER = ARC_INNER + 22;
/** How far the arc and its curved labels reach past the dial's edge, with a little air: ring placement keeps this clear. */
export const ARC_REACH = ARC_OUTER - R + 5;
const ARC_MID = (ARC_INNER + ARC_OUTER) / 2;
const SEGMENT_PADDING = 22;
const SEGMENT_GAP = 1.4;
const SPACING = 4;
const PENCIL_SIZE = 20;
const CAP = (ARC_OUTER - ARC_INNER) / 2 / ARC_MID * (180 / Math.PI);
/** Degrees either side of six o'clock kept clear, where the ring's footer sits under the dial. */
const FLOOR = 30;
/** How far past the arc's ends the pointer's angle still lights the nearest option, in degrees. */
const REACH = 8;
/** The glide marks' radii: the inner groove (Lens) and the outer rim (Liquid, Frost). */
const GLIDE_IN = ARC_INNER + 2.5;
const GLIDE_OUT = ARC_OUTER - 1;
/** The key's name is tracked wider than the options (optical.css, .op-label). */
const LABEL_TRACKING = 0.12;
/** Degrees of backing past each end of the key's name. */
const LABEL_BACKING_PAD = 3;
/** Half the curve the key's name is laid on, at the least: the text is centred on it, so a long
    curve never clips, and SVG drops any glyph that falls off a short one. */
const LABEL_PATH_HALF = 28;

type Petal = ApertureRingController["primaryPetals"][number];
interface Segment {
  readonly from: number;
  readonly to: number;
}
export type OpticalArcLayout = ReturnType<typeof opticalArcLayout>;

// Laid out round the key's own angle, then turned toward the top until it clears the footer.
function floorShift(angle: number, from: number, to: number) {
  const low = 180 - FLOOR;
  const high = 180 + FLOOR;
  if (to <= low || from >= high) return 0;
  return angle < 180 ? low - to : high - from;
}

export function opticalArcLayout(angle: number, label: string, options: ReadonlyArray<string>) {
  const widths = options.map((option) => textDegrees(option, ARC_MID, SEGMENT_PADDING));
  const total = widths.reduce((sum, width) => sum + width, 0) + SEGMENT_GAP * Math.max(0, options.length - 1);
  const labelSpan = textDegrees(label, ARC_MID, 0, LABEL_TRACKING);
  const pencilSpan = (PENCIL_SIZE / ARC_MID) * (180 / Math.PI);
  const reach = options.length > 0 ? total / 2 + SPACING + Math.max(labelSpan, pencilSpan) : labelSpan / 2 + SPACING + pencilSpan;
  const centre = angle + floorShift(angle, angle - reach, angle + reach);
  const start = centre - total / 2;
  let cursor = start;
  const segments = widths.map((width) => {
    const segment = { from: cursor, to: cursor + width };
    cursor += width + SEGMENT_GAP;
    return segment;
  });
  const labelAt = options.length > 0 ? start - SPACING - labelSpan / 2 : centre - pencilSpan / 2 - SPACING / 2;
  const pencilAt = options.length > 0 ? start + total + SPACING + pencilSpan / 2 : labelAt + labelSpan / 2 + SPACING + pencilSpan / 2;
  const pathHalf = Math.max(LABEL_PATH_HALF, labelSpan / 2 + 4);
  return {
    segments,
    label: { from: labelAt - labelSpan / 2, to: labelAt + labelSpan / 2 },
    labelPath: { from: labelAt - pathHalf, to: labelAt + pathHalf },
    pencil: polar(ARC_MID, pencilAt, R),
    pencilAt,
    span: { from: start, to: start + total },
  };
}

/** The signed shortest turn from `from` to `to`, in degrees. */
export const turnTo = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180;

/**
 * The option an angle points at: the segment it falls in, else the nearest one within REACH
 * degrees of the arc's ends (the gaps between segments count as their nearest neighbour).
 */
export function pickSegment(segments: ReadonlyArray<Segment>, theta: number): number | undefined {
  let best: number | undefined;
  let bestGap = Infinity;
  segments.forEach(({ from, to }, index) => {
    const offset = turnTo((from + to) / 2, theta);
    const gap = Math.max(0, Math.abs(offset) - (to - from) / 2);
    if (gap < bestGap) {
      best = index;
      bestGap = gap;
    }
  });
  return bestGap <= REACH ? best : undefined;
}

function GlideMark({ radius, segment, className }: { radius: number; segment: Segment | undefined; className: string }) {
  const circumference = 2 * Math.PI * radius;
  const span = segment ? Math.max(0, segment.to - segment.from - 3) : 0;
  return (
    <circle
      className={className}
      data-on={segment ? "" : undefined}
      cx={R}
      cy={R}
      r={radius}
      fill="none"
      style={{
        strokeDasharray: `${(span / 360) * circumference} ${circumference}`,
        rotate: `${(segment ? segment.from + 1.5 : 0) - 90}deg`,
        transformOrigin: `${R}px ${R}px`,
      }}
    />
  );
}

export function OpticalArc({
  ring,
  petal,
  fanned,
  options,
  layout,
  lit,
  queues,
  onLight,
}: {
  ring: ApertureRingController;
  petal: Petal;
  fanned: boolean;
  options: ReadonlyArray<string>;
  layout: OpticalArcLayout;
  angle: number;
  lit: number;
  /** A click on an option queues it (Queue is on, or Shift is held) instead of sending it now. */
  queues: boolean;
  onLight: (index: number) => void;
}) {
  const gt = useGT();
  const prefix = useId().replaceAll(":", "");
  const key = petal.shortcut ? keyGlyph(petal.shortcut) : undefined;
  const labelLower = lowerHalf((layout.label.from + layout.label.to) / 2);
  const shown = fanned && options.length > 0;
  const glide = shown ? layout.segments[lit] : undefined;
  // The key's name sits on its own curved pill of the skin's glass, so dense page text behind the
  // ring never runs into its letters.
  const backFrom = layout.label.from - LABEL_BACKING_PAD;
  const backTo = layout.label.to + LABEL_BACKING_PAD;
  const backBox = bandBounds(ARC_INNER, ARC_OUTER, backFrom, backTo, R);
  const backAt = { center: R, origin: { x: backBox.left, y: backBox.top } };

  return (
    <div className="op-arc pointer-events-none absolute inset-0 z-30">
      <div
        key={`${petal.id}-backing`}
        aria-hidden="true"
        data-aperture-ring-label-backing=""
        className="op-label-backing absolute animate-aperture-fade motion-reduce:animate-none"
        style={{ ...backBox, clipPath: `path("${bandPath(ARC_INNER - 0.5, ARC_OUTER + 0.5, backFrom - 0.2, backTo + 0.2, backAt)}")` }}
      >
        <svg className="absolute inset-0 size-full overflow-visible">
          <path className="op-label-backing-band" d={bandPath(ARC_INNER, ARC_OUTER, backFrom, backTo, backAt)} />
        </svg>
      </div>
      <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
        <path id={`${prefix}-label`} data-aperture-ring-label-path="" d={arcPath(ARC_MID, layout.labelPath.from, layout.labelPath.to, { center: R, reverse: labelLower })} fill="none" />
        <text key={petal.id} data-aperture-ring-label="" className="op-label animate-aperture-fade motion-reduce:animate-none" dominantBaseline="central">
          <textPath href={`#${prefix}-label`} startOffset="50%" textAnchor="middle">
            <tspan>{petal.label}</tspan>
            {key ? <tspan className="op-label-key">{` · ${key}`}</tspan> : null}
          </textPath>
        </text>
      </svg>
      {shown ? (
        <div
          key={petal.id}
          role="group"
          aria-label={queues ? gt`${{ action: petal.label }} options, a click queues` : gt`${{ action: petal.label }} options`}
          data-queues={queues ? "" : undefined}
          className="absolute inset-0"
        >
          {layout.segments.map(({ from, to }, index) => {
            const option = options[index]!;
            const box = bandBounds(ARC_INNER, ARC_OUTER, from, to, R);
            const origin = { x: box.left, y: box.top };
            const at = { center: R, origin };
            const textId = `${prefix}-option-${index}`;
            return (
              <button
                key={option}
                type="button"
                aria-label={option}
                data-on={lit === index ? "" : undefined}
                className="op-seg pointer-events-auto absolute outline-none"
                style={{ ...box, clipPath: `path("${bandPath(ARC_INNER - 1, ARC_OUTER + 1, from - 0.3, to + 0.3, at)}")` }}
                onFocus={() => {
                  onLight(index);
                  ring.holdFan();
                }}
                onBlur={ring.releaseFanSoon}
                onClick={() => ring.pickFan(index)}
              >
                <svg aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
                  <path className="op-seg-band" d={bandPath(ARC_INNER, ARC_OUTER, from, to, at)} />
                  <path className="op-seg-capsule-rim" d={arcPath(ARC_MID, from + CAP, to - CAP, at)} />
                  <path className="op-seg-capsule" d={arcPath(ARC_MID, from + CAP, to - CAP, at)} />
                  <path className="op-seg-mark-in" d={arcPath(ARC_INNER + 2.5, from + 2, to - 2, at)} />
                  <path className="op-seg-mark-out" d={arcPath(ARC_OUTER - 1, from + 1.5, to - 1.5, at)} />
                  <path id={textId} d={arcPath(ARC_MID, from, to, { ...at, reverse: lowerHalf((from + to) / 2) })} fill="none" />
                  <text className="op-seg-text" dominantBaseline="central">
                    <textPath href={`#${textId}`} startOffset="50%" textAnchor="middle">
                      {queues ? <tspan className="op-seg-queue">+ </tspan> : null}
                      {option}
                    </textPath>
                  </text>
                </svg>
              </button>
            );
          })}
        </div>
      ) : null}
      {/* Only while an option is lit: a key with no options leaves nothing on the rim. */}
      {glide ? (
        <svg aria-hidden="true" data-aperture-glide={lit} className="pointer-events-none absolute inset-0 size-full overflow-visible">
          <GlideMark className="op-glide op-glide-in" radius={GLIDE_IN} segment={glide} />
          <GlideMark className="op-glide op-glide-out" radius={GLIDE_OUT} segment={glide} />
        </svg>
      ) : null}
      <button
        type="button"
        aria-label={gt`Edit ${{ petal: petal.label }} action`}
        className="op-pencil pointer-events-auto absolute z-10 grid -translate-1/2 place-items-center rounded-full outline-none before:absolute before:-inset-1.5 before:rounded-full"
        style={{ left: layout.pencil.x, top: layout.pencil.y, width: PENCIL_SIZE, height: PENCIL_SIZE }}
        onClick={() => ring.openEditor(petal)}
      >
        <PencilIcon aria-hidden="true" className="size-2.5" strokeWidth={2} />
      </button>
    </div>
  );
}
