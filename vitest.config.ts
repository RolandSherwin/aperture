import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@aperture/core": at("./packages/core/src/index.ts"),
      "@aperture/ui": at("./packages/ui/src/index.ts"),
    },
  },
  test: { include: ["packages/**/*.test.{ts,tsx}", "adapters/**/*.test.{ts,tsx}", "tests/**/*.test.ts"], environment: "node" },
});
