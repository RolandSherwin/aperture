import type { ApertureMermaidRenderer } from "./markdown";

/** The slice of the Mermaid library the renderer uses; the host supplies the library itself. */
export interface MermaidLike {
  initialize(config: { startOnLoad: boolean; securityLevel: "strict"; theme: "base"; themeCSS: string }): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

/**
 * Flowchart colours in Aperture's tokens. Mermaid appends this after its own rules, under the same
 * `#id` scope and with the same selectors, so these win. The SVG lands inside `.aperture-root`, so the
 * tokens resolve live and the diagram follows the host colours without a re-render.
 */
const FLOWCHART_CSS = `
.node rect, .node circle, .node ellipse, .node polygon, .node path {
  fill: color-mix(in srgb, var(--aperture-ink) 5%, var(--aperture-surface));
  stroke: color-mix(in srgb, var(--aperture-ink) 34%, transparent);
}
.label, .label text, span, p, .nodeLabel, .edgeLabel {
  color: var(--aperture-ink);
  fill: var(--aperture-ink);
}
.flowchart-link, .edgePaths .path { stroke: var(--aperture-ink-muted); }
.marker, .arrowheadPath { fill: var(--aperture-ink-muted); stroke: var(--aperture-ink-muted); }
.edgeLabel, .edgeLabel p, .labelBkg { background-color: color-mix(in srgb, var(--aperture-surface) 80%, var(--aperture-lit)); }
.edgeLabel rect { fill: color-mix(in srgb, var(--aperture-surface) 80%, var(--aperture-lit)); }
.cluster rect { fill: color-mix(in srgb, var(--aperture-ink) 3%, transparent); stroke: var(--aperture-edge); }
.cluster text, .cluster-label text { fill: var(--aperture-ink-muted); }
.cluster span, .cluster-label span { color: var(--aperture-ink-muted); }
`;

/** Draws Mermaid source to an SVG string; the library loads on the first diagram, not at startup. */
export function createMermaidRenderer(load: () => Promise<MermaidLike>): ApertureMermaidRenderer {
  let counter = 0;
  return async (source) => {
    const mermaid = await load();
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "base", themeCSS: FLOWCHART_CSS });
    counter += 1;
    const { svg } = await mermaid.render(`aperture-mermaid-${counter}`, source);
    return svg;
  };
}
