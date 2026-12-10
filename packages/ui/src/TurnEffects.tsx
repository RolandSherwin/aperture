import {
  type ApertureProjectedEffect,
  apertureReplacements,
  apertureVersionSnapshots,
  buildAnchoredMarkdownSegments,
  type ApertureMarkdownSegment,
  streamingApertureEffect,
} from "@aperture/core";
import { Fragment, useState } from "react";

import { useApertureHost } from "./ApertureHost";
import {
  ApertureAttachedCard,
  ApertureEditBar,
  ApertureEditStatus,
  ApertureWordDiff,
} from "./ApertureMessageEffects";
import { ApertureQueuedBadge } from "./ApertureQueuedBadge";

const noteIdBefore = (segments: ReadonlyArray<ApertureMarkdownSegment>, index: number) => {
  const previous = segments[index - 1];
  return previous?.kind === "attach" ? previous.effect.id : "start";
};

/**
 * One assistant turn, rendered in place: the original text with every applied edit spliced in,
 * a version switcher, a word diff, and attached notes anchored under the passage they cite.
 */
export function TurnEffects({
  turnId,
  originalText,
  streaming,
  effects,
  diffing,
  queuedCount,
  onToggleDiff,
  onUndo,
  onRestore,
}: {
  turnId: string;
  originalText: string;
  streaming: boolean;
  effects: ReadonlyArray<ApertureProjectedEffect>;
  diffing: boolean;
  queuedCount: number;
  onToggleDiff: () => void;
  onUndo: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const { Markdown } = useApertureHost().components;
  const [viewedVersion, setViewedVersion] = useState<number | null>(null);
  const morphing = streamingApertureEffect(effects)?.mode === "replace";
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
    <ApertureAttachedCard key={effect.id} effect={effect} onDismiss={onUndo} />
  );
  return (
    <div
      className="relative min-w-0 rounded-xl px-1 py-0.5 text-foreground"
      data-aperture-message={turnId}
      data-aperture-morphing={morphing ? "true" : undefined}
    >
      {queuedCount > 0 ? (
        <div className="absolute end-1 top-0.5">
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
      <div className="mt-2 flex flex-col gap-2">
        {diffBase !== undefined ? attached.map(note) : null}
        <ApertureEditStatus effects={effects} />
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
