import { createPortal } from "react-dom";
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import {
  APERTURE_PROMPT_MAX_LENGTH,
  APERTURE_RING_START,
  type ApertureRingEvent,
  type ApertureRingState,
  type ApertureSelection,
  type ApertureTurnOverlay,
  apertureTimerRestartCause,
  matchesShortcut,
  ringNext,
} from "@aperture/core";

import { ApertureActionRing } from "./ApertureActionRing";
import { ApertureHostProvider } from "./ApertureHost";
import { ApertureQueueTray } from "./ApertureQueueTray";
import { APERTURE_HOST_ATTR, APERTURE_TURN_ATTR } from "./domHost";
import { shadowMountPoint } from "./shadow";
import { MermaidContext } from "./mermaidBlock";
import { apertureTrail } from "./pageTrail";
import { useGT } from "./i18n";
import { pageCover } from "./pageCover";
import { placeRing } from "./ringPlacement";
import { ARC_REACH } from "./skins/OpticalArc";
import { keyGlyph } from "./skins/optical";
import { TurnEffects } from "./TurnEffects";
import { type ApertureDomAdapter, type UseApertureOptions, useAperture } from "./useAperture";
import { useApertureShortcuts, useApertureSkinId } from "./useApertureStorage";
import { useApertureTimelineShortcuts } from "./useApertureTimelineShortcuts";

const RING_MARGIN = 12;
/** The handle: a pill holding the iris, the skin's dot and the ring's key, readable at a glance whatever the chat's text size. */
const RING_HANDLE = { width: 64, height: 22, font: 10.5 };
/** The iris on the handle: six blade lines inside a ring. */
const HANDLE_BLADES = Array.from({ length: 6 }, (_, index) => {
  const at = (radius: number, degrees: number) => [12 + radius * Math.sin((degrees * Math.PI) / 180), 12 - radius * Math.cos((degrees * Math.PI) / 180)];
  const [x1, y1] = at(4, index * 60 + 90);
  const [x2, y2] = at(10, index * 60 + 141.5);
  return { x1, y1, x2, y2 };
});
/** The gap between the end of the selection and the handle. */
const RING_HANDLE_GAP = 4;
/** With the `auto` trigger, how long a finished selection stands before the ring opens on it. */
const RING_AUTO_PAUSE_MS = 320;

interface Size {
  readonly width: number;
  readonly height: number;
}
const sameSize = (a: Size, b: Size) => a.width === b.width && a.height === b.height;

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

/** How long after the ring is placed it is measured: past its 220 ms opening, so it should be fully drawn. */
const RING_MEASURE_MS = 400;

/**
 * Measures the ring as the page draws it and records what was seen: its box, its opacity (with every
 * ancestor's, across the shadow root), its visibility, and what the hit test finds over its petals.
 * A ring that is there but cannot be seen is recorded as hidden, with the measure.
 */
