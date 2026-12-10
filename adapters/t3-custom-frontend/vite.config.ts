import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// T3 Code serves the build folder at its own origin: index.html at the root, asset URLs that are
// absolute paths (`/assets/…`), and hash routing so a reload returns to the same thread.
export default defineConfig({
  root: at("."),
  base: "/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@aperture/core": at("../../packages/core/src/index.ts"),
      "@aperture/ui": at("../../packages/ui/src/index.ts"),
    },
  },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
