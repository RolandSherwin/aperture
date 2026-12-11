import {
  type ApertureHostAdapter,
  type ApertureProjectedEffect,
  type ApertureQueuedEdit,
  type ApertureQueuedEditInput,
  type ApertureSelection,
  type ApertureTurn,
  formatApertureBatchPrompt,
  projectApertureTurns,
  withApertureRevertNote,
} from "@aperture/core";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ApertureHostContextValue } from "./ApertureHost";
import { DEFAULT_APERTURE_COMPONENTS } from "./components";
import type { ApertureMermaidRenderer } from "./mermaidBlock";
import type { ApertureHostComponents, ApertureRingAdapter } from "./types";
import { apertureExcerpt } from "./ApertureMessageEffects";
import { createAperturePendingReverts, useApertureUndoneIds } from "./useApertureStorage";
import { useApertureQueue } from "./useApertureQueue";

export type ApertureDomAdapter<Selection extends ApertureSelection = ApertureSelection> =
  ApertureHostAdapter<Selection, HTMLElement>;

export interface UseApertureOptions {
  /** Scopes undo history and the edit queue to one conversation. */
  readonly threadKey?: string | undefined;
  readonly components?: Partial<ApertureHostComponents> | undefined;
  readonly renderMermaid?: ApertureMermaidRenderer | undefined;
  readonly predictRedirects?: ApertureRingAdapter["predictRedirects"];
}

const NO_TURNS: ReadonlyArray<ApertureTurn> = [];

/** The one controller behind every Aperture surface: turns in, projected edits and actions out. */
export function useAperture<Selection extends ApertureSelection>(
  adapter: ApertureDomAdapter<Selection>,
  options: UseApertureOptions = {},
) {
  const threadKey = options.threadKey ?? "default";
  const [turns, setTurns] = useState(NO_TURNS);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [diffingIds, setDiffingIds] = useState<ReadonlySet<string>>(new Set());
  const { undoneIds, undo: markUndone, restore: markRestored } = useApertureUndoneIds(threadKey, adapter.storage);
  const queue = useApertureQueue(threadKey);
  const pending = createAperturePendingReverts(adapter.storage, threadKey);

  useEffect(() => adapter.subscribeTurns(setTurns), [adapter]);
  useEffect(() => adapter.subscribeSelection(setSelection), [adapter]);

  const projection = useMemo(
    () => projectApertureTurns(turns, undoneIds, adapter.extractCitationText),
    [turns, undoneIds, adapter],
  );
  const effectsById = useMemo(
    () => new Map(projection.effects.map((effect) => [effect.id, effect])),
    [projection],
  );

  const latest = useRef({ pending, queue });
  latest.current = { pending, queue };

  const send = (prompt: string) =>
    adapter.send(withApertureRevertNote(prompt, pending.take()));

  const undo = (id: string) => {
    const effect = effectsById.get(id);
    markUndone(id);
    if (effect) {
      pending.record({ id, label: effect.label, excerpt: apertureExcerpt(effect.citedText) });
    }
  };
  const restore = (id: string) => {
    markRestored(id);
    pending.forget(id);
  };
  const sendQueued = () => {
    if (queue.edits.length === 0) return;
    send(formatApertureBatchPrompt(queue.edits));
    queue.clear();
  };
  const queuedByTarget = useMemo(() => {
    const counts = new Map<string, number>();
    for (const edit of queue.edits) counts.set(edit.targetId, (counts.get(edit.targetId) ?? 0) + 1);
    return counts;
  }, [queue.edits]);

  const ringAdapter: ApertureRingAdapter<Selection> = {
    send,
    formatCitation: adapter.formatCitation,
    subscribeKeys: (handler) => adapter.subscribeKeys(handler),
    storage: adapter.storage,
    queueEdit: (edit: ApertureQueuedEditInput) => queue.queue(edit),
    queuedCount: queue.edits.length,
    predictRedirects: options.predictRedirects,
  };
  const host: ApertureHostContextValue = {
    components: { ...DEFAULT_APERTURE_COMPONENTS, ...options.components },
    storage: adapter.storage,
  };

  return {
    host,
    threadKey,
    turns,
    selection,
    clearSelection: () => setSelection(null),
    /** Turns that remain visible: an Aperture request and its reply fold into the target turn. */
    visibleTurns: turns.filter((turn) => !projection.hiddenTurnIds.has(turn.id)),
    effects: projection.effects as ReadonlyArray<ApertureProjectedEffect>,
    effectsByTarget: projection.effectsByMessageId,
    queuedEdits: queue.edits as ReadonlyArray<ApertureQueuedEdit>,
    queuedByTarget,
    removeQueued: queue.remove,
    clearQueued: queue.clear,
    sendQueued,
    diffingIds,
    toggleDiff: (targetId: string) =>
      setDiffingIds((current) => {
        const next = new Set(current);
        if (!next.delete(targetId)) next.add(targetId);
        return next;
      }),
    undo,
    restore,
    undoLatest: () => {
      const last = projection.effects.findLast((effect) => effect.mode === "replace" && !effect.undone && !effect.streaming);
      if (last) undo(last.id);
    },
    ringAdapter,
    renderMermaid: options.renderMermaid,
  };
}

export type ApertureController = ReturnType<typeof useAperture>;
