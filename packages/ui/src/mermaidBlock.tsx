import { createContext, type RefObject, use, useEffect, useRef, useState } from "react";

import { readMermaidPalette } from "./mermaidRenderer";

/** The Host colours resolved to `#rrggbb`, for a renderer that needs concrete colours. */
export interface MermaidPalette {
  readonly ink: string;
  readonly surface: string;
  readonly accent: string;
}

/** Turns Mermaid source into an SVG string in the given colours. A host or mount option supplies it; none is bundled. */
export type ApertureMermaidRenderer = (source: string, palette: MermaidPalette) => Promise<string>;

export const MermaidContext = createContext<ApertureMermaidRenderer | null>(null);

export function MermaidBlock({ source, streaming }: { source: string; streaming: boolean }) {
  const render = use(MermaidContext);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const palette = useHostPalette(probe);
  useEffect(() => {
    // A half-streamed diagram rarely parses; draw it once the fence closes.
    if (!render || streaming || !palette) return;
    let current = true;
    render(source, palette).then(
      (result) => current && (setSvg(result), setFailed(false)),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [render, source, streaming, palette]);
  useEffect(() => {
    if (host.current && svg !== null) host.current.innerHTML = svg;
  }, [svg]);
  const probeElement = <span ref={probe} hidden style={PROBE_STYLE} />;
  if (render && svg !== null && !failed) {
    return (
      <>
        {probeElement}
        <div
          ref={host}
          role="img"
          aria-label="Diagram"
          className="my-2 animate-aperture-fade overflow-x-auto motion-reduce:animate-none"
          data-aperture-mermaid="rendered"
        />
      </>
    );
  }
  // Streaming or still drawing: half a diagram's source reads as a glitch, so hold its place.
  if (render && !failed) {
    return (
      <figure className="my-2" data-aperture-mermaid="pending">
        {probeElement}
        <div
          role="img"
          aria-label="Drawing diagram"
          aria-busy="true"
          className="h-36 animate-aperture-breathe rounded-lg bg-accent motion-reduce:animate-none"
        />
      </figure>
    );
  }
  return (
    <figure className="my-2" data-aperture-mermaid="source">
      {probeElement}
      <figcaption className="mb-1 text-muted-foreground text-xs">Diagram</figcaption>
      <pre className="overflow-x-auto rounded-lg bg-accent p-2.5 text-xs">{source}</pre>
    </figure>
  );
}

/** A host colour in any CSS form, computed as `color(srgb ...)`: mixing in sRGB converts it. */
const srgbOf = (token: string) => `color-mix(in srgb, var(${token}) 100%, transparent)`;
/** Sets the probe's color, background and border to the ink, surface and accent tokens. */
const PROBE_STYLE = {
  color: srgbOf("--aperture-ink"),
  backgroundColor: srgbOf("--aperture-surface"),
  borderColor: srgbOf("--aperture-accent"),
};
const DARK_SCHEME = "(prefers-color-scheme: dark)";

/**
 * The Host colours as they resolve at the probe, read again when the OS scheme flips (unset host
 * colours follow it) or when the host themes in-page through an attribute on `<html>` or `<body>`
 * (a class, a data attribute, an inline `--aperture-host-*`). Mermaid needs concrete colours, so the
 * diagram re-renders with them.
 */
function useHostPalette(probe: RefObject<HTMLSpanElement | null>): MermaidPalette | null {
  const [palette, setPalette] = useState<MermaidPalette | null>(null);
  useEffect(() => {
    const read = () => {
      if (!probe.current) return;
      const next = readMermaidPalette(probe.current);
      setPalette((last) => (last && last.ink === next.ink && last.surface === next.surface && last.accent === next.accent ? last : next));
    };
    read();
    const scheme = window.matchMedia(DARK_SCHEME);
    scheme.addEventListener("change", read);
    const pageTheme = new MutationObserver(read);
    pageTheme.observe(document.documentElement, { attributes: true });
    pageTheme.observe(document.body, { attributes: true });
    return () => {
      scheme.removeEventListener("change", read);
      pageTheme.disconnect();
    };
  }, [probe]);
  return palette;
}
