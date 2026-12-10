import { useGT } from "./i18n";

import type { ApertureConfigRefusal } from "@aperture/core";

export function useApertureRefusalCopy() {
  const gt = useGT();
  const copy: Readonly<Record<ApertureConfigRefusal | "notJson" | "invalidPack", string>> = {
    invalidShortcut: gt`Use a single letter or digit for an action key.`,
    reservedShortcut: gt`Keys 1–8 pick ring slots; choose another key.`,
    duplicateShortcut: gt`That key is already bound to another action or shortcut.`,
    invalidAction: gt`Give the action a label and a prompt under 2,000 characters.`,
    notJson: gt`That is not valid JSON.`,
    invalidPack: gt`That is not an Aperture action pack (1–16 actions, prompts under 2,000 characters).`,
  };
  return (reason: keyof typeof copy) => copy[reason];
}
