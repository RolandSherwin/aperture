import { msg } from "../i18n";
import { createElement } from "react";

import { DefaultSkin } from "./DefaultSkin";
import {
  BloomSkin,
  CapsuleSkin,
  FrostSkin,
  IrisSkin,
  LineSkin,
  LiquidSkin,
  MatteSkin,
  PrismSkin,
  SmokeSkin,
  TypeSkin,
} from "./LookSkins";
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
  frost: {
    id: "frost",
    name: msg({ context: "ring skin name" })`Frost`,
    summary: msg`One frosted disc with a hairline edge.`,
    box: { width: 132, height: 132 },
    render: (props) => createElement(FrostSkin, props),
  },
  liquid: {
    id: "liquid",
    name: msg({ context: "ring skin name" })`Liquid`,
    summary: msg`Clear glass beads with a bright rim.`,
    box: { width: 148, height: 148 },
    render: (props) => createElement(LiquidSkin, props),
  },
  smoke: {
    id: "smoke",
    name: msg({ context: "ring skin name" })`Smoke`,
    summary: msg`A dark smoked-glass dial in either theme.`,
    box: { width: 136, height: 136 },
    render: (props) => createElement(SmokeSkin, props),
  },
  capsule: {
    id: "capsule",
    name: msg({ context: "ring skin name" })`Capsule`,
    summary: msg`A horizontal frosted pill of keys.`,
    box: { width: 240, height: 44 },
    render: (props) => createElement(CapsuleSkin, props),
  },
  matte: {
    id: "matte",
    name: msg({ context: "ring skin name" })`Matte`,
    summary: msg`Raised paper keys, no glass.`,
    box: { width: 120, height: 120 },
    render: (props) => createElement(MatteSkin, props),
  },
  line: {
    id: "line",
    name: msg({ context: "ring skin name" })`Line`,
    summary: msg`One hairline circle, nothing filled.`,
    box: { width: 116, height: 116 },
    render: (props) => createElement(LineSkin, props),
  },
  iris: {
    id: "iris",
    name: msg({ context: "ring skin name" })`Iris`,
    summary: msg`Six frosted aperture blades.`,
    box: { width: 116, height: 116 },
    render: (props) => createElement(IrisSkin, props),
  },
  bloom: {
    id: "bloom",
    name: msg({ context: "ring skin name" })`Bloom`,
    summary: msg`A dot cluster that blooms under the pointer.`,
    box: { width: 76, height: 76 },
    render: (props) => createElement(BloomSkin, props),
  },
  type: {
    id: "type",
    name: msg({ context: "ring skin name" })`Type`,
    summary: msg`The actions as words, nothing else.`,
    box: { width: 220, height: 128 },
    render: (props) => createElement(TypeSkin, props),
  },
  prism: {
    id: "prism",
    name: msg({ context: "ring skin name" })`Prism`,
    summary: msg`A glass orb with a spectral rim.`,
    box: { width: 172, height: 172 },
    render: (props) => createElement(PrismSkin, props),
  },
};

export const APERTURE_SKINS: ReadonlyArray<ApertureRingSkin> = Object.values(SKINS);

export const resolveApertureSkin = (id: string): ApertureRingSkin => SKINS[toApertureSkinId(id)];
