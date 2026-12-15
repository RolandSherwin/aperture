import { APERTURE_TURN_ATTR } from "@aperture/ui";

/** Hermes Desktop's theme tokens, by the names its own stylesheet gives them. */
export const HERMES_TOKENS = {
  ink: "var(--foreground)",
  inkMuted: "var(--muted-foreground)",
  surface: "var(--card)",
  edge: "var(--border)",
  accent: "var(--accent)",
  font: "var(--font-sans)",
  mono: "var(--font-mono)",
} as const;

/** Each of Aperture's host tokens, read from the Hermes token it stands for. */
const APERTURE_FROM_HERMES: Readonly<Record<`--aperture-host-${string}`, string>> = {
  "--aperture-host-ink": HERMES_TOKENS.ink,
  "--aperture-host-ink-muted": HERMES_TOKENS.inkMuted,
  "--aperture-host-surface": HERMES_TOKENS.surface,
  "--aperture-host-edge": HERMES_TOKENS.edge,
  "--aperture-host-accent": HERMES_TOKENS.accent,
  "--aperture-host-font": HERMES_TOKENS.font,
  "--aperture-host-mono": HERMES_TOKENS.mono,
};

const STYLE_ID = "aperture-hermes-theme";

/**
 * Hands Hermes's theme to Aperture. Each token resolves on Hermes's own elements, the page and every
 * message, never inside Aperture's shadow roots, where Tailwind's own `--font-*` would shadow
 * Hermes's; the `--aperture-host-*` result inherits in. A token Hermes lacks leaves Aperture's default.
 */
export function installHermesTheme(doc: Document): () => void {
  if (!doc.getElementById(STYLE_ID)) {
    const style = doc.createElement("style");
    style.id = STYLE_ID;
    const declarations = Object.entries(APERTURE_FROM_HERMES).map(([name, value]) => `${name}: ${value};`).join(" ");
    style.textContent = `body, [${APERTURE_TURN_ATTR}] { ${declarations} }`;
    doc.head.append(style);
  }
  return () => doc.getElementById(STYLE_ID)?.remove();
}