function recordRingSeen(anchor: HTMLElement) {
  const dial = anchor.querySelector<HTMLElement>("[data-aperture-dial]") ?? anchor;
  const rect = dial.getBoundingClientRect();
  let opacity = 1;
  for (let at: Element | null = dial; at; at = at.parentElement ?? ((at.getRootNode() as ShadowRoot).host ?? null)) {
    const value = Number.parseFloat(getComputedStyle(at).opacity);
    if (Number.isFinite(value)) opacity *= value;
  }
  const visibility = getComputedStyle(dial).visibility;
  // The petals take presses, so the hit test should find them, or another of our own controls, on top.
  const root = anchor.getRootNode() as ShadowRoot | Document;
  const hitTest = typeof (root as { elementFromPoint?: unknown }).elementFromPoint === "function" ? root : document;
  const targets = [...anchor.querySelectorAll<HTMLElement>("button")].filter((button) => button.getBoundingClientRect().width > 0);
  const points = (targets.length ? targets : [dial]).map((element) => {
    const box = element.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  });
  const hits = points.map((point) => hitTest.elementFromPoint(point.x, point.y)).filter((hit): hit is Element => hit !== null);
  const ours = (hit: Element) => anchor.contains(hit) || hit.closest(`[${APERTURE_HOST_ATTR}]`) !== null || hit.getRootNode() === root;
  const cover = hits.length > 0 && !hits.some(ours) ? hits[0]! : null;
  const coverName = cover ? `${cover.tagName.toLowerCase()}${cover.id ? `#${cover.id}` : ""}` : null;
  const detail = `ring measured at left ${Math.round(rect.left)}, top ${Math.round(rect.top)}, ${Math.round(rect.width)}×${Math.round(rect.height)}, opacity ${opacity.toFixed(2)}, ${visibility}, on top: ${coverName ?? (hits.length ? "the ring" : "not known")}`;
  const cause =
    rect.width <= 0 || rect.height <= 0
      ? "zeroSize"
      : rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight
        ? "offscreen"
        : opacity < 0.05
          ? "transparent"
          : visibility === "hidden" || visibility === "collapse"
            ? "invisible"
            : cover
              ? "covered"
              : null;
  apertureTrail.record(
    cause
      ? { kind: "ring", step: "hidden", detail, why: { kind: "hidden", cause, ...(coverName ? { by: coverName } : {}) } }
      : { kind: "ring", step: "seen", detail },
  );
}

const passageOf = (selection: ApertureSelection) => `${selection.targetId}:${selection.start}:${selection.end}`;
const keyLabel = (binding: string) => binding.replace(/(^|\+)([a-z])$/u, (_, plus: string, key: string) => plus + key.toUpperCase());

/**
 * What stands at a finished selection. With the `handle` trigger a small handle sits where the
 * selection ends and the ring grows out of it on a click; with `auto` the ring opens by itself after
 * a pause; with `key` nothing shows. The ring's key opens it in every mode.
 */
