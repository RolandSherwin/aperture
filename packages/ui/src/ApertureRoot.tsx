import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { APERTURE_PROMPT_MAX_LENGTH, type ApertureSelection, type ApertureTurnOverlay } from "@aperture/core";

import { ApertureActionRing } from "./ApertureActionRing";
import { ApertureHostProvider } from "./ApertureHost";
import { ApertureQueueTray } from "./ApertureQueueTray";
import { APERTURE_TURN_ATTR } from "./domHost";
import { shadowMountPoint } from "./shadow";
import { MermaidContext } from "./mermaidBlock";
import { placeRing, type RingSide, ringSide } from "./ringPlacement";
import { TurnEffects } from "./TurnEffects";
import { type ApertureDomAdapter, type UseApertureOptions, useAperture } from "./useAperture";
import { useApertureShortcuts } from "./useApertureStorage";
import { useApertureTimelineShortcuts } from "./useApertureTimelineShortcuts";

const RING_MARGIN = 12;

/**
 * Mounts one overlay slot per edited turn and hides the host's own rendering of it. A host with a
 * virtualized list drops a turn's elements when it scrolls away and builds new ones (or reuses
 * another turn's) when it comes back, so the slots are checked again whenever the page's tree changes.
 */
function useTurnOverlays(adapter: ApertureDomAdapter, turnIds: ReadonlyArray<string>) {
  const [overlays, setOverlays] = useState<ReadonlyMap<string, HTMLElement>>(new Map());
  const mounted = useRef(new Map<string, ApertureTurnOverlay<HTMLElement>>());
  const key = turnIds.join("\u0000");
  useEffect(() => {
    const ids = key ? key.split("\u0000") : [];
    const release = (id: string) => {
      const overlay = mounted.current.get(id);
      overlay?.setOriginalHidden(false);
      overlay?.dispose();
      mounted.current.delete(id);
    };
    const holdsTurn = (id: string, overlay: ApertureTurnOverlay<HTMLElement>) =>
      overlay.container.isConnected && overlay.container.closest(`[${APERTURE_TURN_ATTR}]`)?.getAttribute(APERTURE_TURN_ATTR) === id;
    const sync = () => {
      for (const id of [...mounted.current.keys()]) {
        if (!ids.includes(id) || !holdsTurn(id, mounted.current.get(id)!)) release(id);
      }
      for (const id of ids) {
        if (mounted.current.has(id)) continue;
        const overlay = adapter.mountTurnOverlay(id);
        if (!overlay) continue;
        overlay.setOriginalHidden(true);
        mounted.current.set(id, overlay);
      }
      setOverlays((shown) => {
        const same = shown.size === mounted.current.size && [...mounted.current].every(([id, overlay]) => shown.get(id) === overlay.container);
        return same ? shown : new Map([...mounted.current].map(([id, overlay]) => [id, overlay.container]));
      });
    };
    sync();
    if (ids.length === 0) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      frame ||= requestAnimationFrame(() => {
        frame = 0;
        sync();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, attributeFilter: [APERTURE_TURN_ATTR] });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [adapter, key]);
  useEffect(() => {
    const held = mounted.current;
    return () => {
      for (const overlay of held.values()) {
        overlay.setOriginalHidden(false);
        overlay.dispose();
      }
      held.clear();
    };
  }, [adapter]);
  return overlays;
}

function RingAtSelection({
  selection,
  controller,
}: {
  selection: ApertureSelection;
  controller: ReturnType<typeof useAperture>;
}) {
  const anchor = selection.anchor ?? { left: RING_MARGIN, top: RING_MARGIN, width: 0, height: 0 };
  const box = useRef<HTMLDivElement>(null);
  // Layout size, which the bloom's scale does not change; null until the ring has been laid out once.
  const [size, setSize] = useState<{ readonly width: number; readonly height: number } | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () =>
      setSize((now) =>
        now?.width === element.offsetWidth && now.height === element.offsetHeight
          ? now
          : { width: element.offsetWidth, height: element.offsetHeight },
      );
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // The side is chosen once per selection, so a panel that opens beside the ring cannot flip it.
  const chosen = useRef<{ readonly at: string; readonly side: RingSide } | null>(null);
  const at = `${anchor.left}:${anchor.top}:${anchor.width}:${anchor.height}`;
  if (size && chosen.current?.at !== at) {
    chosen.current = { at, side: ringSide(anchor, size.height, window.innerHeight, RING_MARGIN) };
  }
  const side = chosen.current?.side ?? "below";
  const { left, top } = placeRing(
    anchor,
    size ?? { width: 0, height: 0 },
    { width: window.innerWidth, height: window.innerHeight },
    side,
    RING_MARGIN,
  );
  return (
    <div
      ref={box}
      className="pointer-events-auto fixed z-50"
      style={{ left, top, visibility: size ? undefined : "hidden" }}
      data-aperture-ring-anchor=""
      data-side={side}
    >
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

export function ApertureRoot({ adapter, options }: { adapter: ApertureDomAdapter; options?: UseApertureOptions }) {
  const controller = useAperture(adapter, options);
  return (
    <ApertureHostProvider host={controller.host}>
      <div className="aperture-root">
        <ApertureSurface controller={controller} adapter={adapter} />
      </div>
    </ApertureHostProvider>
  );
}
