import { part, plural, useGT } from "./i18n";
import { Undo2Icon, HistoryIcon } from "lucide-react";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import {
  APERTURE_GLASS_PILL,
  apertureExcerpt,
  useApertureDoneLabel,
} from "./ApertureMessageEffects";
import type { ApertureProjectedEffect } from "@aperture/core";

export function ApertureSteerSpine({
  steers,
  onJump,
  onUndo,
}: {
  steers: ReadonlyArray<ApertureProjectedEffect>;
  onJump: (steer: ApertureProjectedEffect) => void;
  onUndo: (id: string) => void;
}) {
  const gt = useGT();
  const { Button, Popover } = useApertureHost().components;
  const doneLabel = useApertureDoneLabel();
  const [open, setOpen] = useState(false);
  const count = steers.length;
  if (count === 0) return null;
  return (
    <div className={APERTURE_GLASS_PILL}>
      <Popover
        open={open}
        onOpenChange={setOpen}
        trigger={
          <>
            <HistoryIcon aria-hidden="true" />
            {gt`${plural({ count }, { one: part`${{ count }} edit`, other: part`${{ count }} edits` })}`}
          </>
        }
        side="bottom"
        align="end"
        width="md"
      >
        <ol aria-label={gt`Edits in this thread`} className="flex flex-col">
          {steers.map((steer) => (
            <li key={steer.id} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 text-start text-xs outline-none hover:bg-accent focus-visible:bg-accent"
                onClick={() => {
                  setOpen(false);
                  onJump(steer);
                }}
              >
                <span className="shrink-0 rounded-full border border-(--aperture-edge) px-1.5 py-px font-medium">
                  {doneLabel(steer)}
                </span>
                <span className="truncate text-muted-foreground">
                  “{apertureExcerpt(steer.citedText)}”
                </span>
              </button>
              <Button
                size="icon-xs-pill"
                variant="ghost-muted"
                aria-label={gt`Undo ${{ action: doneLabel(steer) }} “${{ excerpt: apertureExcerpt(steer.citedText) }}”`}
                onClick={() => onUndo(steer.id)}
              >
                <Undo2Icon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      </Popover>
    </div>
  );
}

const STEER_PULSE_MS = 1400;

export function pulseApertureMessage(root: unknown, messageId: string) {
  if (!(root instanceof HTMLElement)) return;
  const message = root.querySelector<HTMLElement>(
    `[data-aperture-message="${CSS.escape(messageId)}"]`,
  );
  if (!message) return;
  const glow = getComputedStyle(message).getPropertyValue("--aperture-glow").trim();
  message.animate(
    [
      { boxShadow: `0 0 0 2px ${glow}`, backgroundColor: glow },
      { boxShadow: "0 0 0 2px transparent", backgroundColor: "transparent" },
    ],
    { duration: STEER_PULSE_MS, easing: "ease-out" },
  );
}
