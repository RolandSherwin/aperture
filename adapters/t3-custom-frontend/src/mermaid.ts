import type { ApertureMermaidRenderer } from "@aperture/ui";

let counter = 0;

/** Draws Mermaid source to an SVG string; the library loads on the first diagram, not at startup. */
export const renderMermaid: ApertureMermaidRenderer = async (source) => {
  const { default: mermaid } = await import("mermaid");
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" });
  counter += 1;
  const { svg } = await mermaid.render(`aperture-mermaid-${counter}`, source);
  return svg;
};
