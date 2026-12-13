import type { CSSProperties, ReactNode } from "react";

import { APERTURE_ICONS } from "../apertureIcons";
import { useGT } from "../i18n";
import type { ApertureRingController } from "../useApertureRingController";
import { ApertureEditPencil } from "./ApertureEditPencil";
import { ApertureOptionStack } from "./ApertureOptionStack";

/** A point on a circle round (cx, cy): 0 degrees is twelve o'clock, angles run clockwise. */
export const around = (cx: number, cy: number, radius: number, degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return { x: cx + radius * Math.sin(angle), y: cy - radius * Math.cos(angle) };
};

/** Hangs a box off a point by its edge facing the centre: a label at three o'clock grows right. */
export const outward = (degrees: number) => {
  const angle = (degrees * Math.PI) / 180;
  return `${(-50 + 50 * Math.sin(angle)).toFixed(1)}% ${(-50 - 50 * Math.cos(angle)).toFixed(1)}%`;
};

export type Petal = ApertureRingController["primaryPetals"][number];

/** The press, hover and focus wiring every key shares, so a skin draws only the look. */
export function keyProps(ring: ApertureRingController, petal: Petal) {
  return {
    type: "button" as const,
    disabled: ring.disabled,
    "aria-label": petal.label,
    "aria-keyshortcuts": petal.shortcut,
    "data-active": ring.activeId === petal.id ? "" : undefined,
    "data-aperture-petal": petal.id,
    onPointerEnter: () => ring.enterPetal(petal),
    onPointerLeave: () => ring.leavePetal(petal),
    onFocus: () => ring.enterPetal(petal),
    onBlur: () => ring.leavePetal(petal),
    onClick: () => ring.pressPetal(petal),
  };
}

export function PetalIcon({ petal, className, strokeWidth = 1.6 }: { petal: Petal; className?: string; strokeWidth?: number }) {
  const Icon = APERTURE_ICONS[petal.icon];
  return <Icon aria-hidden="true" className={className} strokeWidth={strokeWidth} />;
}

/**
 * The hovered action's name, hung outward from where its key sits, with the edit pencil and, for an
 * action with options, the option stack under it. `className` gives each skin its own chip.
 */
export function ActiveLabel({
  ring,
  at,
  degrees,
  className,
  translate,
}: {
  ring: ApertureRingController;
  at: { x: number; y: number };
  degrees: number;
  className: string;
  translate?: string;
}) {
  const petal = ring.activePetal;
  if (!petal) return null;
  const left = Math.sin((degrees * Math.PI) / 180) < -0.2;
  return (
    <div className="absolute z-30" style={{ left: at.x, top: at.y, translate: translate ?? outward(degrees) }}>
      <div
        data-aperture-look-label=""
        className={`pointer-events-auto flex items-center gap-1.5 whitespace-nowrap animate-aperture-chip motion-reduce:animate-none ${className}`}
        onPointerEnter={() => ring.enterPetal(petal)}
        onPointerLeave={() => ring.leavePetal(petal)}
      >
        {petal.label}
        <ApertureEditPencil ring={ring} />
      </div>
      {ring.fanPetal?.id === petal.id ? (
        <ApertureOptionStack
          ring={ring}
          align={left ? "end" : "start"}
          className={`absolute top-full -mt-0.5 ${left ? "right-0" : "left-0"} -mx-2`}
        />
      ) : null}
    </div>
  );
}

export function AskHub({ ring, className, style, children }: { ring: ApertureRingController; className: string; style?: CSSProperties; children?: ReactNode }) {
  const gt = useGT();
  return (
    <button
      type="button"
      disabled={ring.disabled}
      aria-label={gt`Ask or tell it about the selection`}
      data-aperture-look-hub=""
      className={`pointer-events-auto absolute z-20 -translate-1/2 outline-none ${className}`}
      style={style}
      onClick={ring.openAsk}
    >
      {children}
    </button>
  );
}

/** Where each of the ring's keys sits on a circle, first at twelve o'clock. */
export const ringStops = (ring: ApertureRingController, cx: number, cy: number, radius: number, turn = 0) =>
  ring.primaryPetals.map((petal, index) => {
    const degrees = turn + (index * 360) / ring.primaryPetals.length;
    return { petal, degrees, ...around(cx, cy, radius, degrees) };
  });
