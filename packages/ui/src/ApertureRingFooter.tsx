import { useGT } from "./i18n";
import {
  EllipsisIcon,
  ListPlusIcon,
  MessagesSquareIcon,
  QuoteIcon,
  Settings2Icon,
  Volume2Icon,
} from "lucide-react";

import { useApertureHost } from "./ApertureHost";

export function ApertureRingFooter({
  tooLong,
  onCite,
  onAskInSideChat,
  queue,
  onReadFromHere,
  onMore,
  onCustomize,
}: {
  tooLong: boolean;
  onCite?: (() => void) | undefined;
  onAskInSideChat?: (() => void) | undefined;
  queue?: { on: boolean; locked: boolean; onToggle: () => void } | undefined;
  onReadFromHere?: (() => void) | undefined;
  onMore?: (() => void) | undefined;
  onCustomize?: (() => void) | undefined;
}) {
  const gt = useGT();
  const { Button } = useApertureHost().components;
  return (
    <div
      role="group"
      aria-label={gt`Selection actions`}
      className="aperture-glass pointer-events-auto flex items-center gap-0.5 rounded-full border border-(--aperture-edge) bg-(--aperture-glass) p-0.5 shadow-aperture-rim"
    >
      {onCite ? (
        <Button
          size="xs-pill"
          variant="ghost"
          disabled={tooLong}
          aria-label={tooLong ? gt`Selection is too long to cite` : gt`Cite selection in composer`}
          onClick={onCite}
        >
          <QuoteIcon aria-hidden="true" />
          {tooLong
            ? gt`Shorten selection`
            : gt({ context: "verb, button that quotes the selected text" })`Cite`}
        </Button>
      ) : null}
      {onAskInSideChat ? (
        <Button size="xs-pill" variant="ghost" disabled={tooLong} onClick={onAskInSideChat}>
          <MessagesSquareIcon aria-hidden="true" />
          {gt`Ask in side chat`}
        </Button>
      ) : null}
      {queue ? (
        <Button
          size="xs-pill"
          variant="ghost-muted"
          disabled={tooLong || queue.locked}
          aria-pressed={queue.on}
          data-pressed={queue.on ? "" : undefined}
          title={
            queue.locked
              ? gt`Edits keep queueing until you send or clear them`
              : gt`Queue edits to send together (or Shift+click an action)`
          }
          onClick={queue.onToggle}
        >
          <ListPlusIcon aria-hidden="true" />
          {gt({ context: "toggle, collects edits to send together in one turn" })`Queue`}
        </Button>
      ) : null}
      {onReadFromHere ? (
        <Button size="xs-pill" variant="ghost" onClick={onReadFromHere}>
          <Volume2Icon aria-hidden="true" />
          {gt`Read from here`}
        </Button>
      ) : null}
      {onMore ? (
        <Button size="xs-pill" variant="ghost" disabled={tooLong} onClick={onMore}>
          <EllipsisIcon aria-hidden="true" />
          {gt({ context: "button, shows actions that do not fit on the ring" })`More`}
        </Button>
      ) : null}
      {onCustomize ? (
        <Button
          size="icon-xs-pill"
          variant="ghost"
          aria-label={gt`Customize actions`}
          onClick={onCustomize}
        >
          <Settings2Icon aria-hidden="true" />
        </Button>
      ) : null}
    </div>
  );
}

/**
 * One quiet line under the footer that says what the ring hides: how to collect several edits, and
 * that the way the ring opens is set behind the settings button.
 */
export function ApertureRingHint({ queueing }: { queueing: boolean }) {
  const gt = useGT();
  return (
    <p
      data-aperture-ring-hint=""
      className="pointer-events-none flex items-center gap-1 whitespace-nowrap text-[11px] text-(--aperture-ink-muted)"
    >
      {queueing
        ? gt`Pick more actions, then send them together`
        : gt`Shift+click to queue several`}
      <span aria-hidden="true">·</span>
      <Settings2Icon aria-hidden="true" className="size-3" />
      {gt({ context: "where the ring's settings live: how it opens, and its look" })`trigger and skin`}
    </p>
  );
}
