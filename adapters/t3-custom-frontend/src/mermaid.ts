import { createMermaidRenderer } from "@aperture/ui";

export const renderMermaid = createMermaidRenderer(() => import("mermaid").then((m) => m.default));