function RingAtSelection({
  selection,
  adapter,
  opened,
  onOpen,
  onDismiss,
  ringAdapter,
}: {
  selection: ApertureSelection;
  adapter: ApertureDomAdapter;
  /** Null while only the selection stands; how the ring was opened once it is. */
  opened: { readonly fromHandle: boolean } | null;
  onOpen: (fromHandle: boolean) => void;
  onDismiss: () => void;
  ringAdapter: ReturnType<typeof useAperture>["ringAdapter"];
}) {
  const gt = useGT();
  const { trigger, openRing } = useApertureShortcuts();
  const passage = passageOf(selection);
  const open = opened !== null;
  const setOpened = (next: { readonly fromHandle: boolean }) => onOpen(next.fromHandle);

  // What stands at the finished selection, as the trigger decides it, goes on the trail.
  useEffect(() => {
    if (open) return;
    if (selection.outside) {
      apertureTrail.record({ kind: "ring", step: "note", detail: "said the text is a note or diagram and can't be edited" });
    } else if (trigger === "handle") {
      apertureTrail.record({ kind: "ring", step: "handle", detail: "handle shown at the end of the selection" });
    } else {
      apertureTrail.record({
        kind: "trigger",
        step: trigger,
        detail: trigger === "auto" ? `the ring opens by itself after ${RING_AUTO_PAUSE_MS} ms` : `the ring waits for its key (${keyLabel(openRing)})`,
      });
    }
  }, [trigger, open, passage, selection.outside]);

  useEffect(() => {
    if (trigger !== "auto" || open || selection.outside) return;
    const cause = apertureTimerRestartCause(apertureTrail.events());
    apertureTrail.record(
      cause === null
        ? { kind: "timer", step: "started", detail: `the ring opens in ${RING_AUTO_PAUSE_MS} ms` }
        : { kind: "timer", step: "restarted", detail: `waiting again from zero: ${cause}` },
    );
    const pause = setTimeout(() => {
      apertureTrail.record({ kind: "timer", step: "fired", detail: "the pause ended" });
      setOpened({ fromHandle: false });
    }, RING_AUTO_PAUSE_MS);
    return () => clearTimeout(pause);
  }, [trigger, open, passage]);

  const dismiss = useRef(onDismiss);
  dismiss.current = onDismiss;
  useEffect(() => {
    return adapter.subscribeKeys((event) => {
      if (event.isComposing || event.repeat) return false;
      if (!open && matchesShortcut(event, openRing)) {
        // The host must not read the key as typing: it is the ring's.
        event.preventDefault();
        event.stopImmediatePropagation();
        setOpened({ fromHandle: trigger === "handle" });
        return true;
      }
      // Escape puts away whatever stands at the selection. Focus inside the ring is the ring's own
      // affair: there Escape closes an open panel first.
      const inRing = event.target instanceof Element && event.target.closest(`[${APERTURE_HOST_ATTR}]`) !== null;
      if (event.key !== "Escape" || inRing || (!open && trigger !== "handle")) return false;
      dismiss.current();
      return true;
    });
  }, [adapter, open, openRing, passage, trigger]);

  const anchor = selection.anchor ?? { left: RING_MARGIN, top: RING_MARGIN, width: 0, height: 0 };
  const focus = anchor.focus ?? { left: anchor.left + anchor.width, top: anchor.top, height: anchor.height };
  // The handle stands just past the end of the selection, centred on its line, kept in the window.
  const handleSize = { width: RING_HANDLE.width, height: RING_HANDLE.height };
  const handle = {
    left: Math.max(RING_MARGIN, Math.min(focus.left + RING_HANDLE_GAP, window.innerWidth - RING_MARGIN - handleSize.width)),
    top: focus.top + (focus.height - handleSize.height) / 2,
  };

  const box = useRef<HTMLDivElement>(null);
  // Layout sizes, which the opening animation's scale does not change; null until the ring is laid out.
  const [size, setSize] = useState<{ readonly ring: Size; readonly dial: Size } | null>(null);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    // The dial is looked up at each measure: the ring is mounted again once it is placed, so an element
    // found earlier may be gone. The box holds the dial, so watching the box sees the dial resize too.
    const measure = () =>
      setSize((now) => {
        const dial = element.querySelector<HTMLElement>("[data-aperture-dial]");
        if (!dial) return now;
        const next = {
          ring: { width: element.offsetWidth, height: element.offsetHeight },
          dial: { width: dial.offsetWidth, height: dial.offsetHeight },
        };
        return now && sameSize(now.ring, next.ring) && sameSize(now.dial, next.dial) ? now : next;
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [open]);

  // Where the open ring was placed and how big it is drawn, for the trail; set at each render once open.
  const placed = useRef<{ left: number; top: number; width: number; height: number; viewport: Size } | null>(null);
  const reported = useRef(false);
  useEffect(() => {
    if (!open) {
      reported.current = false;
      return;
    }
    const spot = placed.current;
    if (!size || !spot || reported.current) return;
    reported.current = true;
    const { left, top, width, height, viewport } = spot;
    apertureTrail.record({
      kind: "ring",
      step: "placed",
      detail: `ring placed at left ${Math.round(left)}, top ${Math.round(top)}, ${Math.round(width)}×${Math.round(height)}, in a ${viewport.width}×${viewport.height} window`,
    });
    // Placement numbers are our own; once the opening has played, measure what the page really shows.
    const measure = setTimeout(() => {
      const anchor = box.current;
      if (anchor) recordRingSeen(anchor);
    }, RING_MEASURE_MS);
    return () => clearTimeout(measure);
  }, [open, size]);

  if (selection.outside) {
    // Not the turn's own text: say so where the handle would stand, rather than show nothing.
    return (
      <div
        role="status"
        data-aperture-outside=""
        className="aperture-glass pointer-events-none fixed z-50 rounded-full border border-(--aperture-edge) bg-(--aperture-surface) px-2.5 py-1 text-(--aperture-ink-muted) text-xs shadow-aperture-chip"
        style={{ left: handle.left, top: handle.top + handleSize.height + RING_HANDLE_GAP }}
      >
        {gt`Notes and diagrams can't be edited in place yet. Select the reply's own text.`}
      </div>
    );
  }
  if (!open) {
    if (trigger !== "handle") return null;
    const label = gt`Open Aperture`;
    return (
      <button
        type="button"
        aria-label={label}
        title={`${label} (${keyLabel(openRing)})`}
        className="pointer-events-auto fixed z-50 flex animate-aperture-bloom cursor-pointer items-center justify-center gap-[0.32em] rounded-full border border-(--aperture-edge) bg-(--aperture-surface) p-0 text-(--aperture-ink) shadow-aperture-chip transition-[scale] duration-150 ease-(--ease-aperture) hover:scale-105 focus-visible:scale-105 motion-reduce:animate-none"
        style={{ left: handle.left, top: handle.top, ...handleSize, fontSize: RING_HANDLE.font }}
        data-aperture-handle=""
        // A press on the handle must not take the selection it stands for.
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setOpened({ fromHandle: true })}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="size-3 shrink-0 fill-none stroke-current" strokeWidth={1.8}>
          <circle cx={12} cy={12} r={10} className="opacity-75" />
          {HANDLE_BLADES.map((blade) => (
            <line key={blade.x1} {...blade} strokeWidth={1.3} className="opacity-60" />
          ))}
        </svg>
        <span data-aperture-handle-dot="" className="size-[0.42em] shrink-0 rounded-full bg-(--aperture-signal)" />
        <span className="font-mono leading-none opacity-80">{keyGlyph(openRing)}</span>
      </button>
    );
  }

  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const sizes = size ?? { dial: { width: 0, height: 0 }, ring: { width: 0, height: 0 } };
  const at = placeRing({
    anchor,
    focus,
    column: anchor.column,
    pane: anchor.pane,
    ...sizes,
    viewport,
    margin: RING_MARGIN,
    reach: ARC_REACH,
    covered: (spot) => pageCover(document, spot),
  });
  placed.current = { left: at.left, top: at.top, width: sizes.ring.width, height: sizes.ring.height, viewport };
  const growFrom = opened?.fromHandle
    ? { x: handle.left + handleSize.width / 2 - at.left, y: handle.top + handleSize.height / 2 - at.top }
    : undefined;
  return (
    <div
      ref={box}
      className="pointer-events-none fixed z-50"
      style={{ left: at.left, top: at.top, visibility: size ? undefined : "hidden" }}
      data-aperture-ring-anchor=""
      data-side={at.side}
    >
      {/* Mounted once its place is known, so it grows from the handle and not from a first guess. */}
      <ApertureActionRing
        key={size ? "placed" : "measuring"}
        adapter={ringAdapter}
        selection={selection}
        disabled={selection.text.length > APERTURE_PROMPT_MAX_LENGTH}
        panelBefore={at.panel === "before"}
        panelLift={Math.max(0, Math.min(at.top - RING_MARGIN, at.top + sizes.ring.height - (viewport.height - RING_MARGIN)))}
        growFrom={growFrom}
        onDismiss={onDismiss}
      />
    </div>
  );
}

