import {
  type ApertureHostAdapter,
  type ApertureProjectedEffect,
  type ApertureQueuedEdit,
  type ApertureQueuedEditInput,
  type ApertureSelection,
  type ApertureTurn,
  type ApertureEditRequest,
  currentApertureVersion,
  recitedEdit,
  formatApertureBatchPrompt,
  splitAperturePrompt,
  workingEditOn,
  selectionInVersion,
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
/** An edit held back because another edit on the same passage is still working. */
export interface ApertureHeldEdit {
  readonly id: string;
  readonly prompt: string;
  readonly targetId: string;
  readonly citedText: string;
  readonly label: string;
  /** The label of the edit it waits for. */
  readonly waitingOn: string;
  readonly waitingOnId: string;
  readonly request: ApertureEditRequest;
  /** Set when the passage changed under it so that it cannot follow; it then waits for Cancel. */
  readonly stuck?: boolean;
}

export function useAperture<Selection extends ApertureSelection>(
  adapter: ApertureDomAdapter<Selection>,
  options: UseApertureOptions = {},
) {
  const threadKey = options.threadKey ?? "default";
  const [turns, setTurns] = useState(NO_TURNS);
  // The selection as the page reports it, placed below in the passage's current version.
  const [pageSelection, setSelection] = useState<Selection | null>(null);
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
  // A passage stays editable however many edits it has had: the selection is placed in what the reader
  // sees now, the original with every applied edit spliced in, and the next edit cites that.
  const selection = useMemo(() => {
    if (!pageSelection || pageSelection.outside) return pageSelection;
    const effects = projection.effectsByMessageId.get(pageSelection.targetId) ?? [];
    if (effects.length === 0) return pageSelection;
    const original = turns.find((turn) => (turn.meta?.messageId ?? turn.id) === pageSelection.targetId)?.text ?? pageSelection.markdown ?? "";
    return selectionInVersion(pageSelection, currentApertureVersion(original, effects)) ?? { ...pageSelection, outside: true };
  }, [pageSelection, projection, turns]);
  const effectsById = useMemo(
    () => new Map(projection.effects.map((effect) => [effect.id, effect])),
    [projection],
  );

  const latest = useRef({ pending, queue });
  latest.current = { pending, queue };

  const sendNow = (prompt: string) => adapter.send(withApertureRevertNote(prompt, pending.take()));
  // A second edit on a passage that is still working waits behind it, shown on the passage with
  // Send now and Cancel, and goes by itself once the passage is free.
  const [held, setHeld] = useState<ReadonlyArray<ApertureHeldEdit>>([]);
  const send = (prompt: string) => {
    const edits = splitAperturePrompt(prompt);
    const only = edits?.length === 1 ? edits[0]! : null;
    const busy = only ? workingEditOn(projection.effects, { targetId: only.marker.target, citedText: only.citedText }) : null;
    if (!only || !busy) return sendNow(prompt);
    setHeld((current) => [
      ...current,
      {
        id: `held:${Date.now()}:${current.length}`,
        prompt,
        targetId: only.marker.target,
        citedText: only.citedText,
        label: only.marker.label,
        waitingOn: busy.label,
        waitingOnId: busy.id,
        request: only,
      },
    ]);
  };
  // What a held edit sends once it goes: its own quote if the passage still has it, else what the
  // edit it waited for wrote in its place; null when it can follow neither.
  const promptFor = (edit: ApertureHeldEdit) => {
    const effects = projection.effectsByMessageId.get(edit.targetId) ?? [];
    const original = turns.find((turn) => (turn.meta?.messageId ?? turn.id) === edit.targetId)?.text ?? "";
    const written = effects.find((effect) => effect.id === edit.waitingOnId)?.replyText ?? "";
    return recitedEdit(edit.request, currentApertureVersion(original, effects), written)?.prompt ?? null;
  };
  const latestSend = useRef({ sendNow, promptFor });
  latestSend.current = { sendNow, promptFor };
  useEffect(() => {
    const free = held.filter((edit) => !edit.stuck && !workingEditOn(projection.effects, edit));
    if (free.length === 0) return;
    const prompts = new Map(free.map((edit) => [edit.id, latestSend.current.promptFor(edit)]));
    setHeld((current) =>
      current.flatMap((edit) => (!prompts.has(edit.id) ? [edit] : prompts.get(edit.id) === null ? [{ ...edit, stuck: true }] : [])),
    );
    for (const prompt of prompts.values()) if (prompt) latestSend.current.sendNow(prompt);
  }, [held, projection]);
  const releaseHeld = (id: string) => {
    const edit = held.find((entry) => entry.id === id);
    setHeld((current) => current.filter((entry) => entry.id !== id));
    if (edit) sendNow(edit.prompt);
  };
  const cancelHeld = (id: string) => setHeld((current) => current.filter((entry) => entry.id !== id));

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
    // The host's optional routes, called on the host so a class-based adapter keeps its `this`.
    capabilities: adapter.capabilities && (() => adapter.capabilities?.() ?? {}),
    runBlind: adapter.runBlind && ((prompt) => adapter.runBlind?.(prompt)),
    openSideChat: adapter.openSideChat && ((prompt) => adapter.openSideChat?.(prompt)),
    openDrawer: adapter.openDrawer && ((prompt) => adapter.openDrawer?.(prompt)),
    queueEdit: (edit: ApertureQueuedEditInput) => queue.queue(edit),
    queuedCount: queue.edits.length,
    queueing: queue.queueing,
    toggleQueueing: queue.toggleQueueing,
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
    held,
    releaseHeld,
    cancelHeld,
    undoLatest: () => {
      const last = projection.effects.findLast((effect) => effect.mode === "replace" && !effect.undone && !effect.streaming);
      if (last) undo(last.id);
    },
    ringAdapter,
    renderMermaid: options.renderMermaid,
  };
}

export type ApertureController = ReturnType<typeof useAperture>;
