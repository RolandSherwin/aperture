import { useGT } from "./i18n";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";
import { useApertureRefusalCopy } from "./apertureRefusalCopy";
import {
  type ApertureCustomAction,
  type ApertureRingConfig,
  parseApertureActionPack,
} from "@aperture/core";

export function ApertureActionImport({
  config,
  onKeepFocus,
  onConfirm,
  onCancel,
}: {
  config: ApertureRingConfig;
  onKeepFocus?: () => void;
  onConfirm: (actions: ReadonlyArray<ApertureCustomAction>) => void;
  onCancel: () => void;
}) {
  const gt = useGT();
  const refusal = useApertureRefusalCopy();
  const { Button, Textarea } = useApertureHost().components;
  const [json, setJson] = useState("");
  const [preview, setPreview] = useState<ReadonlyArray<ApertureCustomAction> | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (preview) {
    return (
      <section aria-label={gt`Import preview`} className="flex flex-col gap-2">
        <p className="text-2xs text-(--aperture-ink-muted)">
          {gt`Read every prompt before importing. Imported actions get no keyboard keys.`}
        </p>
        <ol
          aria-label={gt`Actions to import`}
          className="flex max-h-56 flex-col gap-2 overflow-y-auto"
        >
          {preview.map((action) => (
            <li key={action.id} className="rounded-lg border border-(--aperture-edge) p-2 text-xs">
              <span className="font-medium">{action.label}</span>
              <pre className="mt-1 font-sans text-2xs whitespace-pre-wrap break-words text-(--aperture-ink-muted)">
                {action.prompt}
              </pre>
            </li>
          ))}
        </ol>
        <div className="flex gap-1">
          <Button type="button" size="xs" onClick={() => onConfirm(preview)}>
            {gt`Confirm import`}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => {
              onKeepFocus?.();
              setPreview(null);
            }}
          >
            {gt({ context: "button, returns to the pasted JSON" })`Back`}
          </Button>
        </div>
      </section>
    );
  }

  return (
    <form
      aria-label={gt`Import actions`}
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        const parsed = parseApertureActionPack(json, config);
        if (parsed.ok) {
          onKeepFocus?.();
          setError(null);
          setPreview(parsed.actions);
        } else {
          setError(refusal(parsed.reason));
        }
      }}
    >
      <Textarea
        size="sm"
        rows={4}
        aria-label={gt`Action pack JSON`}
        placeholder={gt`Paste an exported action pack`}
        value={json}
        onChange={(event) => setJson(event.currentTarget.value)}
      />
      {error ? (
        <p role="alert" className="text-2xs text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex gap-1">
        <Button type="submit" size="xs" disabled={!json.trim()}>
          {gt`Preview import`}
        </Button>
        <Button type="button" size="xs" variant="ghost" onClick={onCancel}>
          {gt`Cancel`}
        </Button>
      </div>
    </form>
  );
}
