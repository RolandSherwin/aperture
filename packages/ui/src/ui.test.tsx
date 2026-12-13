import {
  APERTURE_RING_CONFIG_KEY,
  APERTURE_SKIN_IDS,
  DEFAULT_APERTURE_RING_CONFIG,
  type ApertureSelection,
  type ApertureStorage,
} from "@aperture/core";
import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ApertureActionRing } from "./ApertureActionRing";
import { ApertureHostProvider } from "./ApertureHost";
import { DEFAULT_APERTURE_COMPONENTS } from "./components";
import { gt } from "./i18nTestHelpers";
import { ApertureMarkdown, parseMarkdownBlocks } from "./markdown";
import { APERTURE_SKINS } from "./skins/registry";
import type { ApertureRingAdapter } from "./types";

function memoryStorage(initial: Record<string, string> = {}): ApertureStorage {
  const data = new Map(Object.entries(initial));
  const listeners = new Set<() => void>();
  return {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
  };
}

const SELECTION: ApertureSelection = {
  targetId: "assistant-1",
  text: "distributed Redis cache",
  start: 22,
  end: 45,
  context: "The system deploys a distributed Redis cache.",
};

function renderRing(skin: string) {
  const storage = memoryStorage({
    [APERTURE_RING_CONFIG_KEY]: JSON.stringify({ ...DEFAULT_APERTURE_RING_CONFIG, skin }),
  });
  const adapter: ApertureRingAdapter = {
    send: () => {},
    formatCitation: (selection) => `> ${selection.text}\n\n`,
    subscribeKeys: () => () => {},
    storage,
  };
  return renderToStaticMarkup(
    <ApertureHostProvider host={{ components: DEFAULT_APERTURE_COMPONENTS, storage }}>
      <ApertureActionRing adapter={adapter} selection={SELECTION} onDismiss={() => {}} />
    </ApertureHostProvider>,
  );
}

describe("skins", () => {
  it("ships the three optical skins and each one renders the default petals without card chrome or level labels", () => {
    expect(APERTURE_SKINS.map((skin) => skin.id)).toEqual([...APERTURE_SKIN_IDS]);
    expect(APERTURE_SKINS).toHaveLength(3);
    for (const skin of APERTURE_SKINS) {
      const html = renderRing(skin.id);
      expect(html, skin.id).toContain(`data-aperture-skin="${skin.id}"`);
      expect(html, skin.id).toContain("Zoom in");
      expect(html, skin.id).not.toMatch(/\bL[012]\b/u);
    }
  });

  it("draws a retired or unknown skin as Lens", () => {
    expect(renderRing("halo")).toContain('data-aperture-skin="lens"');
    expect(renderRing("retired-skin")).toContain('data-aperture-skin="lens"');
  });
});

describe("message helpers", () => {
  it("renders the gt call shapes the components use", () => {
    expect(gt`Move ${{ action: "Zoom in" }} up`).toBe("Move Zoom in up");
    expect(gt({ context: "verb" })`Undo`).toBe("Undo");
  });
});

describe("markdown", () => {
  it("keeps a mermaid fence as its own block so a diagram renders inline", () => {
    const blocks = parseMarkdownBlocks("Intro.\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n- one\n- two");
    expect(blocks.map((block) => block.kind)).toEqual(["paragraph", "code", "list"]);
    expect(blocks[1]).toMatchObject({ lang: "mermaid", text: "flowchart LR\n  A --> B" });
  });

  it("zeroes every block's own margin so the container's gap alone spaces blocks", () => {
    const html = renderToStaticMarkup(
      <ApertureMarkdown
        text={"# Title\n\nOne.\n\n> Quoted.\n\n- a\n- b\n\n1. x\n\n```ts\nconst a = 1;\n```\n\n| h |\n| -- |\n| c |"}
        streaming={false}
      />,
    );
    const container = (/^<div class="([^"]*)" style="([^"]*)" data-aperture-markdown="">/u.exec(html)?.[1] ?? "")
      .replaceAll("&amp;", "&")
      .replaceAll("&gt;", ">")
      .split(" ");
    expect(container).toEqual(expect.arrayContaining(["flex", "flex-col", "[&>*]:m-0"]));
    // The gap, size and line height follow the host's own text when a DOM host measured it, else these defaults.
    expect(html).toContain("gap:var(--aperture-host-block-gap, 0.5rem)");
    expect(html).toContain("font-size:var(--aperture-host-text-size, 0.875rem)");
    expect(html).toContain("line-height:var(--aperture-host-leading, 1.625)");
    const blocks = [...html.matchAll(/<(p|blockquote|ul|ol|pre|div)\b(?: [^>]*?class="([^"]*)")?/gu)].slice(1);
    expect(blocks.map((match) => match[1])).toEqual(["p", "p", "blockquote", "ul", "ol", "pre", "div"]);
    for (const [, tag, names = ""] of blocks) {
      expect(names.split(" ").filter((name) => /^-?m[trblxyse]?-/u.test(name)), tag).toEqual([]);
    }
  });
});

describe("@aperture/ui boundary", () => {
  const dir = new URL(".", import.meta.url);
  const files = [
    ...readdirSync(dir).filter((name) => /\.tsx?$/u.test(name)),
    ...readdirSync(new URL("skins/", dir)).map((name) => `skins/${name}`),
  ].filter((name) => !/\.test\.tsx?$|TestHelpers/u.test(name));

  it("imports no host, gt-react or effect package, and never touches window.localStorage", () => {
    const leaks: string[] = [];
    for (const name of files) {
      const source = readFileSync(new URL(name, dir), "utf8");
      for (const match of source.matchAll(/from\s+["']([^"']+)["']/gu)) {
        const spec = match[1]!;
        const ok =
          spec.startsWith(".") ||
          ["react", "react-dom", "react-dom/client", "react-dom/server", "lucide-react", "@aperture/core"].includes(spec);
        if (!ok) leaks.push(`${name} -> ${spec}`);
      }
      if (/localStorage|sessionStorage|@t3tools|desktopBridge/u.test(source)) leaks.push(`${name} touches host storage or T3`);
    }
    expect(leaks).toEqual([]);
  });
});

describe("snapToWords", () => {
  it("widens a quote that starts or ends inside a word to the whole word, and leaves word edges alone", async () => {
    const { snapToWords } = await import("./domHost");
    const text = "A worker leases it for thirty seconds.";
    const at = (from: string, to: string) => snapToWords(text, text.indexOf(from), text.indexOf(to) + to.length);
    const cut = (span: { start: number; end: number }) => text.slice(span.start, span.end);
    expect(cut(at("orker", "lea"))).toBe("worker leases");
    expect(cut(at("worker", "leases"))).toBe("worker leases");
    expect(cut(at(" worker", "seconds."))).toBe(" worker leases it for thirty seconds.");
  });
});
