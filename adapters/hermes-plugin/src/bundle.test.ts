// Guards an outside format: Hermes Desktop loads `plugin.js` uncompiled, resolving only the three
// bare specifiers its loader maps, and calls the module's default export.
import { existsSync, readFileSync } from "node:fs";
import { parseAst } from "vite";
import { describe, expect, it } from "vitest";

import { HERMES_HOST_MODULES } from "../vite.config";

const bundle = new URL("../../../build/hermes-plugin/plugin.js", import.meta.url);

type Node = { type: string; [key: string]: unknown };

/** Every module specifier the file names: static imports, re-exports and dynamic `import()`. */
function specifiersOf(source: string): string[] {
  const found: string[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (typeof node !== "object" || node === null) return;
    const n = node as Node;
    const from = (n["source"] as Node | null | undefined) ?? null;
    if (/^(Import|ExportNamed|ExportAll)Declaration$|^ImportExpression$/u.test(n.type) && from) {
      found.push(from.type === "Literal" ? String(from["value"]) : `<computed ${from.type}>`);
    }
    for (const value of Object.values(n)) if (typeof value === "object") visit(value);
  };
  visit(parseAst(source));
  return found;
}

describe("the built Hermes plugin (run `npm run build:hermes` first)", () => {
  it("is one ESM file whose only imports are the specifiers Hermes's loader resolves", () => {
    expect(existsSync(bundle), "build/hermes-plugin/plugin.js").toBe(true);
    const imports = specifiersOf(readFileSync(bundle, "utf8"));
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.filter((spec) => !(HERMES_HOST_MODULES as ReadonlyArray<string>).includes(spec))).toEqual([]);
    expect(new Set(imports)).toEqual(new Set(HERMES_HOST_MODULES));
  });

  it("exports the plugin as its default, and carries Aperture's styles", () => {
    const source = readFileSync(bundle, "utf8");
    const program = parseAst(source) as unknown as { body: Node[] };
    const exported = program.body
      .filter((node) => node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration")
      .flatMap((node) => (node.type === "ExportDefaultDeclaration" ? ["default"] : ((node["specifiers"] as Node[]) ?? []).map((s) => String((s["exported"] as Node)["name"]))));
    expect(exported).toEqual(["default"]);
    expect(source).toContain("aperture-root");
  });

  it("would catch a stray bare import, a dynamic chunk or a computed import", () => {
    const sample = 'import a from "react-dom/client";\nexport * from "./chunk.js";\nconst m = () => import("mermaid");\nimport(name);';
    expect(specifiersOf(sample)).toEqual(["react-dom/client", "./chunk.js", "mermaid", "<computed Identifier>"]);
  });
});
