import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../", import.meta.url);
const tracked = execFileSync("git", ["ls-files", "-co", "--exclude-standard"], { cwd: root, encoding: "utf8" })
  .split("\n")
  .filter(Boolean);
const textFiles = tracked.filter((file) => /\.(tsx?|json|css|md|html|sh)$/u.test(file) && !file.endsWith("package-lock.json") && !file.endsWith("pnpm-lock.yaml"));
const read = (file: string) => readFileSync(new URL(file, root), "utf8");
const IMPORT = /^(?:import|export)\s[^;"']*?from\s*["']([^"']+)["']|^import\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/gmu;
const importsOf = (source: string) => [...source.matchAll(IMPORT)].map((m) => (m[1] ?? m[2] ?? m[3])!);

const inDir = (dir: string) => textFiles.filter((file) => file.startsWith(dir) && /\.tsx?$/u.test(file) && !/\.test\.tsx?$/u.test(file));

describe("repo boundary: zero host leaks", () => {
  it("scans real sources in all three layers", () => {
    expect(inDir("packages/core/src/").length).toBeGreaterThan(10);
    expect(inDir("packages/ui/src/").length).toBeGreaterThan(20);
    expect(inDir("adapters/t3-custom-frontend/src/").length).toBeGreaterThan(0);
  });

  it("core imports nothing but its own siblings", () => {
    const leaks = inDir("packages/core/src/").flatMap((file) =>
      importsOf(read(file)).filter((spec) => !spec.startsWith("./") && !spec.startsWith("node:")).map((spec) => `${file} -> ${spec}`),
    );
    expect(leaks).toEqual([]);
  });

  it("ui imports only core, react and lucide: no adapter, no T3, no i18n or effect package", () => {
    const allowed = new Set(["react", "react-dom", "react-dom/client", "lucide-react", "@aperture/core"]);
    const leaks = inDir("packages/ui/src/").flatMap((file) =>
      importsOf(read(file)).filter((spec) => !spec.startsWith(".") && !allowed.has(spec)).map((spec) => `${file} -> ${spec}`),
    );
    expect(leaks).toEqual([]);
  });

  it("only the adapter knows T3: no package mentions T3 types, paths or its desktop bridge", () => {
    const hits = [...inDir("packages/core/src/"), ...inDir("packages/ui/src/")].filter((file) =>
      /@t3tools|t3code|desktopBridge|gt-react/u.test(read(file)),
    );
    expect(hits).toEqual([]);
  });

  it("the adapter reaches Aperture only through the package entry points", () => {
    const leaks = [...inDir("adapters/t3-custom-frontend/src/"), ...inDir("adapters/replay/src/"), ...inDir("adapters/hermes-plugin/src/")].flatMap((file) =>
      importsOf(read(file)).filter((spec) => /packages\/|@aperture\/(core|ui)\//u.test(spec)).map((spec) => `${file} -> ${spec}`),
    );
    expect(leaks).toEqual([]);
  });

  it("tracked files carry no private path or home directory", () => {
    const PRIVATE = /\/Users\/[A-Za-z]|\/home\/[a-z]|C:\\Users\\|\.local\/state\//u;
    expect(textFiles.filter((file) => PRIVATE.test(read(file)) && file !== "tests/boundary.test.ts")).toEqual([]);
  });
});

describe("the boundary scan itself", () => {
  it("would catch a host import slipped into core or ui", () => {
    const sample = ['import { ThreadId } from "@t3tools/contracts";', 'import { useGT } from "gt-react";', 'import { x } from "./sibling.ts";', "const label = 'a from b';"].join("\n");
    expect(importsOf(sample)).toEqual(["@t3tools/contracts", "gt-react", "./sibling.ts"]);
  });
});
