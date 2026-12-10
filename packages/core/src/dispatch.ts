import { formatApertureBatchPrompt } from "./queue.ts";
import { expandSelectionScope } from "./projection.ts";
import type {
  ApertureQueuedEditInput,
  ApertureRun,
  ApertureSelection,
} from "./types.ts";

/** What a run needs from its host: the send path plus the optional queue and side-chat routes. */
export interface ApertureDispatchTarget<Selection extends ApertureSelection> {
  readonly send: (prompt: string) => void;
  readonly formatCitation: (selection: Selection) => string;
  readonly queueEdit?: ((edit: ApertureQueuedEditInput) => void) | undefined;
  readonly openSideChat?: ((prompt: string) => void) | undefined;
}

export function dispatchApertureRun<Selection extends ApertureSelection>(
  adapter: ApertureDispatchTarget<Selection>,
  selection: Selection,
  run: ApertureRun,
  staged: boolean,
): void {
  const citation = adapter.formatCitation(selection);
  if (run.mode === "sideChat") {
    (adapter.openSideChat ?? adapter.send)(`${citation}${run.instruction}`);
    return;
  }
  const scoped = expandSelectionScope(selection.markdown, selection, run.scope);
  const edit = {
    targetId: selection.targetId,
    op: run.op,
    label: run.label,
    mode: run.mode,
    scope: scoped.scope,
    citedText: scoped.text,
    start: scoped.start,
    end: scoped.end,
    direction: run.direction,
    instruction: run.instruction,
    formattedCitation: citation,
  };
  if (staged && adapter.queueEdit) adapter.queueEdit(edit);
  else adapter.send(formatApertureBatchPrompt([edit]));
}
