import { useGT, useMessages } from "./i18n";
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
import { useRef, useState } from "react";

import { ApertureActionForm } from "./ApertureActionForm";
import { ApertureActionImport } from "./ApertureActionImport";
import { useApertureHost } from "./ApertureHost";
import { copyApertureTrail, useApertureBuild, useApertureWhyLineSetting } from "./ApertureTrail";
import { ApertureShortcutRecorder } from "./ApertureShortcutRecorder";
import { APERTURE_ICONS } from "./apertureIcons";
import { useApertureRefusalCopy } from "./apertureRefusalCopy";
import { APERTURE_SKINS } from "./skins/registry";
import type { ApertureSkinId } from "@aperture/core";
import {
  type ApertureConfigResult,
  addApertureAction,
  deleteApertureAction,
  exportApertureActionPack,
  importApertureActions,
  moveApertureAction,
  rebindApertureShortcut,
} from "@aperture/core";
import { APERTURE_RING_TRIGGERS, type ApertureRingTrigger, type ApertureShortcuts } from "@aperture/core";
import type { useApertureRingConfig } from "./useApertureStorage";

type Mode = "list" | "add" | "import";
type RebindableShortcut = Exclude<keyof ApertureShortcuts, "trigger">;

export function ApertureActionManager({
  ring,
  selectedSkinId,
  onSelectSkin,
  onClose,
}: {
  ring: ReturnType<typeof useApertureRingConfig>;
  selectedSkinId: ApertureSkinId;
  onSelectSkin: (id: ApertureSkinId) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const refusal = useApertureRefusalCopy();
  const { components, storage } = useApertureHost();
  const { Button } = components;
  const build = useApertureBuild();
  const whyLine = useApertureWhyLineSetting(storage);
  const [trailCopied, setTrailCopied] = useState(false);
  const dialogRef = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode>("list");
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const { config, petals } = ring;
  const keepFocus = () => dialogRef.current?.focus({ preventScroll: true });

  const apply = (result: ApertureConfigResult) => {
    if (!result.ok) {
      setError(refusal(result.reason));
      return false;
    }
    setError(null);
    ring.replace(result.config);
    return true;
  };
  const triggerNames: Readonly<Record<ApertureRingTrigger, string>> = {
    handle: gt({ context: "how the ring opens: a small handle at the end of the selection" })`Handle`,
    auto: gt({ context: "how the ring opens: by itself after a pause" })`Auto`,
    key: gt({ context: "how the ring opens: only when its key is pressed" })`Key`,
  };
  const shortcutRows: ReadonlyArray<readonly [RebindableShortcut, string]> = [
    ["openRing", gt`Open the ring`],
    ["editActivePetal", gt`Edit hovered action`],
    ["toggleDiff", gt`Toggle diff`],
    ["undoEdit", gt`Undo last edit`],
  ];

  return (
    <section
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-label={gt`Customize actions`}
      className="aperture-glass flex w-72 animate-aperture-bloom flex-col gap-3 rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass-strong) p-3 text-(--aperture-ink) shadow-aperture-card outline-none motion-reduce:animate-none"
    >
      <header className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-(--aperture-ink-muted)">{gt`Actions`}</span>
        <Button
          type="button"
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Close actions`}
          onClick={onClose}
        >
          <XIcon aria-hidden="true" />
        </Button>
      </header>
      <div className="flex flex-col gap-1 text-xs">
        <span className="text-(--aperture-ink-muted)">{gt`Skin`}</span>
        {/* However many skins there are, they sit in even columns inside the panel. */}
        <div role="radiogroup" aria-label={gt`Ring skin`} className="grid grid-cols-3 gap-0.5">
        {APERTURE_SKINS.map((skin) => (
          <Button
            key={skin.id}
            type="button"
            size="xs"
            variant={selectedSkinId === skin.id ? "default" : "ghost"}
            role="radio"
            aria-checked={selectedSkinId === skin.id}
            title={m(skin.summary)}
            className="w-full min-w-0 justify-center truncate"
            onClick={() => {
              onSelectSkin(skin.id);
              if (!dialogRef.current?.contains(document.activeElement)) keepFocus();
            }}
          >
            {m(skin.name)}
          </Button>
        ))}
        </div>
      </div>
      {mode === "add" ? (
        <ApertureActionForm
          error={error}
          onAdd={(draft) => {
            if (apply(addApertureAction(config, draft))) {
              keepFocus();
              setMode("list");
            }
          }}
          onCancel={() => {
            keepFocus();
            setError(null);
            setMode("list");
          }}
        />
      ) : mode === "import" ? (
        <ApertureActionImport
          config={config}
          onKeepFocus={keepFocus}
          onConfirm={(actions) => {
            keepFocus();
            ring.replace(importApertureActions(config, actions));
            setMode("list");
          }}
          onCancel={() => {
            keepFocus();
            setMode("list");
          }}
        />
      ) : (
        <>
          <ol aria-label={gt`Ring actions`} className="m-0 flex max-h-48 list-none flex-col overflow-y-auto p-0">
            {petals.map((petal, index) => {
              const Icon = APERTURE_ICONS[petal.icon];
              return (
                <li key={petal.id} className="flex items-center gap-1 py-0.5 text-xs">
                  <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  <span className="min-w-0 flex-1 truncate">{petal.label}</span>
                  {petal.shortcut ? (
                    <kbd className="font-mono text-2xs text-(--aperture-ink-muted)">
                      {petal.shortcut}
                    </kbd>
                  ) : null}
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Move ${{ action: petal.label }} up`}
                    disabled={index === 0}
                    onClick={() => ring.replace(moveApertureAction(config, petal.id, -1))}
                  >
                    <ArrowUpIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Move ${{ action: petal.label }} down`}
                    disabled={index === petals.length - 1}
                    onClick={() => ring.replace(moveApertureAction(config, petal.id, 1))}
                  >
                    <ArrowDownIcon aria-hidden="true" />
                  </Button>
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="ghost"
                    aria-label={gt`Delete ${{ action: petal.label }}`}
                    disabled={petal.builtIn}
                    onClick={() => ring.replace(deleteApertureAction(config, petal.id))}
                  >
                    <Trash2Icon aria-hidden="true" />
                  </Button>
                </li>
              );
            })}
          </ol>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => {
              setError(null);
              setMode("add");
            }}
          >
            <PlusIcon aria-hidden="true" />
            {gt`Add action`}
          </Button>
          <div className="flex flex-col gap-1">
            <div
              role="radiogroup"
              aria-label={gt`Ring opens with`}
              className="flex items-center gap-0.5 text-xs"
              data-aperture-trigger={config.shortcuts.trigger}
            >
              <span className="me-auto text-(--aperture-ink-muted)">{gt`Ring opens with`}</span>
              {APERTURE_RING_TRIGGERS.map((trigger) => (
                <Button
                  key={trigger}
                  type="button"
                  size="xs"
                  variant={config.shortcuts.trigger === trigger ? "default" : "ghost"}
                  role="radio"
                  aria-checked={config.shortcuts.trigger === trigger}
                  data-aperture-trigger-option={trigger}
                  onClick={() => ring.replace({ ...config, shortcuts: { ...config.shortcuts, trigger } })}
                >
                  {triggerNames[trigger]}
                </Button>
              ))}
            </div>
            {shortcutRows.map(([name, label]) => (
              <ApertureShortcutRecorder
                key={name}
                label={label}
                binding={config.shortcuts[name]}
                onRecord={(binding) => apply(rebindApertureShortcut(config, name, binding))}
              />
            ))}
            {error ? (
              <p role="alert" className="text-2xs text-destructive">
                {error}
              </p>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-1">
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => {
                void navigator.clipboard
                  .writeText(exportApertureActionPack(config, ring.translate))
                  .then(
                    () => setCopied(true),
                    (cause: unknown) =>
                      console.warn("[aperture] Could not copy the action pack.", cause),
                  );
              }}
            >
              {copied ? gt`Copied JSON` : gt`Export JSON`}
            </Button>
            <Button type="button" size="xs" variant="ghost" onClick={() => setMode("import")}>
              {gt`Import JSON`}
            </Button>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="ms-auto"
              onClick={() => {
                setError(null);
                ring.resetAll();
              }}
            >
              {gt`Reset all`}
            </Button>
          </div>
          <div className="flex flex-col gap-1 border-t border-(--aperture-edge) pt-2 text-xs" data-aperture-diagnostics="">
            <label className="flex cursor-pointer items-center gap-2 text-(--aperture-ink-muted)">
              <input
                type="checkbox"
                checked={whyLine.on}
                onChange={(event) => whyLine.set(event.currentTarget.checked)}
                data-aperture-why-setting=""
              />
              {gt`Say why when the ring doesn't open`}
            </label>
            <div className="flex items-center gap-1">
              <span className="me-auto text-(--aperture-ink-muted)" data-aperture-build="">
                {gt({ context: "{build} is the commit this copy of Aperture was built from" })`Build ${{ build }}`}
              </span>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                data-aperture-copy-trail=""
                onClick={() => void copyApertureTrail(build, storage).then(setTrailCopied)}
              >
                {trailCopied ? gt`Copied` : gt`Copy what happened`}
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
