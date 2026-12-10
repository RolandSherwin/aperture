import { part, plural, useGT } from "./i18n";
import { XIcon } from "lucide-react";

import { useApertureHost } from "./ApertureHost";
import { apertureExcerpt } from "./ApertureMessageEffects";
import type { ApertureQueuedEdit } from "@aperture/core";

export function ApertureQueueTray({
  edits,
  onRemove,
  onClear,
  onSendAll,
}: {
  edits: ReadonlyArray<ApertureQueuedEdit>;
  onRemove: (id: string) => void;
  onClear: () => void;
  onSendAll: () => void;
}) {
  const gt = useGT();
  const { Button } = useApertureHost().components;
  const count = edits.length;
  return (
    <div
      role="region"
      aria-label={gt`Queued edits`}
      className="aperture-glass flex min-w-0 animate-aperture-chip items-center gap-1.5 rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass) p-1 text-xs text-(--aperture-ink) shadow-aperture-rim motion-reduce:animate-none"
    >
      <span className="shrink-0 ps-2 font-medium whitespace-nowrap text-(--aperture-ink-muted)">
        {gt`${plural(
          { count },
          {
            one: part`${{ count }} queued edit`,
            other: part`${{ count }} queued edits`,
          },
        )}`}
      </span>
      <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
        {edits.map((edit) => (
          <li
            key={edit.id}
            className="flex h-6 max-w-56 shrink-0 items-center gap-1 rounded-full border border-(--aperture-option-edge) bg-(--aperture-option) ps-2.5 pe-0.5 whitespace-nowrap shadow-aperture-chip"
          >
            <span className="min-w-0 truncate">
              {edit.direction ? `${edit.label} → ${edit.direction}` : edit.label}{" "}
              <span className="text-(--aperture-ink-muted)">
                “{apertureExcerpt(edit.citedText)}”
              </span>
            </span>
            <button
              type="button"
              aria-label={gt`Remove ${{ action: edit.label }} edit`}
              className="flex size-5 shrink-0 items-center justify-center rounded-full text-(--aperture-ink-muted) outline-none hover:bg-(--aperture-active) hover:text-(--aperture-active-ink) focus-visible:bg-(--aperture-active)"
              onClick={() => onRemove(edit.id)}
            >
              <XIcon aria-hidden="true" className="size-3" />
            </button>
          </li>
        ))}
      </ul>
      <Button size="xs-pill" variant="ghost-muted" onClick={onClear}>
        {gt({ context: "button, discards every queued edit" })`Clear`}
      </Button>
      <Button size="xs-pill" variant="default" onClick={onSendAll}>
        {gt({ context: "button, sends every queued edit in one message" })`Send all`}
      </Button>
    </div>
  );
}
