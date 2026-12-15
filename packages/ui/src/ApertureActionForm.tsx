import { useGT } from "./i18n";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import { APERTURE_ICONS } from "./apertureIcons";
import type { ApertureActionDraft } from "@aperture/core";
import {
  APERTURE_ICON_IDS,
  APERTURE_MODE_ROUTES,
  type ApertureIconId,
  type AperturePetalMode,
  type AperturePetalScope,
} from "@aperture/core";

export function ApertureActionForm({
  error,
  onAdd,
  onCancel,
}: {
  error: string | null;
  onAdd: (draft: ApertureActionDraft) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const { Button, Input, Textarea } = useApertureHost().components;
  const [label, setLabel] = useState("");
  const [icon, setIcon] = useState<ApertureIconId>("lightbulb");
  const [shortcut, setShortcut] = useState("");
  const [mode, setMode] = useState<AperturePetalMode>("replace");
  const [scope, setScope] = useState<AperturePetalScope>("selection");
  const [prompt, setPrompt] = useState("");
  const complete = label.trim().length > 0 && prompt.trim().length > 0;
  const modes: ReadonlyArray<readonly [AperturePetalMode, string]> = [
    ["replace", gt({ context: "action mode, rewrites the passage where it is" })`In-place`],
    ["attach", gt({ context: "action mode, adds a card under the passage" })`Inline card`],
    ["sideChat", gt({ context: "action mode, opens a side chat" })`Side chat`],
  ];
  const scopes: ReadonlyArray<readonly [AperturePetalScope, string]> = [
    ["selection", gt({ context: "edit scope, only the selected words" })`Phrase`],
    ["section", gt({ context: "edit scope, the heading and its whole section" })`Section`],
  ];
  return (
    <form
      aria-label={gt`Add action`}
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!complete) return;
        const key = shortcut.trim().toLowerCase();
        onAdd({
          label: label.trim(),
          icon,
          ...(key ? { shortcut: key } : {}),
          // The form offers the three plain presets; other runner and output pairs come in through packs.
          ...APERTURE_MODE_ROUTES[mode],
          scope,
          prompt: prompt.trim(),
        });
      }}
    >
      <div className="flex gap-1">
        <Input
          size="sm"
          aria-label={gt`Action label`}
          placeholder={gt`Label`}
          value={label}
          onChange={(event) => setLabel(event.currentTarget.value)}
        />
        <Input
          size="sm"
          className="w-14"
          maxLength={1}
          aria-label={gt`Action key`}
          placeholder={gt({ context: "placeholder, a single keyboard key" })`Key`}
          value={shortcut}
          onChange={(event) => setShortcut(event.currentTarget.value)}
        />
      </div>
      <div role="radiogroup" aria-label={gt`Action icon`} className="flex flex-wrap gap-0.5">
        {APERTURE_ICON_IDS.map((id) => {
          const Icon = APERTURE_ICONS[id];
          return (
            <Button
              key={id}
              type="button"
              size="icon-xs"
              variant={icon === id ? "default" : "ghost"}
              role="radio"
              aria-checked={icon === id}
              aria-label={id}
              onClick={() => setIcon(id)}
            >
              <Icon aria-hidden="true" />
            </Button>
          );
        })}
      </div>
      <Segmented label={gt`Action mode`} options={modes} value={mode} onChange={setMode} />
      <Segmented label={gt`Action scope`} options={scopes} value={scope} onChange={setScope} />
      <Textarea
        size="sm"
        rows={3}
        aria-label={gt`Action prompt`}
        placeholder={gt`What should the agent do with the selection?`}
        value={prompt}
        onChange={(event) => setPrompt(event.currentTarget.value)}
      />
      {error ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-1">
        <Button type="submit" size="xs" disabled={!complete}>
          {gt({ context: "button, adds the new action to the ring" })`Add`}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onCancel}>
          {gt`Cancel`}
        </Button>
      </div>
    </form>
  );
}

function Segmented<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: ReadonlyArray<readonly [Value, string]>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const { Button } = useApertureHost().components;
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-0.5">
      {options.map(([option, text]) => (
        <Button
          key={option}
          type="button"
          size="xs"
          variant={value === option ? "default" : "ghost"}
          role="radio"
          aria-checked={value === option}
          onClick={() => onChange(option)}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}
