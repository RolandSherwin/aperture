import { locateCitedSpan, type Span } from "./markdownSpans.ts";

export interface ApertureQuoteAnchor {
  readonly text: string;
  readonly start: number;
  /** The rendered text around the quote, so a repeated phrase re-anchors to the right occurrence. */
  readonly context: string;
}

const squash = (text: string) => text.replace(/\s+/gu, " ");

function commonSuffix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}

function commonPrefix(a: string, b: string): number {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/**
 * Finds a quote again in markdown that has since changed (earlier edits shift every offset).
 * Among exact matches the surrounding context decides, then distance from the old offset; with
 * no exact match it falls back to the whitespace- and markdown-tolerant locator.
 */
export function reanchorQuote(markdown: string, anchor: ApertureQuoteAnchor): Span | null {
  const { text, start, context } = anchor;
  if (!text) return null;
  const at = context.indexOf(text);
  const before = at === -1 ? "" : squash(context.slice(0, at));
  const after = at === -1 ? "" : squash(context.slice(at + text.length));
  let best: { span: Span; score: number; distance: number } | null = null;
  for (let found = markdown.indexOf(text); found !== -1; found = markdown.indexOf(text, found + 1)) {
    const span = { start: found, end: found + text.length };
    const score =
      commonSuffix(squash(markdown.slice(Math.max(0, found - 200), found)), before) +
      commonPrefix(squash(markdown.slice(span.end, span.end + 200)), after);
    const distance = Math.abs(found - start);
    if (!best || score > best.score || (score === best.score && distance < best.distance)) {
      best = { span, score, distance };
    }
  }
  return best?.span ?? locateCitedSpan(markdown, text, start);
}
