import { useEffect } from "react";

import { type ApertureKeyEvent, type ApertureShortcuts, matchesShortcut } from "@aperture/core";


import { isApertureTextField } from "./useApertureRingController";

/** Diff and undo keys, read through the host's key stream so the host's own handlers keep priority. */
export function useApertureTimelineShortcuts({
  enabled,
  shortcuts,
  subscribeKeys,
  onToggleDiff,
  onUndo,
}: {
  enabled: boolean;
  shortcuts: ApertureShortcuts;
  subscribeKeys: (handler: (event: ApertureKeyEvent) => boolean) => () => void;
  onToggleDiff: () => void;
  onUndo: () => void;
}) {
  useEffect(() => {
    if (!enabled) return;
    return subscribeKeys((event) => {
      if (event.defaultPrevented || event.isComposing || isApertureTextField(event.target)) return false;
      const action = matchesShortcut(event, shortcuts.toggleDiff)
        ? onToggleDiff
        : matchesShortcut(event, shortcuts.undoEdit)
          ? onUndo
          : null;
      if (!action) return false;
      event.preventDefault();
      action();
      return true;
    });
  });
}
