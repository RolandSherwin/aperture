export { ApertureRoot } from "./ApertureRoot";
export { ApertureThread } from "./ApertureThread";
export { ApertureHostProvider, useApertureHost } from "./ApertureHost";
export { DEFAULT_APERTURE_COMPONENTS } from "./components";
export {
  APERTURE_NOTE_TURN_ATTR,
  APERTURE_ORIGINAL_ATTR,
  APERTURE_SLOT_ATTR,
  APERTURE_TURN_ATTR,
  type ApertureTurnFeed,
  createDomHostAdapter,
  createDomStorage,
  matchHostText,
  selectionFromQuote,
} from "./domHost";
export { ApertureMarkdown, parseMarkdownBlocks } from "./markdown";
export { type ApertureMermaidRenderer, type MermaidPalette } from "./mermaidBlock";
export { createMermaidRenderer, type MermaidLike, mermaidThemeVariables, type MermaidThemeVariables } from "./mermaidRenderer";
export { type ApertureMount, type MountApertureOptions, mountAperture } from "./mount";
export { apertureTrail, copyApertureTrail } from "./ApertureTrail";
export { APERTURE_CSS, shadowMountPoint } from "./shadow";
export { APERTURE_SKINS, resolveApertureSkin } from "./skins/registry";
export type { ApertureRingSkin } from "./skins/types";
export type * from "./types";
export {
  type ApertureController,
  type ApertureDomAdapter,
  type UseApertureOptions,
  useAperture,
} from "./useAperture";
