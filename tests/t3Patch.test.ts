import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module the check runs as T3 Code's provider; it carries no types.
import { replyFor } from "../adapters/t3-custom-frontend/check/agent.mjs";

const t3 = new URL("../adapters/t3-custom-frontend/t3/", import.meta.url);
const read = (name: string) => readFileSync(new URL(name, t3), "utf8");
const pin = JSON.parse(read("pin.json")) as { tag: string; commit: string; patch: string; patched: string[] };

describe("the T3 Code patch", () => {
  const patch = read(pin.patch);

  it("is named for the pinned tag and touches exactly the files the build script resets", () => {
    expect(pin.patch).toBe(`t3code-${pin.tag}.patch`);
    expect(pin.commit).toMatch(/^[0-9a-f]{40}$/u);
    const touched = [...patch.matchAll(/^\+\+\+ b\/(.+)$/gmu)].map((match) => match[1]);
    expect(touched.sort()).toEqual([...pin.patched].sort());
  });

  it("stays small: a patch that grows is turning into a fork", () => {
    const added = patch.split("\n").filter((line) => /^\+(?!\+\+)/u.test(line)).length;
    const removed = patch.split("\n").filter((line) => /^-(?!--)/u.test(line)).length;
    expect({ added, removed }).toEqual({ added: 13, removed: 16 });
  });

  it("marks a turn, its text and its slot with the attributes the DOM host looks for", () => {
    for (const attribute of ["data-aperture-turn", "data-aperture-original", "data-aperture-slot"]) {
      expect(patch).toContain(attribute);
    }
  });

  it("keeps T3 Code's licence notice beside the patch", () => {
    expect(read("LICENSE.t3code")).toMatch(/MIT License[\s\S]*T3 Tools Inc\./u);
  });

  it("ships a glue file that imports T3 Code only by relative path or its own packages, and Aperture only as the bundle", () => {
    const glue = read("ApertureTimeline.tsx");
    const imports = [...glue.matchAll(/from\s+"([^"]+)"/gu)].map((match) => match[1]!);
    expect(imports.filter((spec) => !spec.startsWith("../") && !spec.startsWith("@t3tools/") && spec !== "./bundle/aperture.js" && spec !== "react")).toEqual([]);
  });
});

describe("the check's scripted agent", () => {
  it("answers the question after a tool run, and answers edits by the action they name", () => {
    const text = (prompt: string) => (replyFor(prompt) as { text: string }).text;
    expect(replyFor("How does our job queue handle a job that keeps failing?")).toMatchObject({ tool: true });
    expect(text("How does our job queue handle a job that keeps failing?")).toContain("attempt count of zero");
    expect(text("Zoom in: Zoom in on the cited passage.\n\n[Assistant quote](t3-citation://v1/e/t/m?text=x)")).toContain("nobody else can take it");
    expect(text("Diagram: Draw it.")).toMatch(/^```mermaid/u);
    expect(text("<!-- aperture:v2 mode=attach op=diagram scope=phrase target=t start=0 end=4 label=Diagram -->\n> text")).toMatch(/^```mermaid/u);
  });
});
