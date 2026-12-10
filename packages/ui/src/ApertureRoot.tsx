import { createPortal } from "react-dom";
import { useEffect, useState } from "react";
import { APERTURE_PROMPT_MAX_LENGTH, type ApertureSelection, type ApertureTurnOverlay } from "@aperture/core";

import { ApertureActionRing } from "./ApertureActionRing";
import { ApertureHostProvider } from "./ApertureHost";
import { ApertureQueueTray } from "./ApertureQueueTray";
import { shadowMountPoint } from "./shadow";
import { MermaidContext } from "./markdown";
import { TurnEffects } from "./TurnEffects";
import { type ApertureDomAdapter, type UseApertureOptions, useAperture } from "./useAperture";
import { useApertureShortcuts } from "./useApertureStorage";
import { useApertureTimelineShortcuts } from "./useApertureTimelineShortcuts";

const RING_MARGIN = 12;

/** Mounts one overlay slot per edited turn and hides the host's own rendering of it. */
function useTurnOverlays(adapter: ApertureDomAdapter, turnIds: ReadonlyArray<string>) {
  const [overlays, setOverlays] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
  const key = turnIds.join("\u0000");
  useEffect(() => {
    const mounted: ApertureTurnOverlay<HTMLElement>[] = [];
    const next = new Map<string, HTMLElement>();
    for (const id of key ? key.split("\u0000") : []) {
      const overlay = adapter.mountTurnOverlay(id);
      if (!overlay) continue;
      overlay.setOriginalHidden(true);
      mounted.push(overlay);
      next.set(id, overlay.container);
    }
    setOverlays(next);
    return () => {
      for (const overlay of mounted) {
        overlay.setOriginalHidden(false);
        overlay.dispose();
      }
    };
  }, [adapter, key]);
  return overlays;
}

function RingAtSelection({
  selection,
  controller,
}: {
  selection: ApertureSelection;
  controller: ReturnType<typeof useAperture>;
}) {
  const anchor = selection.anchor;
  const left = Math.max(RING_MARGIN, (anchor?.left ?? RING_MARGIN) + (anchor?.width ?? 0) / 2);
  const top = (anchor?.top ?? RING_MARGIN) + (anchor?.height ?? 0);
  return (
    <div className="pointer-events-auto fixed z-50" style={{ left, top: top + RING_MARGIN }} data-aperture-ring-anchor="">
      <ApertureActionRing
        adapter={controller.ringAdapter}
        selection={selection}
        disabled={selection.text.length > APERTURE_PROMPT_MAX_LENGTH}
        onDismiss={controller.clearSelection}
      />
    </div>
  );
}

function ApertureSurface({ controller, adapter }: { controller: ReturnType<typeof useAperture>; adapter: ApertureDomAdapter }) {
  const shortcuts = useApertureShortcuts();
  const targets = [...controller.effectsByTarget.keys()];
  const overlays = useTurnOverlays(adapter, targets);
  useApertureTimelineShortcuts({
    enabled: controller.effects.length > 0,
    shortcuts,
    subscribeKeys: (handler) => adapter.subscribeKeys(handler),
    onToggleDiff: () => {
      const target = controller.effects.findLast((effect) => !effect.undone)?.target;
      if (target) controller.toggleDiff(target);
    },
    onUndo: controller.undoLatest,
  });
  return (
    <MermaidContext value={controller.renderMermaid ?? null}>
      {targets.flatMap((targetId) => {
        const container = overlays.get(targetId);
        const turn = controller.turns.find((entry) => (entry.meta?.messageId ?? entry.id) === targetId);
        if (!container || !turn) return [];
        return [
          createPortal(
            <div className="aperture-root">
              <TurnEffects
                turnId={targetId}
                originalText={turn.text}
                streaming={turn.streaming === true}
                effects={controller.effectsByTarget.get(targetId) ?? []}
                diffing={controller.diffingIds.has(targetId)}
                queuedCount={controller.queuedByTarget.get(targetId) ?? 0}
                onToggleDiff={() => controller.toggleDiff(targetId)}
                onUndo={controller.undo}
                onRestore={controller.restore}
              />
            </div>,
            shadowMountPoint(container),
            targetId,
          ),
        ];
      })}
      {controller.selection ? (
        <RingAtSelection key={controller.selection.targetId} selection={controller.selection} controller={controller} />
      ) : null}
      {controller.queuedEdits.length > 0 ? (
        <div className="pointer-events-auto fixed inset-x-4 bottom-4 z-50 mx-auto max-w-2xl">
          <ApertureQueueTray
            edits={controller.queuedEdits}
            onRemove={controller.removeQueued}
            onClear={controller.clearQueued}
            onSendAll={controller.sendQueued}
          />
        </div>
      ) : null}
    </MermaidContext>
  );
}

export function ApertureRoot({
  adapter,
  options,
  dark = false,
}: {
  adapter: ApertureDomAdapter;
  options?: UseApertureOptions;
  dark?: boolean;
}) {
  const controller = useAperture(adapter, options);
  return (
    <ApertureHostProvider host={controller.host}>
      <div className={`aperture-root ${dark ? "dark" : ""}`}>
        <ApertureSurface controller={controller} adapter={adapter} />
      </div>
    </ApertureHostProvider>
  );
}
