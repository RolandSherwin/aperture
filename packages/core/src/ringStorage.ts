import { DEFAULT_APERTURE_PETALS, DEFAULT_APERTURE_SHORTCUTS } from "./defaultPetals.ts";
import { isSingleKeyShortcut, normalizeShortcut } from "./shortcuts.ts";
import {
  APERTURE_DEFAULT_SKIN_ID,
  APERTURE_RING_TRIGGERS,
  APERTURE_DEFAULT_ROUTE,
  APERTURE_ICON_IDS,
  APERTURE_MODE_ROUTES,
  APERTURE_OUTPUTS,
  APERTURE_PETAL_MODES,
  APERTURE_PETAL_SCOPES,
  APERTURE_RUNNERS,
  apertureModeOf,
  type ApertureIconId,
  type ApertureOutput,
  type AperturePetal,
  type AperturePetalScope,
  type ApertureRoute,
  type ApertureRunner,
  type AperturePetalText,
  type ApertureShortcuts,
} from "./types.ts";

export const APERTURE_RING_CONFIG_KEY = "aperture:ring-config:v2";
export const APERTURE_RING_CONFIG_V1_KEY = "aperture:ring-config:v1";
export const APERTURE_ACTION_PACK_FORMAT = "aperture:action-pack:v1";
export const APERTURE_IMPORT_ACTION_LIMIT = 16;
export const APERTURE_PROMPT_MAX_LENGTH = 2000;
const LABEL_MAX_LENGTH = 40;
const ACTION_ID_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/u;
const SLOT_DIGITS = /^[1-8]$/u;

type Obj = Readonly<Record<string, unknown>>;
const isObj = (value: unknown): value is Obj =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const oneOf = <T extends string>(values: ReadonlyArray<T>, value: unknown): value is T =>
  typeof value === "string" && (values as ReadonlyArray<string>).includes(value);
const lengthIn = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length >= 1 && value.length <= max;

export interface ApertureCustomAction {
  readonly kind: "custom";
  readonly id: string;
  readonly label: string;
  readonly icon: ApertureIconId;
  readonly shortcut?: string | undefined;
  readonly runner: ApertureRunner;
  readonly output: ApertureOutput;
  readonly scope: AperturePetalScope;
  readonly prompt: string;
}

interface ApertureBuiltInAction {
  readonly kind: "builtIn";
  readonly id: string;
  readonly label?: string | undefined;
  readonly prompt?: string | undefined;
}

export interface ApertureRingConfig {
  readonly version: 2;
  readonly actions: ReadonlyArray<ApertureBuiltInAction | ApertureCustomAction>;
  readonly shortcuts: ApertureShortcuts;
  readonly skin: string;
}
type StoredAction = ApertureRingConfig["actions"][number];

export interface ApertureRingConfigV1 {
  readonly petals: Readonly<Record<string, { readonly label: string; readonly prompt: string }>>;
}

const isOptionalString = (value: unknown) => value === undefined || typeof value === "string";

/**
 * Reads where an action runs and lands. `runner` and `output` win field by field, a legacy `mode`
 * fills what they leave, and a value only a newer build knows falls back to that field's default
 * instead of discarding the whole config. A `mode` outside the legacy three is refused: that list is closed.
 */
function asRoute(value: Obj): ApertureRoute | null {
  const { mode, runner, output } = value;
  if (mode !== undefined && !oneOf(APERTURE_PETAL_MODES, mode)) return null;
  const base = mode === undefined ? APERTURE_DEFAULT_ROUTE : APERTURE_MODE_ROUTES[mode];
  return {
    runner: oneOf(APERTURE_RUNNERS, runner) ? runner : base.runner,
    output: oneOf(APERTURE_OUTPUTS, output) ? output : base.output,
  };
}

function asCustomAction(value: unknown): ApertureCustomAction | null {
  if (!isObj(value) || value["kind"] !== "custom") return null;
  const { id, label, icon, shortcut, scope, prompt } = value;
  if (typeof id !== "string" || !ACTION_ID_PATTERN.test(id)) return null;
  if (!lengthIn(label, LABEL_MAX_LENGTH) || !lengthIn(prompt, APERTURE_PROMPT_MAX_LENGTH)) {
    return null;
  }
  const route = asRoute(value);
  if (!oneOf(APERTURE_ICON_IDS, icon) || !route) return null;
  if (!oneOf(APERTURE_PETAL_SCOPES, scope) || !isOptionalString(shortcut)) return null;
  return { kind: "custom", id, label, icon, ...route, scope, prompt, ...(shortcut ? { shortcut } : {}) };
}

