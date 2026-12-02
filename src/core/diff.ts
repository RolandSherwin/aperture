import type { DiffToken } from './types.ts';

export type WordEdit =
  | { kind: 'same'; from: number; to: number }
  | { kind: 'removed'; from: number }
  | { kind: 'added'; to: number };

export function editScript(a: readonly string[], b: readonly string[]): WordEdit[] {
  const m = a.length;
  const n = b.length;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }

  const edits: WordEdit[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      edits.push({ kind: 'same', from: i++, to: j++ });
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      edits.push({ kind: 'removed', from: i++ });
    } else {
      edits.push({ kind: 'added', to: j++ });
    }
  }
  while (i < m) edits.push({ kind: 'removed', from: i++ });
  while (j < n) edits.push({ kind: 'added', to: j++ });
  return edits;
}

export function diffWords(before: string, after: string): DiffToken[] {
  const a = before.split(/(\s+)/).filter((t) => t.length > 0);
  const b = after.split(/(\s+)/).filter((t) => t.length > 0);
  const raw: DiffToken[] = editScript(a, b).map((edit) =>
    edit.kind === 'added' ? { kind: 'added', text: b[edit.to] } : { kind: edit.kind, text: a[edit.from] },
  );

  const merged: DiffToken[] = [];
  for (const token of raw) {
    const prev = merged[merged.length - 1];
    if (prev && prev.kind === token.kind) {
      prev.text += token.text;
    } else {
      merged.push({ ...token });
    }
  }
  return merged;
}
