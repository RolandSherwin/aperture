import { T, useGT, Var } from "./i18n";
import { XIcon } from "lucide-react";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import { APERTURE_DIRECTION_TOKEN, APERTURE_SELECTION_TOKEN } from "@aperture/core";
import type { AperturePetal, AperturePetalText } from "@aperture/core";

export function AperturePromptEditor({
  petal,
  onRunOnce,
  onSaveDefault,
  onReset,
  onClose,
}: {
  petal: AperturePetal;
  onRunOnce: (text: AperturePetalText) => void;
  onSaveDefault: (text: AperturePetalText) => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const { Button, Input, Textarea } = useApertureHost().components;
  const [label, setLabel] = useState(petal.label);
  const [prompt, setPrompt] = useState(petal.prompt);
  const text = { label: label.trim(), prompt: prompt.trim() };
  const complete = text.label.length > 0 && text.prompt.length > 0;
  return (
    <form
      role="dialog"
      aria-label={gt`Edit ${{ petal: petal.label }} action`}
      className="aperture-glass flex w-64 animate-aperture-bloom flex-col gap-2 rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass-strong) p-3 text-(--aperture-ink) shadow-aperture-card motion-reduce:animate-none"
      onSubmit={(event) => {
        event.preventDefault();
        if (complete) onRunOnce(text);
      }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-(--aperture-ink-muted)">{gt`Edit action`}</span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Close editor`}
          onClick={onClose}
        >
          <XIcon aria-hidden="true" className="size-3.5" />
        </Button>
      </div>
      <Input
        size="sm"
        aria-label={gt`Action label`}
        value={label}
        onChange={(event) => setLabel(event.currentTarget.value)}
      />
      <Textarea
        size="sm"
        rows={4}
        aria-label={gt`Action prompt`}
        value={prompt}
        onChange={(event) => setPrompt(event.currentTarget.value)}
      />
      <p className="text-2xs text-(--aperture-ink-muted)">
        <T>
          <code>
            <Var>{APERTURE_SELECTION_TOKEN}</Var>
          </code>{" "}
          inserts the selected text,{" "}
          <code>
            <Var>{APERTURE_DIRECTION_TOKEN}</Var>
          </code>{" "}
          the Redirect choice.
        </T>
      </p>
      <div className="flex items-center gap-1">
        <Button type="submit" size="xs" disabled={!complete}>
          {gt`Run once`}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          disabled={!complete}
          onClick={() => onSaveDefault(text)}
        >
          {gt`Save default`}
        </Button>
        <Button
          type="button"
          size="xs"
          variant="ghost"
          className="ms-auto"
          disabled={!petal.builtIn || !petal.customized}
          onClick={onReset}
        >
          {gt({ context: "verb, restores the default action" })`Reset`}
        </Button>
      </div>
    </form>
  );
}