function asBuiltInAction(value: unknown): ApertureBuiltInAction | null {
  if (!isObj(value) || value["kind"] !== "builtIn" || typeof value["id"] !== "string") return null;
  const { id, label, prompt } = value;
  if (!isOptionalString(label) || !isOptionalString(prompt)) return null;
  return {
    kind: "builtIn",
    id,
    ...(label !== undefined ? { label: label as string } : {}),
    ...(prompt !== undefined ? { prompt: prompt as string } : {}),
  };
}

function asShortcuts(value: unknown): ApertureShortcuts | null {
  if (!isObj(value)) return null;
  const { trigger, openRing, editActivePetal, toggleDiff, undoEdit } = value;
  if (
    typeof editActivePetal !== "string" ||
    typeof toggleDiff !== "string" ||
    typeof undoEdit !== "string"
  ) {
    return null;
  }
  // A config saved before the trigger existed keeps its actions and skin and takes the defaults.
  return {
    trigger: oneOf(APERTURE_RING_TRIGGERS, trigger) ? trigger : DEFAULT_APERTURE_SHORTCUTS.trigger,
    openRing: typeof openRing === "string" ? openRing : DEFAULT_APERTURE_SHORTCUTS.openRing,
    editActivePetal,
    toggleDiff,
    undoEdit,
  };
}

/** Decodes a saved v2 config; a missing skin reads as the default, an unknown skin is kept. */
export function decodeApertureRingConfig(raw: unknown): ApertureRingConfig | null {
  if (!isObj(raw) || raw["version"] !== 2 || !Array.isArray(raw["actions"])) return null;
  const shortcuts = asShortcuts(raw["shortcuts"]);
  const skin = raw["skin"] === undefined ? APERTURE_DEFAULT_SKIN_ID : raw["skin"];
  if (!shortcuts || typeof skin !== "string") return null;
  const actions: StoredAction[] = [];
  for (const entry of raw["actions"]) {
    const action = asCustomAction(entry) ?? asBuiltInAction(entry);
    if (!action) return null;
    actions.push(action);
  }
  return { version: 2, actions, shortcuts, skin };
}

export function decodeApertureRingConfigV1(raw: unknown): ApertureRingConfigV1 | null {
  if (!isObj(raw) || !isObj(raw["petals"])) return null;
  const petals: Record<string, { label: string; prompt: string }> = {};
  for (const [id, entry] of Object.entries(raw["petals"])) {
    if (!isObj(entry) || typeof entry["label"] !== "string" || typeof entry["prompt"] !== "string") {
      return null;
    }
    petals[id] = { label: entry["label"], prompt: entry["prompt"] };
  }
  return { petals };
}

const builtInDefaults = new Map(DEFAULT_APERTURE_PETALS.map((petal) => [petal.id, petal]));

export const DEFAULT_APERTURE_RING_CONFIG: ApertureRingConfig = {
  version: 2,
  actions: DEFAULT_APERTURE_PETALS.map((petal) => ({ kind: "builtIn", id: petal.id })),
  shortcuts: DEFAULT_APERTURE_SHORTCUTS,
  skin: APERTURE_DEFAULT_SKIN_ID,
};

export function migrateApertureRingConfigV1(v1: ApertureRingConfigV1): ApertureRingConfig {
  return {
    ...DEFAULT_APERTURE_RING_CONFIG,
    actions: DEFAULT_APERTURE_PETALS.map((petal) => {
      const saved = v1.petals[petal.id];
      return saved
        ? { kind: "builtIn", id: petal.id, label: saved.label, prompt: saved.prompt }
        : { kind: "builtIn", id: petal.id };
    }),
  };
}

/** Where the Ring config in force came from: what was saved, a v1 save migrated, nothing saved, or a save this build refused. */
export type ApertureRingConfigSource = "saved" | "migrated" | "default" | "rejected";

