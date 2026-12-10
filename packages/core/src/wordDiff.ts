export type WordDiffKind = "same" | "add" | "del";

export interface WordDiffPart {
  readonly kind: WordDiffKind;
  readonly text: string;
}

const MAX_DIFF_CELLS = 200_000;

const tokenize = (text: string) => text.match(/\s+|[^\s]+/gu) ?? [];

function pushPart(parts: WordDiffPart[], kind: WordDiffKind, text: string) {
  if (!text) return;
  const last = parts.at(-1);
  if (last?.kind === kind) parts[parts.length - 1] = { kind, text: last.text + text };
  else parts.push({ kind, text });
}

function diffMiddle(before: string[], after: string[], parts: WordDiffPart[]) {
  const rows = before.length;
  const cols = after.length;
  if (rows * cols > MAX_DIFF_CELLS) {
    pushPart(parts, "del", before.join(""));
    pushPart(parts, "add", after.join(""));
    return;
  }
  const width = cols + 1;
  const lengths = new Uint32Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row--) {
    for (let col = cols - 1; col >= 0; col--) {
      lengths[row * width + col] =
        before[row] === after[col]
          ? lengths[(row + 1) * width + col + 1]! + 1
          : Math.max(lengths[(row + 1) * width + col]!, lengths[row * width + col + 1]!);
    }
  }
  let row = 0;
  let col = 0;
  while (row < rows && col < cols) {
    if (before[row] === after[col]) {
      pushPart(parts, "same", before[row++]!);
      col++;
    } else if (lengths[(row + 1) * width + col]! >= lengths[row * width + col + 1]!) {
      pushPart(parts, "del", before[row++]!);
    } else {
      pushPart(parts, "add", after[col++]!);
    }
  }
  pushPart(parts, "del", before.slice(row).join(""));
  pushPart(parts, "add", after.slice(col).join(""));
}

export function diffWords(beforeText: string, afterText: string): WordDiffPart[] {
  const before = tokenize(beforeText);
  const after = tokenize(afterText);
  let prefix = 0;
  while (prefix < before.length && prefix < after.length && before[prefix] === after[prefix])
    prefix++;
  let suffix = 0;
  while (
    suffix < before.length - prefix &&
    suffix < after.length - prefix &&
    before[before.length - 1 - suffix] === after[after.length - 1 - suffix]
  )
    suffix++;
  const parts: WordDiffPart[] = [];
  pushPart(parts, "same", before.slice(0, prefix).join(""));
  diffMiddle(
    before.slice(prefix, before.length - suffix),
    after.slice(prefix, after.length - suffix),
    parts,
  );
  pushPart(parts, "same", before.slice(before.length - suffix).join(""));
  return parts;
}
