import { useGT } from "./i18n";
import { useRef, useState } from "react";

import { ApertureActionManager } from "./ApertureActionManager";
import { ApertureAskInput } from "./ApertureAskInput";
import { ApertureOverflowList } from "./ApertureOverflowList";
import { AperturePromptEditor } from "./AperturePromptEditor";
import { ApertureRingFooter, ApertureRingHint } from "./ApertureRingFooter";
import { RING_PENCIL_CLEARANCE, RING_SIZE } from "@aperture/core";
import { RING_COMPACT_SIZE } from "./ringPlacement";
import { ApertureOpticalDefs, useApertureOpticalIds } from "./skins/ApertureOpticalDefs";
import { resolveApertureSkin } from "./skins/registry";
import type { ApertureSelection } from "@aperture/core";
import type { ApertureRingAdapter } from "./types";
import { isApertureTextField, useApertureRingController } from "./useApertureRingController";

export function ApertureActionRing<Selection extends ApertureSelection>(props: {
  adapter: ApertureRingAdapter<Selection>;
  selection: Selection;
  disabled?: boolean;
  showActions?: boolean;
  /** How much the dial and its footer are scaled down from their drawn size. */
  scale?: number;
  /** The column cannot afford the labelled dial: the standard skin is drawn as the compact dial. */
  compact?: boolean;
  /** The panel column opens before the dial instead of after it. */
  panelBefore?: boolean;
  /** How far the panel column is raised so a tall panel stays in the window. */
  panelLift?: number;
  /** The handle's centre, measured from the ring's top-left corner: the ring grows out of it. */
  growFrom?: { readonly x: number; readonly y: number } | undefined;
  onDismiss: () => void;
}) {
  const gt = useGT();
  const ring = useApertureRingController(props);
  const optics = useApertureOpticalIds();
  const [blooming, setBlooming] = useState(true);
  const toolbarRef = useRef<HTMLDivElement>(null);
  // Only the standard skin has a compact form; a skin the reader chose keeps its own drawing.
  const compact = props.compact === true && resolveApertureSkin(ring.selectedSkinId).id === "default";
  const skin = resolveApertureSkin(compact ? "micro" : ring.selectedSkinId);
  const scale = compact || resolveApertureSkin(ring.selectedSkinId).box ? 1 : (props.scale ?? 1);
  // The compact dial is drawn in the middle of the full dial's square; its box is cut to what it paints.
  const clearance = compact ? 0 : RING_PENCIL_CLEARANCE;
  const extent = compact ? RING_COMPACT_SIZE : RING_SIZE;
  // A skin with its own box draws in that box, at its drawn size.
  const inset = skin.box ? 0 : (extent - RING_SIZE) / 2;
  const { panel, editedPetal } = ring;
  // Claim active ring shortcuts via standard aria-keyshortcuts so host type-to-composer
  // handlers never steal a printable action key when focus returns to the toolbar.
  const claimedShortcuts =
    panel.kind === "closed" && ring.showActions && !ring.disabled
      ? [
          ...ring.primaryPetals.map((_, index) => String(index + 1)),
          ...ring.storage.petals.map((petal) => petal.shortcut),
          ring.storage.config.shortcuts.editActivePetal,
        ]
          .filter((key): key is string => Boolean(key))
          .map((key) =>
            key.length === 1
              ? key.toUpperCase()
              : key.replace(/\+([a-z])$/u, (_, c: string) => `+${c.toUpperCase()}`),
          )
          .join(" ")
      : undefined;
  // Focus left inside a closing panel would fall to <body>, and the host reads that as the user
  // leaving the ring; the toolbar keeps it so Escape and the action keys still reach the ring.
  const closePanel = () => {
    toolbarRef.current?.focus({ preventScroll: true });
    ring.closePanel();
  };

  return (
      <div
        ref={toolbarRef}
        tabIndex={-1}
        role="toolbar"
        aria-label={gt`Aperture actions`}
        aria-keyshortcuts={claimedShortcuts}
        data-blooming={blooming ? "" : undefined}
        className={`pointer-events-none flex items-start gap-3 ${props.panelBefore ? "flex-row-reverse" : ""} outline-none text-(--aperture-ink) data-blooming:will-change-[transform,scale,opacity] motion-reduce:animate-none motion-reduce:will-change-auto ${props.growFrom ? "animate-aperture-grow" : "animate-aperture-bloom"}`}
        style={{
          transformOrigin: props.growFrom
            ? `${props.growFrom.x}px ${props.growFrom.y}px`
            : `${(extent / 2) * scale}px ${(extent / 2 + clearance) * scale}px`,
        }}
        onAnimationEnd={(event) => {
          if (event.target === event.currentTarget) setBlooming(false);
        }}
        onPointerDown={(event) => {
          if (!isApertureTextField(event.target)) event.preventDefault();
        }}
        onClickCapture={(event) => ring.noteClick(event.shiftKey)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          toolbarRef.current?.focus({ preventScroll: true });
          ring.dismiss();
        }}
      >
        {/* The dial column is scaled as one piece; its wrapper carries the size it takes on the page. */}
        <div data-aperture-dial="">
        <div className="flex flex-col items-center gap-8" style={scale === 1 ? undefined : { zoom: scale }}>
          {ring.showActions ? (
            <div
              className="relative"
              style={skin.box ? { ...skin.box } : { width: extent, height: extent, marginTop: clearance }}
            >
              {/* Paint containment keeps blur and glow repaints off the chat timeline behind
                  the ring; the margin leaves room for fan chips and the outer arcs. */}
              <div
                data-aperture-skin={skin.id}
                data-aperture-compact={compact ? "" : undefined}
                className="pointer-events-none absolute isolate [contain:layout_style_paint]"
                style={{ inset: `calc(${inset}px - 12rem)` }}
              >
                <div className="absolute inset-48">
                  <ApertureOpticalDefs ids={optics} />
                  {skin.render({ ring, optics })}
                </div>
              </div>
            </div>
          ) : null}
          <div className="flex flex-col items-center gap-1.5">
          <ApertureRingFooter
            tooLong={ring.disabled}
            onCite={ring.cite}
            onAskInSideChat={ring.askInSideChat}
            queue={
              ring.showActions && ring.toggleQueue
                ? { on: ring.queueing, locked: ring.queueLocked, onToggle: ring.toggleQueue }
                : undefined
            }
            onReadFromHere={ring.readFromHere}
            onMore={ring.showActions && ring.overflowPetals.length > 0 ? ring.openMore : undefined}
            onCustomize={ring.showActions ? ring.openManager : undefined}
          />
          {ring.showActions ? <ApertureRingHint queueing={ring.queueing} /> : null}
          </div>
        </div>
        </div>
        <div className="pointer-events-auto w-72" style={props.panelLift ? { translate: `0 ${-props.panelLift}px` } : undefined}>
          {editedPetal ? (
            <AperturePromptEditor
              key={`${editedPetal.id}:${editedPetal.label}:${editedPetal.prompt}`}
              petal={editedPetal}
              onRunOnce={(text) => ring.runOnce(editedPetal, text)}
              onSaveDefault={(text) => ring.saveDefault(editedPetal, text)}
              onReset={() => ring.resetPetal(editedPetal)}
              onClose={closePanel}
            />
          ) : null}
          {panel.kind === "ask" ? (
            <ApertureAskInput
              mode={panel.mode}
              onSubmit={(text) => ring.submitAsk(panel.mode, text)}
            />
          ) : null}
          {panel.kind === "manager" ? (
            <ApertureActionManager
              ring={ring.storage}
              selectedSkinId={ring.selectedSkinId}
              onSelectSkin={ring.setSkinId}
              onClose={closePanel}
            />
          ) : null}
          {panel.kind === "more" ? (
            <ApertureOverflowList petals={ring.overflowPetals} onPick={ring.pressPetal} />
          ) : null}
        </div>
      </div>
  );
}
