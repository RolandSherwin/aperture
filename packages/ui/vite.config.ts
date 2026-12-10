import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const core = fileURLToPath(new URL("../core/src/index.ts", import.meta.url));

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@aperture/core": core } },
  build: {
    outDir: "dist",
    emptyOutDir: true,
    lib: {
      entry: {
        index: fileURLToPath(new URL("./src/index.ts", import.meta.url)),
        styles: fileURLToPath(new URL("./src/styles-entry.ts", import.meta.url)),
      },
      formats: ["es"],
      cssFileName: "aperture",
    },
    rollupOptions: { external: ["react", "react-dom", "react/jsx-runtime", "react-dom/client", "lucide-react"] },
  },
});
