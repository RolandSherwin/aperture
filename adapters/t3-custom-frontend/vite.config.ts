import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// One self-contained module (its own React, styles and Mermaid chunks) that T3 Code's web app
// imports. T3 only calls two functions on it, so nothing of T3's build has to know Aperture's.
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
    // Not `dist`: that folder was the old Custom Frontend, and T3 Code reloads a window that watches it.
    outDir: at("../../build/t3-bundle"),
    emptyOutDir: true,
    target: "es2022",
    lib: { entry: at("src/entry.ts"), formats: ["es"], fileName: "aperture" },
    // T3 Code's build runs the React Compiler over every file it bundles, this one included. Compiled
    // code calls into T3 Code's React while Aperture renders with its own, so every chunk opts out.
    rollupOptions: { output: { banner: '"use no memo";' } },
  },
});
