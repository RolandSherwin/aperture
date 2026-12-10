import { useGT } from "./i18n";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import { shortcutFromEvent } from "@aperture/core";

const MODIFIER_KEYS = new Set(["Control", "Alt", "Shift", "Meta"]);

export function ApertureShortcutRecorder({
  label,
  binding,
  onRecord,
}: {
  label: string;
  binding: string;
  onRecord: (binding: string) => void;
}) {
  const gt = useGT();
  const { Button } = useApertureHost().components;
  const [recording, setRecording] = useState(false);
  return (
    <div className="flex items-center justify-between gap-2 text-xs">
      <span className="text-(--aperture-ink-muted)">{label}</span>
      <Button
        type="button"
        size="xs"
        variant="outline"
        aria-label={gt`Rebind ${{ shortcut: label }}`}
        aria-pressed={recording}
        onClick={() => setRecording((value) => !value)}
        onBlur={() => setRecording(false)}
        onKeyDown={(event) => {
          if (!recording || MODIFIER_KEYS.has(event.key) || event.key === "Tab") return;
          event.preventDefault();
          event.stopPropagation();
          setRecording(false);
          if (event.key !== "Escape") onRecord(shortcutFromEvent(event));
        }}
      >
        <kbd className="font-mono">{recording ? gt`Press keys…` : binding}</kbd>
      </Button>
    </div>
  );
}
