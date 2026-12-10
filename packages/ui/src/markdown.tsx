import { createContext, type ReactNode, use, useEffect, useRef, useState } from "react";

import type { ApertureMarkdownProps } from "./types";

/** Turns Mermaid source into an SVG string. A host or mount option supplies it; none is bundled. */
export type ApertureMermaidRenderer = (source: string) => Promise<string>;

export const MermaidContext = createContext<ApertureMermaidRenderer | null>(null);

export type MarkdownBlock =
  | { readonly kind: "heading"; readonly level: number; readonly text: string }
  | { readonly kind: "paragraph"; readonly text: string }
  | { readonly kind: "quote"; readonly text: string }
  | { readonly kind: "list"; readonly ordered: boolean; readonly items: ReadonlyArray<string> }
  | { readonly kind: "table"; readonly rows: ReadonlyArray<ReadonlyArray<string>> }
  | { readonly kind: "code"; readonly lang: string; readonly text: string };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([\w-]*)/u;
const LIST = /^\s*(?:([-*+])|(\d+[.)]))\s+(.*)$/u;
const splitRow = (line: string) =>
  line.trim().replace(/^\||\|$/gu, "").split("|").map((cell) => cell.trim());

/** Block-level markdown: headings, lists, quotes, tables and fenced code (including mermaid). */
export function parseMarkdownBlocks(markdown: string): MarkdownBlock[] {
  const lines = markdown.split("\n");
  const blocks: MarkdownBlock[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index]!;
    const fence = FENCE.exec(line);
    if (fence) {
      const body: string[] = [];
      for (index++; index < lines.length && !lines[index]!.trimStart().startsWith(fence[1]!); index++) {
        body.push(lines[index]!);
      }
      index++;
      blocks.push({ kind: "code", lang: fence[2]!.toLowerCase(), text: body.join("\n") });
    } else if (!line.trim()) {
      index++;
    } else if (/^ {0,3}#{1,6}\s/u.test(line)) {
      const level = /^ {0,3}(#+)/u.exec(line)![1]!.length;
      blocks.push({ kind: "heading", level, text: line.replace(/^ {0,3}#+\s+/u, "").trim() });
      index++;
    } else if (line.startsWith(">")) {
      const quote: string[] = [];
      for (; index < lines.length && lines[index]!.startsWith(">"); index++) {
        quote.push(lines[index]!.replace(/^>\s?/u, ""));
      }
      blocks.push({ kind: "quote", text: quote.join("\n") });
    } else if (LIST.test(line)) {
      const items: string[] = [];
      const ordered = LIST.exec(line)![2] !== undefined;
      for (; index < lines.length && LIST.test(lines[index]!); index++) {
        items.push(LIST.exec(lines[index]!)![3]!);
      }
      blocks.push({ kind: "list", ordered, items });
    } else if (line.includes("|") && /^\s*\|?\s*:?-{2,}/u.test(lines[index + 1] ?? "")) {
      const rows = [splitRow(line)];
      for (index += 2; index < lines.length && lines[index]!.includes("|"); index++) {
        rows.push(splitRow(lines[index]!));
      }
      blocks.push({ kind: "table", rows });
    } else {
      const paragraph: string[] = [];
      for (
        ;
        index < lines.length &&
        lines[index]!.trim() &&
        !FENCE.test(lines[index]!) &&
        !/^ {0,3}#{1,6}\s/u.test(lines[index]!) &&
        !LIST.test(lines[index]!);
        index++
      ) {
        paragraph.push(lines[index]!.trim());
      }
      blocks.push({ kind: "paragraph", text: paragraph.join(" ") });
    }
  }
  return blocks;
}

const INLINE = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)|\[([^\]]+)\]\(([^)\s]+)\)/gu;
const SAFE_URL = /^(https?:|mailto:|#|\/)/iu;

export function renderInline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last) out.push(text.slice(last, match.index));
    const key = match.index;
    if (match[1]) out.push(<code key={key} className="rounded bg-accent px-1 text-[0.9em]">{match[1].slice(1, -1)}</code>);
    else if (match[2]) out.push(<strong key={key}>{match[2].slice(2, -2)}</strong>);
    else if (match[3]) out.push(<em key={key}>{match[3].slice(1, -1)}</em>);
    else if (SAFE_URL.test(match[5]!)) {
      out.push(
        <a key={key} href={match[5]} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
          {match[4]}
        </a>,
      );
    } else out.push(match[4]);
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function MermaidBlock({ source, streaming }: { source: string; streaming: boolean }) {
  const render = use(MermaidContext);
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // A half-streamed diagram rarely parses; draw it once the fence closes.
    if (!render || streaming) return;
    let current = true;
    render(source).then(
      (result) => current && (setSvg(result), setFailed(false)),
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [render, source, streaming]);
  useEffect(() => {
    if (host.current && svg !== null) host.current.innerHTML = svg;
  }, [svg]);
  if (render && svg !== null && !failed) {
    return <div ref={host} role="img" aria-label="Diagram" className="my-2 overflow-x-auto" data-aperture-mermaid="rendered" />;
  }
  return (
    <figure className="my-2" data-aperture-mermaid="source">
      <figcaption className="mb-1 text-muted-foreground text-xs">Diagram</figcaption>
      <pre className="overflow-x-auto rounded-lg bg-accent p-2.5 text-xs">{source}</pre>
    </figure>
  );
}

export function ApertureMarkdown({ text, streaming }: ApertureMarkdownProps) {
  const blocks = parseMarkdownBlocks(text);
  return (
    <div className="flex min-w-0 flex-col gap-2 text-sm/relaxed" data-aperture-markdown="">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return (
              <p key={index} role="heading" aria-level={Math.min(block.level + 2, 6)} className="font-semibold">
                {renderInline(block.text)}
              </p>
            );
          case "paragraph":
            return <p key={index}>{renderInline(block.text)}</p>;
          case "quote":
            return (
              <blockquote key={index} className="border-s-2 border-border ps-3 text-muted-foreground">
                {renderInline(block.text)}
              </blockquote>
            );
          case "list": {
            const List = block.ordered ? "ol" : "ul";
            return (
              <List key={index} className={`ps-5 ${block.ordered ? "list-decimal" : "list-disc"}`}>
                {block.items.map((item, at) => (
                  <li key={at}>{renderInline(item)}</li>
                ))}
              </List>
            );
          }
          case "table":
            return (
              <div key={index} className="overflow-x-auto">
                <table className="w-full border-collapse text-xs">
                  <tbody>
                    {block.rows.map((row, at) => (
                      <tr key={at} className="border-b border-border">
                        {row.map((cell, col) =>
                          at === 0 ? (
                            <th key={col} className="px-2 py-1 text-start font-semibold">{renderInline(cell)}</th>
                          ) : (
                            <td key={col} className="px-2 py-1">{renderInline(cell)}</td>
                          ),
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "code":
            return block.lang === "mermaid" ? (
              <MermaidBlock key={index} source={block.text} streaming={streaming && index === blocks.length - 1} />
            ) : (
              <pre key={index} className="overflow-x-auto rounded-lg bg-accent p-2.5 text-xs">
                <code>{block.text}</code>
              </pre>
            );
        }
      })}
    </div>
  );
}
