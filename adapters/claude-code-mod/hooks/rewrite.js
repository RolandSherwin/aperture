export const ACTIONS = [
  { id: 'tighten', label: 'Tighten', instruction: 'Make it shorter without losing a claim.' },
  { id: 'plainer', label: 'Plainer', instruction: 'Use plainer words a newcomer can follow.' },
  { id: 'expand', label: 'Expand', instruction: 'Add one concrete example.' },
]

const DIFF_CELL_LIMIT = 4_000_000

export function buildRewritePrompt(instruction, passage) {
  return [
    'Rewrite the passage below. ' + instruction,
    'Keep every claim and number. Reply with the rewritten passage only: no preface, no quotes.',
    '',
    'Passage:',
    passage,
  ].join('\n')
}

export function wordDiff(before, after) {
  const a = before.split(/\s+/).filter(Boolean)
  const b = after.split(/\s+/).filter(Boolean)
  if (a.length * b.length > DIFF_CELL_LIMIT) {
    const segments = [
      ...a.map((text) => ({ op: 'del', text })),
      ...b.map((text) => ({ op: 'add', text })),
    ]
    return { tooLong: true, segments }
  }
  const width = b.length + 1
  const lcs = new Uint32Array((a.length + 1) * width)
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i * width + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * width + j + 1] + 1
          : Math.max(lcs[(i + 1) * width + j], lcs[i * width + j + 1])
    }
  }
  const segments = []
  let i = 0
  let j = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      segments.push({ op: 'same', text: a[i++] })
      j++
    } else if (lcs[(i + 1) * width + j] >= lcs[i * width + j + 1]) {
      segments.push({ op: 'del', text: a[i++] })
    } else {
      segments.push({ op: 'add', text: b[j++] })
    }
  }
  while (i < a.length) segments.push({ op: 'del', text: a[i++] })
  while (j < b.length) segments.push({ op: 'add', text: b[j++] })
  return { tooLong: false, segments }
}
