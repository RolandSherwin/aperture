import { type Msg, msg, useGT, useMessages } from "./i18n";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DiffIcon,
  Redo2Icon,
  Undo2Icon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import { APERTURE_NOTE_TURN_ATTR } from "./domHost";
import {
  type ApertureProjectedEffect,
  isAppliedReplace,
} from "@aperture/core";
import { type WordDiffPart, diffWords } from "@aperture/core";

const APERTURE_PROGRESS_LABELS: Readonly<Record<string, string>> = {
  zoomIn: msg("Expanding…"),
  condense: msg("Condensing…"),
  redirect: msg("Redirecting…"),
  custom: msg("Editing…"),
  diagram: msg("Diagramming…"),
  prove: msg("Proving…"),
  research: msg("Researching…"),
};

const APERTURE_DONE_LABELS: Readonly<Record<string, string | Msg>> = {
  zoomIn: msg({ context: "past tense, a passage was expanded in place" })`Expanded`,
  condense: msg({ context: "past tense, a passage was shortened in place" })`Condensed`,
  redirect: msg({ context: "past tense, a passage was rewritten in a new direction" })`Redirected`,
  custom: msg({ context: "past tense, a passage was edited in place" })`Edited`,
  diagram: msg({ context: "past tense, a diagram was added" })`Diagrammed`,
  prove: msg({ context: "past tense, a claim was checked" })`Proved`,
  research: msg({ context: "past tense, a passage was researched" })`Researched`,
};

const classes = (...names: ReadonlyArray<string | false>) => names.filter(Boolean).join(" ");

export const APERTURE_GLASS_PILL =
  "aperture-glass flex w-fit items-center gap-0.5 rounded-full border border-(--aperture-edge) bg-(--aperture-glass) p-0.5 text-(--aperture-ink-muted) text-xs shadow-aperture-rim";

export function ApertureEditStatus({
  effects,
  onDismiss,
}: {
  effects: ReadonlyArray<ApertureProjectedEffect>;
  onDismiss: (id: string) => void;
}) {
  const gt = useGT();
  const progressLabel = useApertureProgressLabel();
  const streaming = effects.findLast(
    (effect) => effect.streaming && !effect.undone && effect.mode === "replace",
  );
  // An edit that ended without a reply leaves the passage as it was and says why, in one line.
  const failed = effects.findLast(
    (effect) => !effect.streaming && !effect.undone && effect.notice && !effect.replyText.trim(),
  );
  if (!streaming && failed) {
    return (
      <div role="status" data-aperture-notice="" className={classes(APERTURE_GLASS_PILL, "max-w-full ps-2.5")}>
        <span className="min-w-0 truncate py-0.5">
          {gt({ context: "an in-place edit did not land; {label} names the action, {reason} says why" })`${failed.label} did not land: ${failed.notice}`}
        </span>
        <button
          type="button"
          aria-label={gt`Dismiss`}
          className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-(--aperture-edge)"
          onClick={() => onDismiss(failed.id)}
        >
          <XIcon aria-hidden="true" className="size-3" />
        </button>
      </div>
    );
  }
  if (!streaming) return null;
  return (
    <div role="status" className={classes(APERTURE_GLASS_PILL, "px-2.5 py-1")}>
      <span
        aria-hidden="true"
        className="size-1.5 rounded-full bg-(--aperture-glow) motion-safe:animate-pulse"
      />
      <span className="ps-1.5">{streaming.notice ?? progressLabel(streaming)}</span>
    </div>
  );
}

