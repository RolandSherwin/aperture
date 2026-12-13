import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dist = new URL("../build/t3-bundle/", import.meta.url);
const ui = new URL("../packages/ui/dist/", import.meta.url);

describe("Aperture's bundle for T3 Code (run `npm run build:t3-bundle` first)", () => {
  it("is one entry module that exports what the glue file imports", () => {
    expect(existsSync(new URL("aperture.js", dist)), "build/t3-bundle/aperture.js").toBe(true);
    const entry = readFileSync(new URL("aperture.js", dist), "utf8");
    const exported = /export\s*\{([^}]*)\}\s*;?\s*$/u.exec(entry)?.[1] ?? "";
    expect(exported).toMatch(/\bas mountApertureInT3\b|\bmountApertureInT3\b/u);
    expect(exported).toMatch(/\bas foldedTurnIds\b|\bfoldedTurnIds\b/u);
  });

  it("carries Aperture's styles and its own React, and nothing of T3 Code or a backend address", () => {
    const js = readdirSync(dist)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(new URL(name, dist), "utf8"))
      .join("\n");
    expect(js).toContain("aperture-root");
    expect(js).not.toMatch(/from\s*["']react["']/u);
    expect(js).not.toMatch(/@t3tools|desktopBridge|VITE_HTTP_URL|VITE_WS_URL|127\.0\.0\.1|localhost:\d/u);
  });

  it("carries the commit it was built at, so the build a window runs is read, never assumed", () => {
    // The oracle is git itself: the checkout's commit, marked when tracked files differ from it.
    const git = (...args: string[]) => execFileSync("git", args, { cwd: new URL("../", import.meta.url), encoding: "utf8" }).trim();
    const expected = git("rev-parse", "--short=12", "HEAD") + (git("status", "--porcelain", "--untracked-files=no") ? "+changes" : "");
    const js = readdirSync(dist)
      .filter((name) => name.endsWith(".js"))
      .map((name) => readFileSync(new URL(name, dist), "utf8"))
      .join("\n");
    expect(js).toContain(`"${expected}"`);
  });

  it("builds @aperture/ui with its bundled stylesheet", () => {
    expect(existsSync(new URL("index.js", ui))).toBe(true);
    expect(readFileSync(new URL("aperture.css", ui), "utf8")).toContain(".animate-aperture-bloom");
  });
});