const CLOSED_BY: Readonly<Record<ApertureRingEvent["type"], "blur" | "scrollOut" | "clickAway" | "escape" | "gone">> = {
  select: "gone",
  deselect: "gone",
  open: "gone",
  escape: "escape",
  act: "escape",
  clickAway: "clickAway",
  scrollOut: "scrollOut",
  blur: "blur",
};

function ApertureSurface({ controller, adapter, canSend }: { controller: ReturnType<typeof useAperture>; adapter: ApertureDomAdapter; canSend: boolean }) {
  const shortcuts = useApertureShortcuts();
  const skinId = useApertureSkinId();
  const { selection } = controller;
  // The ring follows the lifecycle written in core: one state for the page's one selection.
  const [ring, dispatch] = useReducer((state: ApertureRingState, event: ApertureRingEvent) => ringNext(state, event), APERTURE_RING_START);
  // The last event sent to the ring, and its circumstances in plain words, so a close says what closed it.
  const cause = useRef<{ readonly event: ApertureRingEvent; readonly detail: string } | null>(null);
  const step = (event: ApertureRingEvent, detail = "") => {
    cause.current = { event, detail };
    dispatch(event);
  };
  const before = useRef(ring);
  useEffect(() => {
    const was = before.current;
    before.current = ring;
    if (ring.kind === "open" && was.kind !== "open") {
      apertureTrail.record({ kind: "ring", step: "open", detail: ring.fromHandle ? "opened from the handle" : "opened by itself or by its key" });
    } else if (ring.kind === "none" && was.kind !== "none") {
      const by = cause.current?.event.type ?? "deselect";
      const detail = by === "deselect" ? "the selection is gone" : `${by}${cause.current?.detail ? `: ${cause.current.detail}` : ""}`;
      apertureTrail.record({ kind: "ring", step: "closed", detail, why: { kind: "closed", cause: CLOSED_BY[by] } });
    }
  }, [ring]);
  const passage = selection ? passageOf(selection) : null;
  useEffect(() => step(passage ? { type: "select", passage } : { type: "deselect" }), [passage]);
  // A view that cannot send reads selections but opens no ring; it says so instead.
  useEffect(() => {
    if (passage && !canSend) apertureTrail.record({ kind: "ring", step: "off", detail: "this view has no way to send, so no ring opens" });
  }, [passage, canSend]);
  useEffect(() => {
    const blur = () => step({ type: "blur" }, "the window lost focus");
    // A press anywhere but on Aperture's own controls puts the ring away; a new drag then selects anew.
    const press = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest(`[${APERTURE_HOST_ATTR}]`)) step({ type: "clickAway" }, `a press on ${target?.tagName.toLowerCase() ?? "the page"}`);
    };
    window.addEventListener("blur", blur);
    document.addEventListener("pointerdown", press, true);
    return () => {
      window.removeEventListener("blur", blur);
      document.removeEventListener("pointerdown", press, true);
    };
  }, []);
  // The ring moves with its text as the page scrolls, and goes once the text has left the reading pane.
  const anchor = selection?.anchor;
  useEffect(() => {
    if (!anchor) return;
    const pane = anchor.pane ?? { left: 0, top: 0, width: window.innerWidth, height: window.innerHeight };
    if (anchor.top + anchor.height < pane.top || anchor.top > pane.top + pane.height) {
      const box = (b: { top: number; height: number }) => `top ${Math.round(b.top)}, height ${Math.round(b.height)}`;
      step({ type: "scrollOut" }, `selection at ${box(anchor)}, pane at ${box(pane)}`);
    }
  }, [anchor]);
  const ringAdapter = useMemo(() => {
    const act = (event: ApertureRingEvent) => step(event);
    const base = controller.ringAdapter;
    return {
      ...base,
      send: (prompt: string) => {
        act({ type: "act" });
        base.send(prompt);
      },
      ...(base.queueEdit
        ? {
            queueEdit: (edit: Parameters<NonNullable<typeof base.queueEdit>>[0]) => {
              act({ type: "act" });
              base.queueEdit?.(edit);
            },
          }
        : {}),
    };
  }, [controller.ringAdapter]);
  const targets = [...controller.effectsByTarget.keys()];
  const [markers, setMarkers] = useState<ReadonlyArray<{ readonly id: string; readonly label: string; readonly targetId: string }>>([]);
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
            <div className="aperture-root" data-aperture-look={skinId}>
              <TurnEffects
                turnId={targetId}
                originalText={turn.text}
                streaming={turn.streaming === true}
                effects={controller.effectsByTarget.get(targetId) ?? []}
                diffing={controller.diffingIds.has(targetId)}
                queuedCount={controller.queuedByTarget.get(targetId) ?? 0}
                held={controller.held.filter((edit) => edit.targetId === targetId)}
                onToggleDiff={() => controller.toggleDiff(targetId)}
                onUndo={controller.undo}
                onRestore={controller.restore}
                onLanded={(effect) => {
                  // A result that lands out of sight leaves a marker that takes the reader to it.
                  const rect = container.getBoundingClientRect();
                  if (rect.bottom < 0 || rect.top > window.innerHeight) setMarkers((now) => [...now.filter((marker) => marker.id !== effect.id), { id: effect.id, label: effect.label, targetId }]);
                }}
                onSendHeld={controller.releaseHeld}
                onCancelHeld={controller.cancelHeld}
              />
            </div>,
            shadowMountPoint(container),
            targetId,
          ),
        ];
      })}
      {canSend && selection && ring.kind !== "none" && ring.passage === passageOf(selection) ? (
        <RingAtSelection
          key={selection.targetId}
          selection={selection}
          adapter={adapter}
          ringAdapter={ringAdapter}
          opened={ring.kind === "open" ? { fromHandle: ring.fromHandle } : null}
          onOpen={(fromHandle) => step({ type: "open", fromHandle })}
          onDismiss={() => step({ type: "escape" })}
        />
      ) : null}
      <ApertureDock
        working={controller.effects.filter((effect) => effect.streaming && !effect.undone).length}
        markers={markers}
        frameOf={(targetId) => overlays.get(targetId) ?? null}
        onGone={(id) => setMarkers((now) => now.filter((marker) => marker.id !== id))}
      />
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