/** An edit waiting behind another on the same passage, with the reader's two ways to move it. */
export function ApertureHeldLine({
  edit,
  onSend,
  onCancel,
}: {
  edit: { readonly label: string; readonly waitingOn: string; readonly stuck?: boolean | undefined };
  onSend: () => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const { Button } = useApertureHost().components;
  return (
    <div role="status" data-aperture-held="" className={classes(APERTURE_GLASS_PILL, "max-w-full ps-2.5")}>
      <span className="min-w-0 truncate py-0.5">
        {edit.stuck
          ? gt({ context: "a waiting edit cannot run: the text it quotes was rewritten" })`${edit.label} can't follow ${edit.waitingOn}'s rewrite; select the new text to try again`
          : gt({ context: "an edit waits for another on the same passage; {label} and {other} name the actions" })`${edit.label} waits for ${edit.waitingOn}`}
      </span>
      {edit.stuck ? null : (
        <Button size="xs-pill" variant="ghost" onClick={onSend}>
          {gt({ context: "button, starts a waiting edit right away" })`Send now`}
        </Button>
      )}
      <Button size="xs-pill" variant="ghost-muted" onClick={onCancel}>
        {gt`Cancel`}
      </Button>
    </div>
  );
}

const EXCERPT_LENGTH = 32;

export function apertureExcerpt(text: string): string {
  const flat = text.replace(/\s+/gu, " ").trim();
  return flat.length > EXCERPT_LENGTH ? `${flat.slice(0, EXCERPT_LENGTH - 1).trimEnd()}…` : flat;
}

export function useApertureDoneLabel() {
  const m = useMessages();
  return (effect: Pick<ApertureProjectedEffect, "op" | "label">) => {
    const known = APERTURE_DONE_LABELS[effect.op];
    return known ? m(known) : effect.label;
  };
}

function useApertureProgressLabel() {
  const m = useMessages();
  return (effect: Pick<ApertureProjectedEffect, "op" | "label">) => {
    const known = APERTURE_PROGRESS_LABELS[effect.op];
    return known ? m(known) : `${effect.label}…`;
  };
}

export function ApertureEditBar({
  effects,
  version,
  diffing,
  onVersionChange,
  onToggleDiff,
  onUndo,
  onRestore,
}: {
  effects: ReadonlyArray<ApertureProjectedEffect>;
  version: number;
  diffing: boolean;
  onVersionChange: (version: number) => void;
  onToggleDiff: () => void;
  onUndo: (id: string) => void;
  onRestore: (id: string) => void;
}) {
  const gt = useGT();
  const { Button, Popover } = useApertureHost().components;
  const doneLabel = useApertureDoneLabel();
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const pick = (action: () => void) => {
    setRevisionsOpen(false);
    action();
  };
  const versions = effects.filter(isAppliedReplace);
  const undone = effects.filter((effect) => effect.undone && effect.mode === "replace");
  const lastApplied = versions.findLast((effect) => !effect.streaming);
  const lastUndone = undone.at(-1);
  if (!lastApplied && !lastUndone) return null;
  const count = versions.length;
  const current = versions[version - 1];
  const summary = current
    ? doneLabel(current)
    : count === 0
      ? gt`Edit undone`
      : gt({ context: "the message as first written, before in-place edits" })`Original`;
  return (
    <div className={APERTURE_GLASS_PILL}>
      {count > 0 ? (
        <>
          <Button
            size="icon-xs-pill"
            variant="ghost-muted"
            aria-label={gt`Previous version`}
            disabled={version === 0}
            onClick={() => onVersionChange(version - 1)}
          >
            <ChevronLeftIcon aria-hidden="true" />
          </Button>
          <Popover
            open={revisionsOpen}
            onOpenChange={setRevisionsOpen}
            trigger={<span className="tabular-nums">{`v${version} / ${count}`}</span>}
            triggerTitle={gt`Show all versions`}
            side="top"
            align="start"
            width="sm"
          >
            <nav aria-label={gt`Versions`} className="flex flex-col">
              <RevisionRow
                index={0}
                current={version === 0}
                label={gt({
                  context: "the message as first written, before in-place edits",
                })`Original`}
                onPick={() => pick(() => onVersionChange(0))}
              />
              {versions.map((effect, index) => (
                <RevisionRow
                  key={effect.id}
                  index={index + 1}
                  current={version === index + 1}
                  label={`${doneLabel(effect)} “${apertureExcerpt(effect.citedText)}”`}
                  onPick={() => pick(() => onVersionChange(index + 1))}
                />
              ))}
              {undone.map((effect) => (
                <RevisionRow
                  key={effect.id}
                  index={null}
                  current={false}
                  label={gt`Restore ${{ action: doneLabel(effect) }} “${{ excerpt: apertureExcerpt(effect.citedText) }}”`}
                  onPick={() => pick(() => onRestore(effect.id))}
                />
              ))}
            </nav>
          </Popover>
          <Button
            size="icon-xs-pill"
            variant="ghost-muted"
            aria-label={gt`Next version`}
            disabled={version === count}
            onClick={() => onVersionChange(version + 1)}
          >
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </>
      ) : null}
      <span className="px-2">{summary}</span>
      {count > 0 ? (
        <Button
          size="xs-pill"
          variant="ghost-muted"
          aria-pressed={diffing}
          disabled={version === 0}
          onClick={onToggleDiff}
        >
          <DiffIcon aria-hidden="true" />
          {gt({ context: "button, shows the words this version changed" })`Diff`}
        </Button>
      ) : null}
      {lastApplied ? (
        <Button size="xs-pill" variant="ghost-muted" onClick={() => onUndo(lastApplied.id)}>
          <Undo2Icon aria-hidden="true" />
          {gt({ context: "verb, reverts the latest in-place edit" })`Undo`}
        </Button>
      ) : null}
      {lastUndone ? (
        <Button size="xs-pill" variant="ghost-muted" onClick={() => onRestore(lastUndone.id)}>
          <Redo2Icon aria-hidden="true" />
          {gt({ context: "verb, re-applies an undone in-place edit" })`Redo`}
        </Button>
      ) : null}
    </div>
  );
}

function RevisionRow({
  index,
  current,
  label,
  onPick,
}: {
  index: number | null;
  current: boolean;
  label: string;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={current ? "true" : undefined}
      className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-accent focus-visible:bg-accent aria-current:font-medium aria-current:text-foreground"
      onClick={onPick}
    >
      <span className="w-6 shrink-0 text-muted-foreground tabular-nums">
        {index === null ? <Redo2Icon aria-hidden="true" className="size-3" /> : `v${index}`}
      </span>
      <span className="truncate">{label}</span>
    </button>
  );
}

export function ApertureWordDiff({ before, after }: { before: string; after: string }) {
  const parts: Array<WordDiffPart & { readonly offset: number }> = [];
  let offset = 0;
  for (const part of diffWords(before, after)) {
    parts.push({ ...part, offset });
    offset += part.text.length;
  }
  return (
    <p className="text-sm/relaxed whitespace-pre-wrap" data-aperture-diff="">
      {parts.map((part) =>
        part.kind === "same" ? (
          part.text
        ) : part.kind === "add" ? (
          <ins key={part.offset} className="rounded-sm bg-(--aperture-diff-add) no-underline">
            {part.text}
          </ins>
        ) : (
          <del key={part.offset} className="text-muted-foreground decoration-muted-foreground/60">
            {part.text}
          </del>
        ),
      )}
    </p>
  );
}

export function ApertureAttachedCard({
  effect,
  onDismiss,
}: {
  effect: ApertureProjectedEffect;
  onDismiss: (id: string) => void;
}) {
  const gt = useGT();
  const progressLabel = useApertureProgressLabel();
  const { Button, Markdown } = useApertureHost().components;
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section
      data-aperture-note=""
      // A finished note is a passage of its own: a selection in it edits it in place.
      {...(effect.replyId && !effect.streaming ? { [APERTURE_NOTE_TURN_ATTR]: effect.replyId } : {})}
      aria-label={effect.label}
      className="aperture-glass rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass) text-foreground shadow-aperture-card"
    >
      <header data-aperture-chrome="" className="flex items-center gap-1 py-1 ps-3 pe-1 text-(--aperture-ink-muted) text-xs">
        <span className="font-medium text-(--aperture-ink)">{effect.label}</span>
        {effect.streaming ? (
          <span role="status" className="motion-safe:animate-pulse">
            {progressLabel(effect)}
          </span>
        ) : null}
        <span className="flex-1" />
        <Button
          size="icon-xs-pill"
          variant="ghost-muted"
          aria-expanded={!collapsed}
          aria-label={collapsed ? gt`Expand note` : gt`Collapse note`}
          onClick={() => setCollapsed((value) => !value)}
        >
          <ChevronDownIcon
            aria-hidden="true"
            className={classes("transition-transform", collapsed && "-rotate-90")}
          />
        </Button>
        <Button
          size="icon-xs-pill"
          variant="ghost-muted"
          aria-label={gt`Dismiss note`}
          onClick={() => onDismiss(effect.id)}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </header>
      {collapsed ? null : (
        <div className="min-w-0 px-3 pb-2">
          <Markdown
            text={effect.replyText}
            streaming={effect.streaming}
            streamId={effect.replyId ?? effect.id}
          />
        </div>
      )}
    </section>
  );
}
