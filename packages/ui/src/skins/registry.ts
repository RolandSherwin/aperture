import { createElement } from "react";

import { type ApertureSkinId, toApertureSkinId } from "@aperture/core";
import { msg } from "../i18n";
import { FROST, LENS, LIQUID, type OpticalLook } from "./OpticalLooks";
import { OpticalRing } from "./OpticalRing";
import { DIAL_PX } from "./optical";
import type { ApertureRingSkin } from "./types";

const optical = (look: OpticalLook): Pick<ApertureRingSkin, "box" | "render"> => ({
  box: { width: DIAL_PX, height: DIAL_PX },
  render: ({ ring }) => createElement(OpticalRing, { ring, look }),
});

const SKINS: Readonly<Record<ApertureSkinId, ApertureRingSkin>> = {
  lens: {
    id: "lens",
    name: msg({ context: "ring skin name, a machined camera lens" })`Lens`,
    summary: msg`A machined lens: one detent lit, everything else brushed metal.`,
    ...optical(LENS),
  },
  liquid: {
    id: "liquid",
    name: msg({ context: "ring skin name, drops of glass" })`Liquid`,
    summary: msg`Crystal droplets that bend the light where you point.`,
    ...optical(LIQUID),
  },
  frost: {
    id: "frost",
    name: msg({ context: "ring skin name, frosted glass" })`Frost`,
    summary: msg`A frosted disc of hairlines with one indigo sector.`,
    ...optical(FROST),
  },
};

export const APERTURE_SKINS: ReadonlyArray<ApertureRingSkin> = Object.values(SKINS);

export const resolveApertureSkin = (id: string): ApertureRingSkin => SKINS[toApertureSkinId(id)];
