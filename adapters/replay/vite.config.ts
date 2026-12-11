import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

// The traces are bundled into the page, so a replay makes no request beyond its own assets.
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
