import {
  type ApertureProjectedEffect,
  apertureReplacements,
  apertureVersionSnapshots,
  buildAnchoredMarkdownSegments,
  type ApertureMarkdownSegment,
  streamingApertureEffect,
} from "@aperture/core";
import { Fragment, type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { APERTURE_LANDED_MS } from "@aperture/core";

import { useApertureHost } from "./ApertureHost";
import {
  ApertureAttachedCard,
  ApertureEditBar,
  ApertureEditStatus,
  ApertureHeldLine,
  ApertureWordDiff,
} from "./ApertureMessageEffects";
import { ApertureQueuedBadge } from "./ApertureQueuedBadge";
import { easeBlockGrowth } from "./markdown";

const noteIdBefore = (segments: ReadonlyArray<ApertureMarkdownSegment>, index: number) => {
  const previous = segments[index - 1];
  return previous?.kind === "attach" ? previous.effect.id : "start";
};

const reducedMotion = (el: Element) =>
  el.ownerDocument.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches ?? false;

/**
 * Eases the ink back when a message stops morphing: the shimmer is a CSS animation, and once it
 * goes the text would snap to full opacity. The morphing attribute is held for one synchronous
 * re-render after morphing ends, so the shimmer's opacity is read while it still runs, and a
 * Web Animation (stepped by the capture's clock like any other) carries it to 1.
 */
function useInkEase(frame: RefObject<HTMLElement | null>, morphing: boolean) {
  const [shimmering, setShimmering] = useState(false);
  const ease = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = frame.current;
    if (morphing) {
      ease.current?.cancel();
      ease.current = null;
      setShimmering(true);
    } else if (shimmering) {
      if (el && !reducedMotion(el)) {
        const current = Number(getComputedStyle(el).opacity);
        if (current < 1) {
          ease.current = el.animate([{ opacity: current }, { opacity: 1 }], { duration: 350, easing: "ease-out" });
        }
      }
      setShimmering(false);
    }
  }, [frame, morphing, shimmering]);
  useLayoutEffect(() => () => ease.current?.cancel(), []);
  return morphing || shimmering;
}

/**
 * A note that arrives live eases open: it starts taking no room, so the text after it glides down
 * rather than dropping by the note's height in one frame. A note already there when the turn
 * renders (loaded from history) simply shows.
 */
function ArrivingNote({ arriving, children }: { arriving: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const arrived = useRef(arriving);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !arrived.current) return;
    const gap = parseFloat(getComputedStyle(el.parentElement ?? el).rowGap) || 0;
    easeBlockGrowth(el, el.getBoundingClientRect().height + gap);
  }, []);
  return <div ref={ref}>{children}</div>;
}

/**
 * One assistant turn, rendered in place: the original text with every applied edit spliced in,
 * a version switcher, a word diff, and attached notes anchored under the passage they cite.
 */
/**
 * The edits that finished since the last render: an edit that was working and now has its reply. The
 * passage marks that instant (`data-aperture-landed`) for a moment, then settles into its quiet bar.
 */
function useLanded(effects: ReadonlyArray<ApertureProjectedEffect>, onLanded?: (effect: ApertureProjectedEffect) => void) {
  const working = useRef(new Set<string>());
  const [landed, setLanded] = useState<string | null>(null);
  useEffect(() => {
    for (const effect of effects) {
      if (effect.streaming) working.current.add(effect.id);
      else if (working.current.delete(effect.id) && effect.replyText.trim() && !effect.undone) {
        setLanded(effect.id);
        onLanded?.(effect);
      }
    }
  });
  useEffect(() => {
    if (!landed) return;
    const settle = setTimeout(() => setLanded(null), APERTURE_LANDED_MS);
    return () => clearTimeout(settle);
  }, [landed]);
  return landed;
}

