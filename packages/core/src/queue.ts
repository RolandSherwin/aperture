import {
  type ApertureInPlaceRequest,
  encodeApertureBatchPrompt,
  encodeApertureInPlacePrompt,
} from "./codec.ts";
import type { ApertureQueuedEdit, ApertureQueuedEditInput } from "./types.ts";

export type ApertureQueueAction =
  | { readonly kind: "add"; readonly edit: ApertureQueuedEdit }
  | { readonly kind: "remove"; readonly id: string }
  | { readonly kind: "clear" };

export function apertureQueueReducer(
  queue: ReadonlyArray<ApertureQueuedEdit>,
  action: ApertureQueueAction,
): ReadonlyArray<ApertureQueuedEdit> {
  switch (action.kind) {
    case "add":
      return [...queue, action.edit];
    case "remove":
      return queue.filter((edit) => edit.id !== action.id);
    case "clear":
      return [];
  }
}

export function countApertureQueuedByTarget(
  queue: ReadonlyArray<ApertureQueuedEdit>,
): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const edit of queue) counts.set(edit.targetId, (counts.get(edit.targetId) ?? 0) + 1);
  return counts;
}

const inPlaceRequest = (edit: ApertureQueuedEditInput): ApertureInPlaceRequest => ({
  marker: {
    mode: edit.mode,
    op: edit.op,
    scope: edit.scope,
    target: edit.targetId,
    start: edit.start,
    end: edit.end,
    label: edit.label,
  },
  citation: edit.formattedCitation,
  citedText: edit.citedText,
  instruction: edit.instruction,
});

/** One queued edit with no note keeps the single in-place prompt; anything more is one batch turn. */
export function formatApertureBatchPrompt(
  edits: ReadonlyArray<ApertureQueuedEditInput>,
  extraNote = "",
): string {
  const note = extraNote.trim();
  const [only] = edits;
  if (edits.length === 1 && only && !note) return encodeApertureInPlacePrompt(inPlaceRequest(only));
  return encodeApertureBatchPrompt(edits.map(inPlaceRequest), note);
}
