import type { ApertureMermaidRenderer } from "./markdown";

/** The slice of the Mermaid library the renderer uses; the host supplies the library itself. */
export interface MermaidLike {
  initialize(config: { startOnLoad: boolean; securityLevel: "strict"; theme: "neutral" }): void;
  render(id: string, source: string): Promise<{ svg: string }>;
}

/** Draws Mermaid source to an SVG string; the library loads on the first diagram, not at startup. */
export function createMermaidRenderer(load: () => Promise<MermaidLike>): ApertureMermaidRenderer {
  let counter = 0;
  return async (source) => {
    const mermaid = await load();
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: "neutral" });
    counter += 1;
    const { svg } = await mermaid.render(`aperture-mermaid-${counter}`, source);
    return svg;
  };
}