export function TurnEffects({
  turnId,
  originalText,
  streaming,
  effects,
  diffing,
  queuedCount,
  held = [],
  onToggleDiff,
  onUndo,
  onRestore,
  onLanded,
  onSendHeld,
  onCancelHeld,
}: {
  turnId: string;
  originalText: string;
  streaming: boolean;
  effects: ReadonlyArray<ApertureProjectedEffect>;
  diffing: boolean;
  queuedCount: number;
  /** Edits waiting behind one still working on this passage. */
  held?: ReadonlyArray<{ readonly id: string; readonly label: string; readonly waitingOn: string; readonly stuck?: boolean | undefined }>;
  onToggleDiff: () => void;
  onLanded?: (effect: ApertureProjectedEffect) => void;
  onSendHeld?: (id: string) => void;
  onCancelHeld?: (id: string) => void;
  onUndo: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const { Markdown } = useApertureHost().components;
  const [viewedVersion, setViewedVersion] = useState<number | null>(null);
  const morphing = streamingApertureEffect(effects)?.mode === "replace";
  const frame = useRef<HTMLDivElement>(null);
  const shimmering = useInkEase(frame, morphing);
  const landed = useLanded(effects, onLanded);
  const replacements = apertureReplacements(effects);
  const snapshots = apertureVersionSnapshots(originalText, replacements);
  const latestVersion = snapshots.length - 1;
  const version = Math.min(viewedVersion ?? latestVersion, latestVersion);
  const text = snapshots[version]!;
  const diffBase = diffing && version > 0 ? snapshots[version - 1] : undefined;
  const attached = effects.filter(
    (effect) =>
      effect.mode === "attach" && !effect.undone && (effect.streaming || effect.replyText.trim()),
  );
  const markdown = (body: string) => (
    <Markdown text={body} streaming={streaming} streamId={turnId} />
  );
  const note = (effect: ApertureProjectedEffect) => (
    <ArrivingNote key={effect.id} arriving={effect.streaming}>
      <ApertureAttachedCard effect={effect} onDismiss={onUndo} />
    </ArrivingNote>
  );
  return (
    <div
      ref={frame}
      className={`relative -mx-1 -my-0.5 min-w-0 rounded-xl px-1 py-0.5 text-foreground ${landed ? "animate-aperture-settle motion-reduce:animate-none" : ""}`}
      data-aperture-message={turnId}
      data-aperture-landed={landed ?? undefined}
      data-aperture-morphing={shimmering ? "true" : undefined}
    >
      {queuedCount > 0 ? (
        <div className="absolute end-1 top-0.5" data-aperture-chrome="">
          <ApertureQueuedBadge count={queuedCount} />
        </div>
      ) : null}
      <div
        key={version}
        className={replacements.length > 0 ? "animate-aperture-morph motion-reduce:animate-none" : undefined}
      >
        {diffBase !== undefined ? (
          <ApertureWordDiff before={diffBase} after={text} />
        ) : attached.length === 0 ? (
          markdown(text)
        ) : (
          <div className="flex flex-col gap-3">
            {buildAnchoredMarkdownSegments(text, attached).map((segment, index, segments) =>
              segment.kind === "markdown" ? (
                <Fragment key={`after-${noteIdBefore(segments, index)}`}>
                  {markdown(segment.text)}
                </Fragment>
              ) : (
                note(segment.effect)
              ),
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-col gap-2" data-aperture-chrome="">
        {diffBase !== undefined ? attached.map(note) : null}
        <ApertureEditStatus effects={effects} onDismiss={onUndo} />
        {held.map((edit) => (
          <ApertureHeldLine
            key={edit.id}
            edit={edit}
            onSend={() => onSendHeld?.(edit.id)}
            onCancel={() => onCancelHeld?.(edit.id)}
          />
        ))}
        <ApertureEditBar
          effects={effects}
          version={version}
          diffing={diffing}
          onVersionChange={(next) => setViewedVersion(next === latestVersion ? null : next)}
          onToggleDiff={onToggleDiff}
          onUndo={onUndo}
          onRestore={onRestore}
        />
      </div>
    </div>
  );
}
