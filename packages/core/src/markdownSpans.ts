interface Projection {
  readonly text: string;
  readonly offsets: ReadonlyArray<number>;
}

export interface Span {
  readonly start: number;
  readonly end: number;
}

function identityProjection(raw: string): Projection {
  return { text: raw, offsets: Array.from(raw, (_, index) => index) };
}

function collapseWhitespace({ text, offsets }: Projection): Projection {
  let collapsed = "";
  const kept: number[] = [];
  for (let index = 0; index < text.length; index++) {
    const space = /\s/u.test(text[index]!);
    if (space && collapsed.endsWith(" ")) continue;
    collapsed += space ? " " : text[index];
    kept.push(offsets[index]!);
  }
  return { text: collapsed, offsets: kept };
}

function withoutWhitespace({ text, offsets }: Projection): Projection {
  let kept = "";
  const at: number[] = [];
  for (let index = 0; index < text.length; index++) {
    if (/\s/u.test(text[index]!)) continue;
    kept += text[index];
    at.push(offsets[index]!);
  }
  return { text: kept, offsets: at };
}

const LINK = /!?\[([^\]\n]*)\]\([^)\n]*\)/gu;
const LINE_PREFIX = /^[ \t]*(?:(?:#{1,6}|[-*+]|\d+[.)])[ \t]+|>[ \t]?)+/gmu;
const INLINE_MARKER = /\*+|~~|`+|(?<!\w)_+|_+(?!\w)/gu;

function markdownLinks(raw: string): Span[] {
  return [...raw.matchAll(LINK)].map((match) => ({
    start: match.index,
    end: match.index + match[0].length,
  }));
}

function stripMarkdown(raw: string): Projection {
  const skip = new Array<boolean>(raw.length).fill(false);
  const mark = (start: number, end: number) => skip.fill(true, start, end);
  for (const match of raw.matchAll(LINK)) {
    const textStart = match.index + match[0].indexOf("[") + 1;
    mark(match.index, textStart);
    mark(textStart + match[1]!.length, match.index + match[0].length);
  }
  for (const match of raw.matchAll(LINE_PREFIX)) mark(match.index, match.index + match[0].length);
  for (const match of raw.matchAll(INLINE_MARKER)) mark(match.index, match.index + match[0].length);
  let text = "";
  const offsets: number[] = [];
  for (let index = 0; index < raw.length; index++) {
    if (skip[index]) continue;
    text += raw[index];
    offsets.push(index);
  }
  return { text, offsets };
}

function findNearest(projection: Projection, needle: string, near: number): Span | null {
  if (!needle) return null;
  let best: Span | null = null;
  for (
    let found = projection.text.indexOf(needle);
    found !== -1;
    found = projection.text.indexOf(needle, found + 1)
  ) {
    const span = {
      start: projection.offsets[found]!,
      end: projection.offsets[found + needle.length - 1]! + 1,
    };
    if (!best || Math.abs(span.start - near) < Math.abs(best.start - near)) best = span;
  }
  return best;
}

const isBalanced = (text: string) =>
  ["*", "`", "~"].every((char) => text.split(char).length % 2 === 1) &&
  (text.match(INLINE_MARKER) ?? []).filter((marker) => marker.startsWith("_")).length % 2 === 0;

function widenToMarkdown(raw: string, span: Span): Span {
  let { start, end } = span;
  for (const link of markdownLinks(raw)) {
    const overlaps = link.start < end && start < link.end;
    const textStart = raw.indexOf("[", link.start) + 1;
    const textEnd = raw.indexOf("](", textStart);
    if (overlaps && !(start >= textStart && end <= textEnd)) {
      start = Math.min(start, link.start);
      end = Math.max(end, link.end);
    }
  }
  while (!isBalanced(raw.slice(start, end))) {
    if (end < raw.length && /[*`~_]/u.test(raw[end]!)) end++;
    else if (start > 0 && /[*`~_]/u.test(raw[start - 1]!)) start--;
    else break;
  }
  return { start, end };
}

function locateSpan(raw: string, citedText: string, near: number): Span | null {
  const exact = findNearest(identityProjection(raw), citedText, near);
  if (exact) return exact;
  const needle = citedText.replace(/\s+/gu, " ").trim();
  const spaced = findNearest(collapseWhitespace(identityProjection(raw)), needle, near);
  if (spaced) return spaced;
  const plain = findNearest(collapseWhitespace(stripMarkdown(raw)), needle, near);
  if (plain) return widenToMarkdown(raw, plain);
  // A quote read off the page can lose the break between two blocks ("in time.Next"); compared without
  // any whitespace it is still found.
  const bare = findNearest(withoutWhitespace(stripMarkdown(raw)), needle.replace(/\s+/gu, ""), near);
  return bare ? widenToMarkdown(raw, bare) : null;
}

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

function bestParagraph(raw: string, citedText: string): Span | null {
  const cited = new Set(words(citedText));
  let best: { span: Span; score: number } | null = null;
  for (const match of raw.matchAll(/(?:[^\n]*\S[^\n]*(?:\n|$))+/gu)) {
    const paragraph = words(match[0]);
    if (paragraph.length === 0) continue;
    const shared = new Set(paragraph.filter((word) => cited.has(word)));
    const score = Math.min(
      paragraph.filter((word) => cited.has(word)).length / paragraph.length,
      shared.size / cited.size,
    );
    const span = { start: match.index, end: match.index + match[0].trimEnd().length };
    if (score >= 0.6 && (!best || score > best.score)) best = { span, score };
  }
  return best?.span ?? null;
}

export const locateCitedSpan = (markdown: string, citedText: string, near: number) =>
  locateSpan(markdown, citedText, near) ?? bestParagraph(markdown, citedText);

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/u;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*$/u;
const LIST_ITEM = /^(?:[-*+]|\d+[.)])[ \t]/u;
const HEADING = /^ {0,3}(#{1,6})[ \t]+\S/u;

interface MarkdownLine {
  readonly start: number;
  readonly end: number;
  readonly text: string;
  readonly inFence: boolean;
}

function markdownLines(markdown: string): MarkdownLine[] {
  const lines: MarkdownLine[] = [];
  let fence: string | null = null;
  let offset = 0;
  for (const text of markdown.split("\n")) {
    const end = offset + text.length;
    if (fence) {
      lines.push({ start: offset, end, text, inFence: true });
      const close = FENCE_CLOSE.exec(text)?.[1];
      if (close && close[0] === fence[0] && close.length >= fence.length) fence = null;
    } else {
      fence = FENCE_OPEN.exec(text)?.[1] ?? null;
      lines.push({ start: offset, end, text, inFence: fence !== null });
    }
    offset = end + 1;
  }
  return lines;
}

export function markdownBlockEnds(markdown: string): number[] {
  const ends: number[] = [];
  let blockEnd = -1;
  for (const line of markdownLines(markdown)) {
    if (!line.inFence && !line.text.trim()) {
      if (blockEnd !== -1) ends.push(blockEnd);
      blockEnd = -1;
      continue;
    }
    if (!line.inFence && blockEnd !== -1 && LIST_ITEM.test(line.text)) ends.push(blockEnd);
    blockEnd = line.end;
  }
  if (blockEnd !== -1) ends.push(blockEnd);
  return ends;
}

const headingLevel = (line: MarkdownLine) =>
  line.inFence ? 0 : (HEADING.exec(line.text)?.[1]?.length ?? 0);

/** A line that opens with bold text: a list item's lead (`- **Caching**: …`) or a paragraph's (`**Caching.** …`). */
const BOLD_LEAD = /^([ \t]*)((?:[-*+]|\d+[.)])[ \t]+)?(\*\*|__)(?=\S)(.+?)\3/u;
/** What may follow a bold lead on its line for the bold to stand as a heading of its own. */
const LEAD_ALONE = /^[ \t]*[:.]?[ \t]*$/u;
const indentOf = (text: string) => /^[ \t]*/u.exec(text)![0].length;

function boldLead(line: MarkdownLine) {
  if (line.inFence) return null;
  const match = BOLD_LEAD.exec(line.text);
  if (!match) return null;
  const leadStart = line.start + match[1]!.length + (match[2]?.length ?? 0);
  return {
    indent: match[1]!.length,
    listItem: match[2] !== undefined,
    alone: LEAD_ALONE.test(line.text.slice(match[0].length)),
    start: leadStart,
    end: line.start + match[0].length,
  };
}

/** The last non-blank line from `from` up to (not including) `stop`. */
const lastFilled = (lines: ReadonlyArray<MarkdownLine>, from: number, stop: number) => {
  let last = from;
  for (let index = from + 1; index < stop; index++) if (lines[index]!.text.trim()) last = index;
  return last;
};

/**
 * The whole topic a selection names when it starts on a topic's title, or null when it does not:
 * a heading means its section (up to the next heading of its level or above); a list item's bold lead
 * means the item with its sub-items; a bold line standing alone (a heading written in bold) means it
 * and what follows up to the next heading or bold line like it; a paragraph's bold lead means the paragraph.
 */
export function topicSpan(markdown: string, span: Span): Span | null {
  const lines = markdownLines(markdown);
  const at = lines.findIndex((line) => line.start <= span.start && span.start <= line.end);
  const line = lines[at];
  if (!line) return null;
  if (headingLevel(line) > 0) return sectionSpan(markdown, span);
  const lead = boldLead(line);
  if (!lead || span.start < lead.start || span.start >= lead.end) return null;
  let stop = at + 1;
  if (lead.listItem) {
    // The item runs on while its lines are indented under it; blank lines between them belong to it.
    for (; stop < lines.length; stop++) {
      const next = lines[stop]!;
      if (next.text.trim() && !next.inFence && indentOf(next.text) <= lead.indent) break;
    }
  } else if (lead.alone) {
    for (; stop < lines.length; stop++) {
      const next = lines[stop]!;
      const nextLead = boldLead(next);
      if (headingLevel(next) > 0 || (nextLead?.alone && !nextLead.listItem && nextLead.indent <= lead.indent)) break;
    }
  } else {
    return blockSpan(markdown, span);
  }
  return { start: line.start, end: lines[lastFilled(lines, at, stop)]!.end };
}

export function sectionSpan(markdown: string, span: Span): Span | null {
  const lines = markdownLines(markdown);
  const at = lines.findIndex((line) => line.start <= span.start && span.start <= line.end);
  if (at === -1) return null;
  let headingIndex = -1;
  for (let index = at; index >= 0; index--) {
    if (headingLevel(lines[index]!) > 0) {
      headingIndex = index;
      break;
    }
  }
  if (headingIndex === -1) return null;
  const level = headingLevel(lines[headingIndex]!);
  let last = headingIndex;
  for (let index = headingIndex + 1; index < lines.length; index++) {
    const next = headingLevel(lines[index]!);
    if (next > 0 && next <= level) break;
    if (lines[index]!.text.trim()) last = index;
  }
  return { start: lines[headingIndex]!.start, end: lines[last]!.end };
}

export function blockSpan(markdown: string, span: Span): Span {
  const ends = markdownBlockEnds(markdown);
  const end = ends.find((candidate) => candidate >= span.end) ?? markdown.length;
  const previous = ends.findLast((candidate) => candidate < span.start);
  const start = previous === undefined ? 0 : markdown.slice(previous).search(/\S/u) + previous;
  return { start: Math.min(start, span.start), end };
}