const parseJson = (raw: string | null): unknown => {
  if (raw === null) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

/** The one loader for saved Ring config: what the overlay runs, and where it came from. */
export function loadApertureRingConfig(raw: string | null, rawV1: string | null): { readonly config: ApertureRingConfig; readonly source: ApertureRingConfigSource } {
  const v2 = decodeApertureRingConfig(parseJson(raw));
  if (v2) return { config: v2, source: "saved" };
  const v1 = decodeApertureRingConfigV1(parseJson(rawV1));
  if (v1) return { config: migrateApertureRingConfigV1(v1), source: "migrated" };
  return { config: DEFAULT_APERTURE_RING_CONFIG, source: raw === null && rawV1 === null ? "default" : "rejected" };
}

export type ApertureTranslate = (text: string) => string;

export function resolveAperturePetals(
  config: ApertureRingConfig,
  translate: ApertureTranslate,
): AperturePetal[] {
  const listed = new Set(config.actions.map((action) => action.id));
  const missing = DEFAULT_APERTURE_PETALS.filter((petal) => !listed.has(petal.id)).map(
    (petal): StoredAction => ({ kind: "builtIn", id: petal.id }),
  );
  return [...config.actions, ...missing].flatMap((action): AperturePetal[] => {
    if (action.kind === "custom") return [{ ...action, builtIn: false, customized: false }];
    const fallback = builtInDefaults.get(action.id);
    if (!fallback) return [];
    return [
      {
        id: fallback.id,
        label: action.label ?? translate(fallback.label),
        icon: fallback.icon,
        shortcut: fallback.shortcut,
        runner: fallback.runner,
        output: fallback.output,
        scope: fallback.scope,
        prompt: action.prompt ?? fallback.prompt,
        ...(fallback.presets
          ? {
              presets: fallback.presets.map((preset) => ({
                ...preset,
                label: translate(preset.label),
              })),
            }
          : {}),
        builtIn: true,
        customized: action.label !== undefined || action.prompt !== undefined,
      },
    ];
  });
}

export type ApertureConfigRefusal =
  | "invalidShortcut"
  | "reservedShortcut"
  | "duplicateShortcut"
  | "invalidAction";

export type ApertureConfigResult =
  | { readonly ok: true; readonly config: ApertureRingConfig }
  | { readonly ok: false; readonly reason: ApertureConfigRefusal };

function boundShortcuts(config: ApertureRingConfig, except?: string): string[] {
  const actionShortcuts = config.actions.flatMap((action) => {
    if (action.id === except) return [];
    const shortcut =
      action.kind === "custom" ? action.shortcut : builtInDefaults.get(action.id)?.shortcut;
    return shortcut ? [shortcut] : [];
  });
  const globals = Object.entries(config.shortcuts)
    .filter(([name]) => name !== except)
    .map(([, binding]) => binding);
  return [...actionShortcuts, ...globals].flatMap((binding) => normalizeShortcut(binding) ?? []);
}

function checkShortcut(
  config: ApertureRingConfig,
  binding: string,
  owner: string,
): ApertureConfigRefusal | null {
  const normalized = normalizeShortcut(binding);
  if (!normalized) return "invalidShortcut";
  if (SLOT_DIGITS.test(normalized)) return "reservedShortcut";
  return boundShortcuts(config, owner).includes(normalized) ? "duplicateShortcut" : null;
}

function freshId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let suffix = 2; ; suffix++) {
    const candidate = `${base.slice(0, 44)}-${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

function slugify(label: string): string {
  const slug = label
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, "-")
    .replace(/^-|-$/gu, "")
    .slice(0, 40);
  return slug || "action";
}

const takenIds = (config: ApertureRingConfig) =>
  new Set([...config.actions.map((action) => action.id), ...builtInDefaults.keys()]);

export type ApertureActionDraft = Omit<ApertureCustomAction, "kind" | "id">;

export function addApertureAction(
  config: ApertureRingConfig,
  draft: ApertureActionDraft,
): ApertureConfigResult {
  const id = freshId(slugify(draft.label), takenIds(config));
  const action = { ...draft, kind: "custom" as const, id };
  if (!asCustomAction(action)) return { ok: false, reason: "invalidAction" };
  if (draft.shortcut) {
    if (!isSingleKeyShortcut(draft.shortcut)) return { ok: false, reason: "invalidShortcut" };
    const refusal = checkShortcut(config, draft.shortcut, id);
    if (refusal) return { ok: false, reason: refusal };
  }
  return { ok: true, config: { ...config, actions: [...config.actions, action] } };
}

export function moveApertureAction(
  config: ApertureRingConfig,
  id: string,
  delta: -1 | 1,
): ApertureRingConfig {
  const from = config.actions.findIndex((action) => action.id === id);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= config.actions.length) return config;
  const actions = [...config.actions];
  [actions[from], actions[to]] = [actions[to]!, actions[from]!];
  return { ...config, actions };
}

export function deleteApertureAction(config: ApertureRingConfig, id: string): ApertureRingConfig {
  return {
    ...config,
    actions: config.actions.filter((action) => action.kind === "builtIn" || action.id !== id),
  };
}

export function saveAperturePetalText(
  config: ApertureRingConfig,
  id: string,
  text: AperturePetalText,
): ApertureRingConfig {
  return {
    ...config,
    actions: config.actions.map((action) => (action.id === id ? { ...action, ...text } : action)),
  };
}

export function resetAperturePetal(config: ApertureRingConfig, id: string): ApertureRingConfig {
  return {
    ...config,
    actions: config.actions.map((action) =>
      action.kind === "builtIn" && action.id === id ? { kind: "builtIn", id } : action,
    ),
  };
}

export function rebindApertureShortcut(
  config: ApertureRingConfig,
  name: Exclude<keyof ApertureShortcuts, "trigger">,
  binding: string,
): ApertureConfigResult {
  const refusal = checkShortcut(config, binding, name);
  if (refusal) return { ok: false, reason: refusal };
  return {
    ok: true,
    config: {
      ...config,
      shortcuts: { ...config.shortcuts, [name]: normalizeShortcut(binding)! },
    },
  };
}

export function exportApertureActionPack(
  config: ApertureRingConfig,
  translate: ApertureTranslate,
): string {
  const actions = resolveAperturePetals(config, translate)
    .filter((petal) => !petal.builtIn || petal.customized)
    .map(({ id, label, icon, runner, output, scope, prompt }) => {
      // `mode` too, where the route has one, so a build that reads only `mode` can still import the pack.
      const mode = apertureModeOf({ runner, output });
      return { id, label, icon, ...(mode ? { mode } : {}), runner, output, scope, prompt };
    });
  return JSON.stringify({ format: APERTURE_ACTION_PACK_FORMAT, actions }, null, 2);
}

function asImportedAction(value: unknown): ApertureCustomAction | null {
  if (!isObj(value)) return null;
  const action = asCustomAction({ ...value, kind: "custom" });
  if (!action) return null;
  const { shortcut: _shortcut, ...rest } = action;
  return rest;
}

function decodeActionPack(raw: unknown): ReadonlyArray<ApertureCustomAction> | null {
  if (!isObj(raw) || raw["format"] !== APERTURE_ACTION_PACK_FORMAT) return null;
  const list = raw["actions"];
  if (!Array.isArray(list) || list.length < 1 || list.length > APERTURE_IMPORT_ACTION_LIMIT) {
    return null;
  }
  const actions = list.map(asImportedAction);
  return actions.every((action) => action !== null) ? actions : null;
}

export type ApertureImportResult =
  | { readonly ok: true; readonly actions: ReadonlyArray<ApertureCustomAction> }
  | { readonly ok: false; readonly reason: "notJson" | "invalidPack" };

export function parseApertureActionPack(
  json: string,
  config: ApertureRingConfig,
): ApertureImportResult {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, reason: "notJson" };
  }
  const decoded = decodeActionPack(raw);
  if (!decoded) return { ok: false, reason: "invalidPack" };
  const taken = takenIds(config);
  const actions = decoded.map((action): ApertureCustomAction => {
    const id = freshId(action.id, taken);
    taken.add(id);
    return {
      kind: "custom",
      id,
      label: action.label,
      icon: action.icon,
      runner: action.runner,
      output: action.output,
      scope: action.scope,
      prompt: action.prompt,
    };
  });
  return { ok: true, actions };
}

export function importApertureActions(
  config: ApertureRingConfig,
  actions: ReadonlyArray<ApertureCustomAction>,
): ApertureRingConfig {
  const taken = takenIds(config);
  const fresh = actions.map((action) => {
    const id = freshId(action.id, taken);
    taken.add(id);
    const { shortcut: _shortcut, ...rest } = action;
    return { ...rest, id };
  });
  return { ...config, actions: [...config.actions, ...fresh] };
}
