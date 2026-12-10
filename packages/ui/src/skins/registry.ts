import { msg } from "../i18n";
import { createElement } from "react";

import { DefaultSkin } from "./DefaultSkin";
import { HaloSkin } from "./HaloSkin";
import { LensSkin } from "./LensSkin";
import { MicroSkin } from "./MicroSkin";
import { OrbitSkin } from "./OrbitSkin";
import type { ApertureRingSkin } from "./types";
import { type ApertureSkinId, toApertureSkinId } from "@aperture/core";

const SKINS: Readonly<Record<ApertureSkinId, ApertureRingSkin>> = {
  default: {
    id: "default",
    name: msg({ context: "ring skin name, the standard look" })`Default`,
    summary: msg`Sculpted frosted-glass petals around a mic hub.`,
    render: (props) => createElement(DefaultSkin, props),
  },
  halo: {
    id: "halo",
    name: msg({ context: "ring skin name" })`Halo`,
    summary: msg`Rounded sectors inside a frosted bezel, with options on a curved outer arc.`,
    render: (props) => createElement(HaloSkin, props),
  },
  lens: {
    id: "lens",
    name: msg({ context: "ring skin name, a camera lens dial" })`Lens`,
    summary: msg`A machined lens dial with labelled keys on hairline spokes.`,
    render: (props) => createElement(LensSkin, props),
  },
  orbit: {
    id: "orbit",
    name: msg({ context: "ring skin name" })`Orbit`,
    summary: msg`Glass tiles on a thin orbital track that stretch into an arc on hover.`,
    render: (props) => createElement(OrbitSkin, props),
  },
  micro: {
    id: "micro",
    name: msg({ context: "ring skin name, the smallest look" })`Micro`,
    summary: msg`A compact icon-only dial that names the hovered action beside it.`,
    render: (props) => createElement(MicroSkin, props),
  },
};

export const APERTURE_SKINS: ReadonlyArray<ApertureRingSkin> = Object.values(SKINS);

export const resolveApertureSkin = (id: string): ApertureRingSkin => SKINS[toApertureSkinId(id)];
