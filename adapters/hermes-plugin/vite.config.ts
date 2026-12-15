import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const pluginSource = at("src/");

/** The only bare specifiers Hermes's uncompiled ESM plugin loader resolves. */
export const HERMES_HOST_MODULES = ["@hermes/plugin-sdk", "react", "react/jsx-runtime"] as const;
const hostModules = new Set<string>(HERMES_HOST_MODULES);

/**
 * Which React an import gets. The plugin's own files (the drawer pane Hermes renders) use the host's
 * React, left as a bare import. Aperture's overlay renders in its own shadow root through react-dom,
 * which Hermes does not hand plugins and which refuses any React but its exact own version, so the
 * overlay and its react-dom carry a private React of their own, bundled in.
 */
const external = (id: string, importer: string | undefined) =>
  id === "@hermes/plugin-sdk" || (hostModules.has(id) && importer !== undefined && importer.startsWith(pluginSource));

// One self-contained ESM file. Diagrams render as the host renders their code: Mermaid is not bundled.
export default defineConfig({
  root: at("."),
  plugins: [react(), tailwindcss()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  resolve: {
    alias: {
      "@aperture/core": at("../../packages/core/src/index.ts"),
      "@aperture/ui": at("../../packages/ui/src/index.ts"),
    },
  },
  build: {
    outDir: at("../../build/hermes-plugin"),
    emptyOutDir: true,
    target: "es2022",
    lib: { entry: at("src/plugin.ts"), formats: ["es"], fileName: () => "plugin.js" },
    rollupOptions: { external, output: { inlineDynamicImports: true } },
  },
});