/**
 * A quiet corner that says how many edits are working, and holds a marker for each result that landed
 * out of sight: a click takes the reader there. A marker goes once its passage is in view.
 */
function ApertureDock({
  working,
  markers,
  frameOf,
  onGone,
}: {
  working: number;
  markers: ReadonlyArray<{ readonly id: string; readonly label: string; readonly targetId: string }>;
  frameOf: (targetId: string) => HTMLElement | null;
  onGone: (id: string) => void;
}) {
  const gt = useGT();
  const inView = (element: HTMLElement | null) => {
    const rect = element?.getBoundingClientRect();
    return rect !== undefined && rect.bottom > 0 && rect.top < window.innerHeight;
  };
  useEffect(() => {
    if (markers.length === 0) return;
    const check = () => {
      for (const marker of markers) if (inView(frameOf(marker.targetId))) onGone(marker.id);
    };
    document.addEventListener("scroll", check, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", check, { capture: true });
  });
  if (working === 0 && markers.length === 0) return null;
  return (
    <div data-aperture-dock="" className="pointer-events-none fixed end-6 bottom-36 z-40 flex flex-col items-end gap-1.5">
      {markers.map((marker) => (
        <button
          key={marker.id}
          type="button"
          data-aperture-landed-marker=""
          className="aperture-glass pointer-events-auto animate-aperture-chip rounded-full border border-(--aperture-edge) bg-(--aperture-surface) px-2.5 py-1 text-(--aperture-ink) text-xs shadow-aperture-chip motion-reduce:animate-none"
          onClick={() => {
            frameOf(marker.targetId)?.scrollIntoView({ block: "center", behavior: "smooth" });
            onGone(marker.id);
          }}
        >
          {gt({ context: "a result landed out of sight; {label} names the action" })`${marker.label} landed · show`}
        </button>
      ))}
      {working > 0 ? (
        <div role="status" data-aperture-working-count="" className="rounded-full px-2 py-0.5 text-(--aperture-ink-muted) text-[11px]">
          {working === 1 ? gt`1 edit working` : gt`${working} edits working`}
        </div>
      ) : null}
    </div>
  );
}

export function ApertureRoot({ adapter, options, canSend = true }: { adapter: ApertureDomAdapter; options?: UseApertureOptions; canSend?: boolean }) {
  const controller = useAperture(adapter, options);
  return (
    <ApertureHostProvider host={controller.host}>
      <SkinnedRoot>
        <ApertureSurface controller={controller} adapter={adapter} canSend={canSend} />
      </SkinnedRoot>
    </ApertureHostProvider>
  );
}

function SkinnedRoot({ children }: { children: ReactNode }) {
  return (
    <div className="aperture-root" data-aperture-look={useApertureSkinId()}>
      {children}
    </div>
  );
}
