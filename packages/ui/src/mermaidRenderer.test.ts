import { describe, expect, it } from "vitest";

import { mermaidThemeVariables } from "./mermaidRenderer";

/** WCAG 2.x contrast of two `#rrggbb` colours, written from the spec rather than the renderer. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((at) => {
      const c = Number.parseInt(hex.slice(at, at + 2), 16) / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

const schemes = [
  { scheme: "light", palette: { ink: "#000000", surface: "#ffffff", accent: "#3b82f6" }, dark: false },
  { scheme: "dark", palette: { ink: "#ffffff", surface: "#121212", accent: "#3b82f6" }, dark: true },
] as const;

/** Each text Mermaid draws, and what it draws it on, across flowcharts and sequence diagrams. */
const pairs = [
  ["primaryTextColor", "primaryColor"],
  ["actorTextColor", "actorBkg"],
  ["noteTextColor", "noteBkgColor"],
  ["signalTextColor", "background"],
  ["labelTextColor", "labelBoxBkgColor"],
] as const;

describe.each(schemes)("Mermaid theme variables on a $scheme host", ({ palette, dark }) => {
  const theme = mermaidThemeVariables(palette);

  it.each(pairs)("draws %s on %s at 4.5:1 or more", (text, ground) => {
    const [fg, bg] = [theme[text], theme[ground]];
    expect(fg, text).toMatch(/^#[0-9a-f]{6}$/u);
    expect(bg, ground).toMatch(/^#[0-9a-f]{6}$/u);
    expect(contrast(fg, bg), `${text} ${fg} on ${ground} ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  it("tells Mermaid the scheme", () => {
    expect(theme.darkMode).toBe(dark);
  });
});
