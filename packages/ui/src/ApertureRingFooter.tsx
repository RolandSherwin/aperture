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
  /** `count` edits already wait to be sent; while any do, the queue stays on. */
  queue?: { on: boolean; count: number; onToggle: () => void } | undefined;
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
      data-aperture-ring-footer=""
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
          disabled={tooLong}
          aria-pressed={queue.on}
          data-pressed={queue.on ? "" : undefined}
          {...(queue.count > 0
            ? { "aria-label": gt`Queue on, ${{ count: queue.count }} queued: edits keep queueing until you send or clear them` }
            : {})}
          title={
            queue.count > 0
              ? gt`Edits keep queueing until you send or clear them`
              : gt`Queue edits to send together (or Shift+click an action). How the ring opens and its look live behind the settings button.`
          }
          onClick={queue.onToggle}
        >
          <ListPlusIcon aria-hidden="true" />
          {gt({ context: "toggle, collects edits to send together in one turn" })`Queue`}
          {queue.count > 0 ? (
            <span data-aperture-queue-count="" className="tabular-nums">
              {queue.count}
            </span>
          ) : null}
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
