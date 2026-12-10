import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dist = new URL("../adapters/t3-custom-frontend/dist/", import.meta.url);
const ui = new URL("../packages/ui/dist/", import.meta.url);

describe("T3 Custom Frontend bundle (run `npm run build:t3` first)", () => {
  it("has index.html at the root with origin-relative asset URLs", () => {
    expect(existsSync(new URL("index.html", dist)), "dist/index.html").toBe(true);
    const html = readFileSync(new URL("index.html", dist), "utf8");
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/gu)].map((match) => match[1]!);
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !url.startsWith("/assets/"))).toEqual([]);
  });

  it("ships Aperture's styles and no hard-coded backend address", () => {
    const js = readdirSync(new URL("assets/", dist))
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(new URL(`assets/${name}`, dist), "utf8"))
      .join("\n");
    expect(js).toContain("aperture-root");
    expect(js).toContain("getLocalEnvironmentBootstraps");
    expect(js).not.toMatch(/VITE_HTTP_URL|VITE_WS_URL|127\.0\.0\.1|localhost:\d/u);
  });

  it("builds @aperture/ui with its bundled stylesheet", () => {
    expect(existsSync(new URL("index.js", ui))).toBe(true);
    expect(readFileSync(new URL("aperture.css", ui), "utf8")).toContain(".animate-aperture-bloom");
  });
});
