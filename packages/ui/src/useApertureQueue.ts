import { useRef, useState } from "react";

import { type ApertureQueueAction, apertureQueueReducer } from "@aperture/core";
import type { ApertureQueuedEdit, ApertureQueuedEditInput } from "@aperture/core";

const EMPTY: ReadonlyArray<ApertureQueuedEdit> = [];

/** Queued edits belong to one conversation; switching `scopeKey` starts an empty queue. */
export function useApertureQueue(scopeKey: string | null) {
  const [state, setState] = useState({ scopeKey, edits: EMPTY });
  const nextId = useRef(0);
  const edits = state.scopeKey === scopeKey ? state.edits : EMPTY;
  const apply = (action: ApertureQueueAction) =>
    setState((current) => ({
      scopeKey,
      edits: apertureQueueReducer(current.scopeKey === scopeKey ? current.edits : EMPTY, action),
    }));
  return {
    edits,
    queue: (edit: ApertureQueuedEditInput) => {
      nextId.current += 1;
      apply({ kind: "add", edit: { ...edit, id: `queued-${nextId.current}` } });
    },
    remove: (id: string) => apply({ kind: "remove", id }),
    clear: () => apply({ kind: "clear" }),
  };
}
