import type { ApertureMermaidRenderer, MermaidPalette } from "./mermaidBlock";

export type MermaidThemeVariables = ReturnType<typeof mermaidThemeVariables>;

/** The slice of the Mermaid library the renderer uses; the host supplies the library itself. */
export interface MermaidLike {
  initialize(config: {
    startOnLoad: boolean;
    securityLevel: "strict";
    theme: "base";
    themeVariables: MermaidThemeVariables;
  }): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

const channels = (hex: string) => [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16));
const toHex = (rgb: number[]) => `#${rgb.map((c) => Math.round(c).toString(16).padStart(2, "0")).join("")}`;
/** `share` of `top` mixed into `base`, in sRGB, as CSS `color-mix(in srgb, top share, base)` does. */
const mix = (top: string, share: number, base: string) => {
  const under = channels(base);
  return toHex(channels(top).map((c, i) => c * share + under[i]! * (1 - share)));
};
/** WCAG relative luminance, 0 for black to 1 for white. */
const luminance = (hex: string) =>
  channels(hex).reduce((sum, c, i) => {
    const s = c / 255;
    return sum + [0.2126, 0.7152, 0.0722][i]! * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4);
  }, 0);

/**
 * Mermaid's theme in the Host colours, for its `base` theme. Mermaid derives every diagram type's
 * colours from these, so flowcharts, sequence diagrams and the rest all follow the host. Fills are
 * a few percent of ink over the surface and every text is ink, so text reads wherever ink reads on
 * the surface.
 */
export function mermaidThemeVariables({ ink, surface, accent }: MermaidPalette) {
  const fill = mix(ink, 0.05, surface);
  const edge = mix(ink, 0.34, surface);
  const line = mix(ink, 0.62, surface);
  return {
    darkMode: luminance(surface) < luminance(ink),
    background: surface,
    fontFamily: "inherit",
    mainBkg: fill,
    primaryColor: fill,
    primaryTextColor: ink,
    primaryBorderColor: edge,
    secondaryColor: mix(ink, 0.09, surface),
    secondaryTextColor: ink,
    secondaryBorderColor: edge,
    tertiaryColor: mix(ink, 0.02, surface),
    tertiaryTextColor: ink,
    tertiaryBorderColor: edge,
    nodeBorder: edge,
    nodeTextColor: ink,
    lineColor: line,
    textColor: ink,
    titleColor: ink,
    edgeLabelBackground: fill,
    clusterBkg: mix(ink, 0.03, surface),
    clusterBorder: mix(ink, 0.14, surface),
    actorBkg: fill,
    actorBorder: edge,
    actorTextColor: ink,
    actorLineColor: line,
    signalColor: line,
    signalTextColor: ink,
    labelBoxBkgColor: fill,
    labelBoxBorderColor: edge,
    labelTextColor: ink,
    loopTextColor: ink,
    noteBkgColor: mix(accent, 0.14, surface),
    noteTextColor: ink,
    noteBorderColor: mix(accent, 0.5, surface),
    activationBkgColor: mix(ink, 0.09, surface),
    activationBorderColor: edge,
    sequenceNumberColor: surface,
  };
}

const COLOUR = /^(?:rgba?\((?<rgb>[^)]*)\)|color\(srgb\s+(?<srgb>[^)]*)\))$/u;

/** A computed legacy rgb or `color(srgb ...)` value as `#rrggbb`; alpha is dropped. */
export function cssColourToHex(computed: string): string {
  const match = COLOUR.exec(computed.trim());
  const body = match?.groups?.["rgb"] ?? match?.groups?.["srgb"];
  const parts = body?.split(/[\s,/]+/u).filter(Boolean).slice(0, 3).map(Number);
  if (!parts || parts.length < 3 || parts.some(Number.isNaN)) {
    throw new Error(`Aperture cannot read the computed colour "${computed}"; give the host colour in an sRGB form`);
  }
  const scale = match?.groups?.["rgb"] === undefined ? 255 : 1;
  // A wide-gamut colour clips to the sRGB cube, as the browser paints it on an sRGB screen.
  return toHex(parts.map((c) => Math.min(255, Math.max(0, c * scale))));
}

/** The Host colours as they resolve at `probe`, which sets color, background-color and border-color to the ink, surface and accent tokens. */
export function readMermaidPalette(probe: Element): MermaidPalette {
  const style = getComputedStyle(probe);
  return {
    ink: cssColourToHex(style.color),
    surface: cssColourToHex(style.backgroundColor),
    accent: cssColourToHex(style.borderTopColor),
  };
}

/** Draws Mermaid source to an SVG string; the library loads on the first diagram, not at startup. */
export function createMermaidRenderer(load: () => Promise<MermaidLike>): ApertureMermaidRenderer {
  let counter = 0;
  return async (source, palette) => {
    const mermaid = await load();
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeVariables: mermaidThemeVariables(palette) });
    counter += 1;
    const { svg } = await mermaid.render(`aperture-mermaid-${counter}`, source);
    return svg;
  };
}
