import { useGT } from "./i18n";
import { useEffect, useRef, useState } from "react";

import { renderAperturePrompt } from "@aperture/core";
import { dispatchApertureRun, negotiateApertureCapabilities } from "@aperture/core";
import { mergeRedirectSuggestions, predictRedirectSuggestions } from "@aperture/core";
import { RING_MAX_PETALS } from "@aperture/core";
import { matchesShortcut } from "@aperture/core";
import { type ApertureSkinId, toApertureSkinId } from "@aperture/core";
import type {
  ApertureKeyEvent,
  AperturePetal,
  AperturePetalText,
  ApertureSelection,
  RedirectSuggestion,
} from "@aperture/core";
import type { ApertureRingAdapter } from "./types";
import { useApertureRingConfig } from "./useApertureStorage";

const FAN_GRACE_MS = 180;
const REDIRECT_ID = "redirect";

export type ApertureRingPanel =
  | { readonly kind: "closed" }
  | { readonly kind: "editor"; readonly id: string }
  | { readonly kind: "ask"; readonly mode: "custom" | "redirect" }
  | { readonly kind: "manager" }
  | { readonly kind: "more" };

const CLOSED: ApertureRingPanel = { kind: "closed" };

export const isApertureTextField = (target: unknown) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || target.closest("input, textarea, select") !== null);

