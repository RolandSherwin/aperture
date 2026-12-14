import { useRef, useState } from "react";

import { type ApertureQueueAction, apertureQueueReducer } from "@aperture/core";
import type { ApertureQueuedEdit, ApertureQueuedEditInput } from "@aperture/core";

const EMPTY: ReadonlyArray<ApertureQueuedEdit> = [];

interface QueueState {
  readonly scopeKey: string | null;
  readonly edits: ReadonlyArray<ApertureQueuedEdit>;
  /** Queue mode turned on by hand: every edit queues until the queue is sent or cleared. */
  readonly modeOn: boolean;
}

/**
 * Queued edits and Queue mode belong to one conversation; switching `scopeKey` starts an empty queue
 * with the mode off. The mode outlives the Ring that toggled it, so it holds across Ring closes, new
 * selections and turns, and goes off when the queue is sent or cleared.
 */
export function useApertureQueue(scopeKey: string | null) {
  const [state, setState] = useState<QueueState>({ scopeKey, edits: EMPTY, modeOn: false });
  const nextId = useRef(0);
  const fresh: QueueState = { scopeKey, edits: EMPTY, modeOn: false };
  const current = state.scopeKey === scopeKey ? state : fresh;
  const update = (next: (current: QueueState) => QueueState) =>
    setState((was) => next(was.scopeKey === scopeKey ? was : fresh));
  const apply = (action: ApertureQueueAction) =>
    update((was) => ({
      scopeKey,
      edits: apertureQueueReducer(was.edits, action),
      modeOn: action.kind === "clear" ? false : was.modeOn,
    }));
  return {
    edits: current.edits,
    /** True while edits queue instead of sending: the mode is on, or edits already wait to be sent. */
    queueing: current.modeOn || current.edits.length > 0,
    /** Flips Queue mode; with edits already waiting it stays on until they are sent or cleared. */
    toggleQueueing: () => update((was) => (was.edits.length > 0 ? was : { ...was, modeOn: !was.modeOn })),
    queue: (edit: ApertureQueuedEditInput) => {
      nextId.current += 1;
      apply({ kind: "add", edit: { ...edit, id: `queued-${nextId.current}` } });
    },
    remove: (id: string) => apply({ kind: "remove", id }),
    clear: () => apply({ kind: "clear" }),
  };
}
