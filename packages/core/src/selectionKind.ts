/**
 * What a Selection is, so the Ring can offer the Petals that fit it: source `code`, a checkable
 * `claim`, a non-text `element` (an image, a chart, a control), or plain `prose`. Deterministic and
 * pure; it reads at most {@link APERTURE_CLASSIFY_SCAN_LIMIT} characters, so it stays well under 2 ms
 * however long the selection is.
 */
export const APERTURE_SELECTION_KINDS = ["code", "claim", "element", "prose"] as const;
export type ApertureSelectionKind = (typeof APERTURE_SELECTION_KINDS)[number];

export const APERTURE_CLASSIFY_SCAN_LIMIT = 2000;

export interface ApertureSelectionSample {
  readonly text: string;
  /** What the host found the selection inside: a code block, a non-text element, or running text. */
  readonly within?: "code" | "element" | "text" | undefined;
}

/** A line that holds one of these is code on its own. */
const STRONG_CODE = [/[;{]\s*$/u, /^\s*[})\]];?\s*$/u, /=>|::|<\/[a-z][\w-]*>|^\s*(#include|#!|\/\/|\/\*)/u];
/** A line needs two of these to read as code. */
const WEAK_CODE = [
  /^\s*(const|let|var|function|def|class|import|export|return|fn|pub|use|package|struct|enum|interface|type|async|await|elif|lambda)\b/u,
  /\b[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*\([^()]*\)/u,
  /^\s*[\w.$[\]]+\s*(=|\+=|-=|:=)\s*\S/u,
  /==|!=|&&|\|\||->|\+\+|--\s*$/u,
  /\b[a-z]+_[a-z_]+\b|\b[a-z]+[A-Z][a-zA-Z]*\b/u,
  /^ {2,}|^\t/u,
];

/** Numbers, absolutes, comparisons and attributions: what makes a sentence checkable. */
const CLAIM_MARKERS = [
  /\d/u,
  /\b(always|never|all|none|every|only|first|last|most|least|best|worst|largest|smallest|fastest|slowest|guarantees?|proves?|proven|causes?|prevents?|invented|founded|discovered)\b/iu,
  /\b(more|less|fewer|faster|slower|better|worse|bigger|smaller|higher|lower)\b[^.]*\bthan\b/iu,
  /\b(according to|studies show|research shows|it is known|in fact)\b/iu,
];
const CLAIM_MAX_LENGTH = 400;
const CLAIM_MAX_SENTENCES = 3;

const isCodeLine = (line: string) =>
  STRONG_CODE.some((pattern) => pattern.test(line)) ||
  WEAK_CODE.filter((pattern) => pattern.test(line)).length >= 2;

function looksLikeCode(text: string): boolean {
  if (/^```|^`[^`\n]+`$/u.test(text)) return true;
  const lines = text.split("\n").filter((line) => line.trim());
  const codeLines = lines.filter(isCodeLine).length;
  return codeLines > 0 && codeLines * 2 >= lines.length;
}

function looksLikeClaim(text: string): boolean {
  if (text.length > CLAIM_MAX_LENGTH || text.endsWith("?")) return false;
  if (text.split(/\s+/u).length < 3) return false;
  const sentences = text.split(/[.!?](?:\s|$)/u).filter((sentence) => sentence.trim()).length;
  return sentences <= CLAIM_MAX_SENTENCES && CLAIM_MARKERS.some((pattern) => pattern.test(text));
}

export function classifyApertureSelection(sample: ApertureSelectionSample): ApertureSelectionKind {
  if (sample.within === "code") return "code";
  if (sample.within === "element") return "element";
  const text = sample.text.slice(0, APERTURE_CLASSIFY_SCAN_LIMIT).trim();
  if (looksLikeCode(text)) return "code";
  if (looksLikeClaim(text)) return "claim";
  return "prose";
}