export function useApertureRingController<Selection extends ApertureSelection>({
  adapter,
  selection,
  disabled = false,
  showActions = true,
  onDismiss,
}: {
  adapter: ApertureRingAdapter<Selection>;
  selection: Selection;
  disabled?: boolean | undefined;
  showActions?: boolean | undefined;
  onDismiss: () => void;
}) {
  const gt = useGT();
  const ring = useApertureRingConfig();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [fanId, setFanId] = useState<string | null>(null);
  const [panel, setPanel] = useState<ApertureRingPanel>(CLOSED);
  const shiftClick = useRef(false);
  const [predicted, setPredicted] = useState<ReadonlyArray<RedirectSuggestion> | null>(null);
  const fanTimer = useRef<number | undefined>(undefined);
  const predictor = adapter.predictRedirects;
  const queuedCount = adapter.queuedCount ?? 0;
  const queueing = adapter.queueing ?? false;
  // Shift is read from the click that starts a run, then spent so the next run sends normally.
  const takeStaged = () => {
    const staged = queueing || shiftClick.current;
    shiftClick.current = false;
    return staged;
  };
  const span = { selection: selection.text, context: selection.context };

  const baseline = predictRedirectSuggestions(span);
  const chips = predicted ? mergeRedirectSuggestions(predicted, baseline) : baseline;
  const primaryPetals = ring.petals.slice(0, RING_MAX_PETALS);
  const overflowPetals = ring.petals.slice(RING_MAX_PETALS);

  useEffect(() => {
    if (!predictor) return;
    let current = true;
    predictor.predict({ selection: selection.text, context: selection.context }).then(
      (suggestions) => {
        if (current) setPredicted(suggestions);
      },
      (error: unknown) => console.warn("[aperture] Redirect predictor failed.", error),
    );
    return () => {
      current = false;
    };
  }, [predictor, selection.text, selection.context]);

  useEffect(() => () => window.clearTimeout(fanTimer.current), []);

  const fanFor = (petal: AperturePetal) =>
    petal.id === REDIRECT_ID
      ? chips.map((chip) => chip.label)
      : (petal.presets ?? []).map((preset) => preset.label);
  const hasFan = (petal: AperturePetal) => fanFor(petal).length > 0;

  const holdFanOf = (id: string) => {
    window.clearTimeout(fanTimer.current);
    setFanId(id);
  };
  const releaseFanSoon = () => {
    window.clearTimeout(fanTimer.current);
    fanTimer.current = window.setTimeout(() => setFanId(null), FAN_GRACE_MS);
  };
  const enterPetal = (petal: AperturePetal) => {
    setActiveId(petal.id);
    if (panel.kind !== "closed") return;
    if (hasFan(petal)) holdFanOf(petal.id);
    else {
      // A key with no options closes the last key's fan at once, so the arc names only this one.
      window.clearTimeout(fanTimer.current);
      setFanId(null);
    }
  };
  const leavePetal = (petal: AperturePetal) => {
    if (hasFan(petal)) releaseFanSoon();
  };
  const run = (
    petal: Pick<AperturePetal, "id" | "label" | "runner" | "output" | "scope" | "prompt">,
    direction?: string,
  ) =>
    dispatchApertureRun(
      adapter,
      selection,
      {
        op: petal.id,
        label: petal.label,
        runner: petal.runner,
        output: petal.output,
        scope: petal.scope,
        direction,
        instruction: renderAperturePrompt(petal.prompt, {
          selection: selection.text,
          ...(direction === undefined ? {} : { direction }),
        }),
      },
      takeStaged(),
    );
  const pressPetal = (petal: AperturePetal) => {
    setFanId(null);
    if (petal.id === REDIRECT_ID) setPanel({ kind: "ask", mode: "redirect" });
    else run(petal);
  };
  const openPanel = (next: ApertureRingPanel) => {
    setFanId(null);
    setPanel(next);
  };

  useEffect(() => {
    const onKeyDown = (event: ApertureKeyEvent): boolean => {
      if (
        disabled ||
        !showActions ||
        event.isComposing ||
        event.repeat ||
        panel.kind !== "closed" ||
        isApertureTextField(event.target)
      ) {
        return false;
      }
      const slot = /^Digit([1-8])$/u.exec(event.code)?.[1];
      const bySlot =
        slot && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
          ? primaryPetals[Number(slot) - 1]
          : undefined;
      const byKey = ring.petals.find((petal) => matchesShortcut(event, petal.shortcut));
      const editing =
        activeId !== null && matchesShortcut(event, ring.config.shortcuts.editActivePetal);
      if (!bySlot && !byKey && !editing) return false;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (editing) {
        openPanel({ kind: "editor", id: activeId });
        return true;
      }
      pressPetal((bySlot ?? byKey)!);
      return true;
    };
    return adapter.subscribeKeys(onKeyDown);
  });

  const activePetal = disabled ? undefined : primaryPetals.find((petal) => petal.id === activeId);
  const fanPetal = disabled ? undefined : primaryPetals.find((petal) => petal.id === fanId);
  const redirectPetal = ring.petals.find((petal) => petal.id === REDIRECT_ID);
  const editedPetal =
    panel.kind === "editor" ? ring.petals.find((petal) => petal.id === panel.id) : undefined;

  return {
    primaryPetals,
    overflowPetals,
    activeId,
    activePetal,
    fanPetal,
    fanItems: fanPetal ? fanFor(fanPetal) : [],
    activeFanItems: activePetal ? fanFor(activePetal) : [],
    editedPetal,
    panel,
    disabled,
    showActions,
    selectedSkinId: toApertureSkinId(ring.config.skin),
    storage: ring,
    enterPetal,
    leavePetal,
    pressPetal,
    pickFan: (index: number) => {
      if (!fanPetal) return;
      if (fanPetal.id === REDIRECT_ID) {
        const chip = chips[index];
        if (chip) run(fanPetal, chip.direction);
        return;
      }
      const preset = fanPetal.presets?.[index];
      if (preset) run({ ...fanPetal, prompt: preset.prompt });
    },
    holdFan: () => {
      if (fanPetal) holdFanOf(fanPetal.id);
    },
    releaseFanSoon,
    openEditor: (petal: AperturePetal) => openPanel({ kind: "editor", id: petal.id }),
    openAsk: () => openPanel({ kind: "ask", mode: "custom" }),
    openManager: () => openPanel({ kind: "manager" }),
    openMore: () => openPanel({ kind: "more" }),
    closePanel: () => setPanel(CLOSED),
    runOnce: (petal: AperturePetal, text: AperturePetalText) => run({ ...petal, ...text }),
    saveDefault: (petal: AperturePetal, text: AperturePetalText) => ring.save(petal.id, text),
    resetPetal: (petal: AperturePetal) => ring.reset(petal.id),
    submitAsk: (mode: "custom" | "redirect", text: string) => {
      if (mode === "redirect" && redirectPetal) run(redirectPetal, text);
      else
        dispatchApertureRun(
          adapter,
          selection,
          { op: "custom", label: gt`Ask`, scope: "selection", instruction: text },
          takeStaged(),
        );
    },
    queueing,
    queuedCount,
    toggleQueue: adapter.queueEdit ? adapter.toggleQueueing : undefined,
    noteClick: (shiftKey: boolean) => {
      shiftClick.current = shiftKey;
    },
    setSkinId: (skin: ApertureSkinId) => ring.update((current) => ({ ...current, skin })),
    cite: adapter.citeSelection ? () => adapter.citeSelection?.(selection) : undefined,
    askInSideChat: negotiateApertureCapabilities(adapter).sideChat
      ? () => adapter.openSideChat?.(adapter.formatCitation(selection))
      : undefined,
    readFromHere: adapter.readAloud ? () => adapter.readAloud?.(selection) : undefined,
    // Escape closes the open panel first, then the ring.
    dismiss: () => {
      if (panel.kind === "closed") onDismiss();
      else setPanel(CLOSED);
    },
  };
}

export type ApertureRingController = ReturnType<typeof useApertureRingController>;
