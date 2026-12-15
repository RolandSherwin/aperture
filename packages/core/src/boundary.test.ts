import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { reanchorQuote } from "./reanchor.ts";

const dir = new URL(".", import.meta.url);
const sources = readdirSync(dir)
  .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
  .map((name) => [name, readFileSync(new URL(name, dir), "utf8")] as const);

const IMPORT = /(?:^|\n)\s*(?:import|export)\s[^"'`]*?from\s*["'`]([^"'`]+)["'`]|import\(\s*["'`]([^"'`]+)["'`]\s*\)/gu;
const FORBIDDEN_SPECIFIER = /^(react|react-dom|react\/.*|gt-react|effect(\/.*)?|lucide-react|@t3tools\/.*|~\/.*|@aperture\/ui)$/u;
const FORBIDDEN_GLOBALS = /\b(window|document|localStorage|sessionStorage|navigator|HTMLElement|desktopBridge)\b/u;

describe("@aperture/core stays pure", () => {
  it("scans every core source", () => {
    expect(sources.map(([name]) => name)).toEqual(
      expect.arrayContaining([
        "codec.ts", "projection.ts", "wordDiff.ts", "markdownSpans.ts", "queue.ts", "dispatch.ts",
        "redirectPredictor.ts", "ringGeometry.ts", "shortcuts.ts", "defaultPetals.ts", "ringStorage.ts",
        "capabilities.ts", "editJob.ts", "selectionKind.ts", "sanitizeSelection.ts",
      ]),
    );
  });

  it("imports only relative siblings, never React, a host or gt-react", () => {
    const leaks = sources.flatMap(([name, source]) =>
      [...source.matchAll(IMPORT)]
        .map((match) => match[1] ?? match[2]!)
        .filter((spec) => FORBIDDEN_SPECIFIER.test(spec) || (!spec.startsWith("./") && !spec.startsWith("node:")))
        .map((spec) => `${name} -> ${spec}`),
    );
    expect(leaks).toEqual([]);
  });

  it("touches no DOM, window or storage global", () => {
    const hits = sources
      .filter(([, source]) => FORBIDDEN_GLOBALS.test(source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gmu, "")))
      .map(([name]) => name);
    expect(hits).toEqual([]);
  });
});

describe("reanchorQuote", () => {
  const markdown = "Cache the user. Then read it.\n\nLater we cache the user again, after a restart.";
  it("uses the surrounding context to pick the right repeat of a phrase", () => {
    const second = markdown.lastIndexOf("cache the user");
    const span = reanchorQuote(markdown, { text: "cache the user", start: 0, context: "Later we cache the user again" });
    expect(span).toEqual({ start: second, end: second + "cache the user".length });
  });
  it("falls back to the nearest offset, and survives an earlier edit shifting offsets", () => {
    const shifted = `Preface added by an earlier edit. ${markdown}`;
    const span = reanchorQuote(shifted, { text: "read it", start: 26, context: "Then read it." });
    expect(shifted.slice(span!.start, span!.end)).toBe("read it");
  });
  it("is null when the quote is gone entirely", () => {
    expect(reanchorQuote("nothing relevant here", { text: "zebra crossing protocol", start: 0, context: "" })).toBeNull();
  });
});
