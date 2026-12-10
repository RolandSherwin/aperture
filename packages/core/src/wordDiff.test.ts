import { describe, expect, it } from "vitest";

import { diffWords } from "./wordDiff.ts";

const side = (parts: ReturnType<typeof diffWords>, skip: "add" | "del") =>
  parts
    .filter((part) => part.kind !== skip)
    .map((part) => part.text)
    .join("");

describe("diffWords", () => {
  it("marks an inserted word", () => {
    expect(diffWords("use a cache", "use a Redis cache")).toEqual([
      { kind: "same", text: "use a " },
      { kind: "add", text: "Redis " },
      { kind: "same", text: "cache" },
    ]);
  });

  it("marks a deleted word", () => {
    expect(diffWords("a very fast cache", "a fast cache")).toEqual([
      { kind: "same", text: "a " },
      { kind: "del", text: "very " },
      { kind: "same", text: "fast cache" },
    ]);
  });

  it("marks a replaced word as a deletion then an addition", () => {
    expect(diffWords("deploy Redis now", "deploy SQLite now")).toEqual([
      { kind: "same", text: "deploy " },
      { kind: "del", text: "Redis" },
      { kind: "add", text: "SQLite" },
      { kind: "same", text: " now" },
    ]);
  });

  it("keeps paragraphs and line breaks so each side rebuilds exactly", () => {
    const before = "Intro line.\n\nThe cache is slow.\n  - item one\n\nOutro.";
    const after = "Intro line.\n\nThe cache is fast now.\n  - item one\n\nOutro.\n";
    const parts = diffWords(before, after);

    expect(side(parts, "add")).toBe(before);
    expect(side(parts, "del")).toBe(after);
    expect(parts.filter((part) => part.kind !== "same").map((part) => part.text)).toEqual([
      "slow.",
      "fast now.",
      "\n",
    ]);
  });

  it("bounds a whole rewrite of a long message to one deletion and one addition", () => {
    const before = Array.from({ length: 4000 }, (_, index) => `old${index}`).join(" ");
    const after = Array.from({ length: 4000 }, (_, index) => `new${index}`).join(" ");

    expect(diffWords(before, after)).toEqual([
      { kind: "del", text: before },
      { kind: "add", text: after },
    ]);
  });
});
