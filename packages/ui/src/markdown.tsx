import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import { hostCodeBlock } from "./domHost";
import { MermaidBlock } from "./mermaidBlock";
import type { ApertureMarkdownProps } from "./types";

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

const growing = new WeakMap<Element, Animation>();

/**
 * Eases a block that just grew by `grownBy` px (or shrank, if negative), so what follows it glides
 * instead of moving in one frame. Its bottom margin is pulled from -grownBy to 0 while a clip on its
 * bottom edge recedes from grownBy to 0, in one Web Animation: what follows moves with the edge, the
 * new part is uncovered, and the block's own box never changes. An ease still running hands its
 * remaining offset to the next. Nothing runs under reduced motion.
 */
export function easeBlockGrowth(block: HTMLElement, grownBy: number) {
  if (block.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const left = growing.has(block) ? parseFloat(getComputedStyle(block).marginBlockEnd) || 0 : 0;
  const offset = left - grownBy;
  growing.get(block)?.cancel();
  const clip = (px: number) => `inset(-1em -1em ${Math.max(px, 0)}px -1em)`;
  const animation = block.animate(
    [
      { marginBlockEnd: `${offset}px`, clipPath: clip(-offset) },
      { marginBlockEnd: "0px", clipPath: clip(0) },
    ],
    { duration: 220, easing: "ease-out" },
  );
  growing.set(block, animation);
  const release = () => {
    if (growing.get(block) === animation) growing.delete(block);
  };
  animation.onfinish = release;
  animation.oncancel = release;
}

/**
 * Eases each block's change in height, as a streaming paragraph wraps onto a new line, so the
 * blocks after it glide instead of dropping a line in one frame. The ease never changes a block's
 * own box, so the observer never sees it. Each block's first measurement is only its baseline, so
 * text lays out at mount exactly as it renders.
 */
function useBlockHeightEase(container: RefObject<HTMLElement | null>) {
  const observer = useRef<ResizeObserver | null>(null);
  useLayoutEffect(() => {
    const root = container.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    if (!observer.current) {
      const heights = new WeakMap<Element, number>();
      observer.current = new ResizeObserver((entries) => {
        for (const entry of entries) {
          const block = entry.target as HTMLElement;
          if (!block.isConnected) {
            observer.current?.unobserve(block);
            continue;
          }
          const height = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
          const previous = heights.get(block);
          heights.set(block, height);
          if (previous !== undefined && previous !== height) easeBlockGrowth(block, height - previous);
        }
      });
    }
    for (const block of root.children) observer.current.observe(block);
  });
  useLayoutEffect(
    () => () => {
      observer.current?.disconnect();
      observer.current = null;
    },
    [],
  );
}

interface HostCode {
  readonly html: string;
  readonly look: { color: string; background: string; fontFamily: string; fontSize: string };
  /** The host draws each line as its own element with no newline between them. */
  readonly blockLines: boolean;
}

/** The first painted background from `element` up to `stop`: the host's code surface. */
function surfaceOf(element: Element, stop: Element | null) {
  for (let at: Element | null = element; at; at = at === stop ? null : at.parentElement) {
    const background = getComputedStyle(at).backgroundColor;
    if (background && background !== "transparent" && !/rgba\(.*,\s*0\)$/u.test(background)) return background;
  }
  return undefined;
}

const CODE_SURFACE = "color-mix(in srgb, var(--aperture-ink) 6%, transparent)";

/**
 * A fenced code block. When the host already drew this exact code in its copy of the turn, its
 * highlighted rendering is shown, so an edit keeps the host's syntax colours; new code is plain on a
 * quiet surface.
 */
function CodeBlock({ text }: { text: string }) {
  const pre = useRef<HTMLPreElement>(null);
  const [host, setHost] = useState<HostCode | null>(null);
  useLayoutEffect(() => {
    const found = pre.current && hostCodeBlock(pre.current, text);
    if (!found) return setHost(null);
    const code = found.querySelector("code") ?? found;
    const look = getComputedStyle(found);
    setHost({
      html: code.innerHTML,
      look: {
        color: look.color,
        background: surfaceOf(found, found.closest("[data-aperture-original]")) ?? CODE_SURFACE,
        fontFamily: look.fontFamily,
        fontSize: look.fontSize,
      },
      blockLines: !(code.textContent ?? "").includes("\n") && code.querySelector(".line") !== null,
    });
  }, [text]);
  return (
    <pre
      ref={pre}
      className={`overflow-x-auto rounded-lg p-2.5 text-xs ${host?.blockLines ? "[&_.line]:block" : ""}`}
      style={host?.look ?? { background: CODE_SURFACE }}
      data-aperture-code={host ? "host" : ""}
    >
      {host ? <code dangerouslySetInnerHTML={{ __html: host.html }} /> : <code>{text}</code>}
    </pre>
  );
}

// A DOM host sets these on the turn's slot from its own text (`matchHostText`); elsewhere the defaults hold.
const HOST_TEXT = {
  gap: "var(--aperture-host-block-gap, 0.5rem)",
  fontSize: "var(--aperture-host-text-size, 0.875rem)",
  lineHeight: "var(--aperture-host-leading, 1.625)",
  fontFamily: "var(--aperture-host-font, inherit)",
};

export function ApertureMarkdown({ text, streaming }: ApertureMarkdownProps) {
  const blocks = parseMarkdownBlocks(text);
  const container = useRef<HTMLDivElement>(null);
  useBlockHeightEase(container);
  // No preflight reaches the shadow root, and flex children's margins never collapse, so the
  // user agent's block margins (1em on p, pre, ul, blockquote, figure) are zeroed: the gap alone spaces blocks.
  return (
    <div ref={container} className="flex min-w-0 flex-col [&>*]:m-0" style={HOST_TEXT} data-aperture-markdown="">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case "heading":
            return (
              <p
                key={index}
                role="heading"
                aria-level={Math.min(block.level + 2, 6)}
                className="font-semibold"
                // Set like the host's own heading of this level, as measured on its copy of the turn.
                style={{
                  fontSize: `var(--aperture-host-h${block.level}-size, inherit)`,
                  lineHeight: `var(--aperture-host-h${block.level}-leading, inherit)`,
                  fontWeight: `var(--aperture-host-h${block.level}-weight, 600)`,
                }}
              >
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
              <CodeBlock key={index} text={block.text} />
            );
        }
      })}
    </div>
  );
}
