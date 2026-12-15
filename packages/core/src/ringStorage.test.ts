import { describe, expect, it } from "vitest";

import {
  APERTURE_ACTION_PACK_FORMAT,
  APERTURE_IMPORT_ACTION_LIMIT,
  APERTURE_PROMPT_MAX_LENGTH,
  type ApertureActionDraft,
  decodeApertureRingConfig,
  type ApertureRingConfig,
  DEFAULT_APERTURE_RING_CONFIG,
  addApertureAction,
  deleteApertureAction,
  exportApertureActionPack,
  importApertureActions,
  loadApertureRingConfig,
  migrateApertureRingConfigV1,
  moveApertureAction,
  parseApertureActionPack,
  rebindApertureShortcut,
  resolveAperturePetals,
} from "./ringStorage.ts";
import { toApertureSkinId } from "./types.ts";

const translate = (text: unknown) => String(text);
const ids = (config: ApertureRingConfig) =>
  resolveAperturePetals(config, translate).map((petal) => petal.id);
const ELI5: ApertureActionDraft = {
  label: "ELI5",
  icon: "lightbulb",
  shortcut: "r",
  runner: "inline",
  output: "replace",
  scope: "selection",
  prompt: "Explain {{selection}} like I'm five.",
};

function added(config: ApertureRingConfig, draft = ELI5) {
  const result = addApertureAction(config, draft);
  if (!result.ok) throw new Error(result.reason);
  return result.config;
}

const pack = (actions: ReadonlyArray<object>) =>
  JSON.stringify({ format: APERTURE_ACTION_PACK_FORMAT, actions });
const packAction = (overrides: object = {}) => ({
  id: "tighten",
  label: "Tighten",
  icon: "zap",
  mode: "replace",
  scope: "selection",
  prompt: "Tighten {{selection}}.",
  ...overrides,
});

describe("ring config v1 → v2 migration", () => {
  it("keeps saved v1 label and prompt edits on their built-in petals, in default order", () => {
    const migrated = migrateApertureRingConfigV1({
      petals: { condense: { label: "Shrink", prompt: "Shrink {{selection}}." } },
    });
    const petals = resolveAperturePetals(migrated, translate);

    expect(petals.map((petal) => petal.id)).toEqual([
      "zoomIn",
      "condense",
      "redirect",
      "research",
      "diagram",
      "prove",
    ]);
    expect(petals[1]).toMatchObject({
      label: "Shrink",
      prompt: "Shrink {{selection}}.",
      shortcut: "w",
      customized: true,
      builtIn: true,
    });
    expect(petals[0]?.customized).toBe(false);
    expect(migrated.shortcuts).toEqual({
      trigger: "handle",
      openRing: "Alt+a",
      editActivePetal: "f",
      toggleDiff: "Shift+d",
      undoEdit: "Alt+Shift+z",
    });
  });
});

describe("ring trigger in the saved config", () => {
  const savedBeforeTrigger = {
    version: 2,
    actions: [{ kind: "builtIn", id: "condense", label: "Shrink" }],
    shortcuts: { hoverTrigger: "Alt", editActivePetal: "e", toggleDiff: "Shift+d", undoEdit: "Alt+Shift+z" },
    skin: "lens",
  };

  it("reads a config saved before the trigger existed with the handle and its key, keeping actions, keys and skin", () => {
    const config = decodeApertureRingConfig(savedBeforeTrigger);

    expect(config?.shortcuts).toEqual({ trigger: "handle", openRing: "Alt+a", editActivePetal: "e", toggleDiff: "Shift+d", undoEdit: "Alt+Shift+z" });
    expect(config?.actions).toEqual(savedBeforeTrigger.actions);
    expect(config?.skin).toBe("lens");
  });

  it("keeps a saved trigger and key, and takes the default for a trigger it does not know", () => {
    const saved = (trigger: string) => ({ ...savedBeforeTrigger, shortcuts: { ...savedBeforeTrigger.shortcuts, trigger, openRing: "Alt+r" } });

    expect(decodeApertureRingConfig(saved("key"))?.shortcuts).toMatchObject({ trigger: "key", openRing: "Alt+r" });
    expect(decodeApertureRingConfig(saved("hover"))?.shortcuts.trigger).toBe("handle");
  });
});

describe("ring skin in the saved config", () => {
  const decode = (raw: unknown) => {
    const config = decodeApertureRingConfig(raw);
    if (!config) throw new Error("config did not decode");
    return config;
  };
  const savedBeforeSkins = {
    version: 2,
    actions: [{ kind: "builtIn", id: "condense", label: "Shrink" }],
    shortcuts: DEFAULT_APERTURE_RING_CONFIG.shortcuts,
  };

  it("reads a v2 config saved before skins existed as the default skin, keeping its edits", () => {
    const config = decode(savedBeforeSkins);

    expect(config.skin).toBe("lens");
    expect(config.actions).toEqual([{ kind: "builtIn", id: "condense", label: "Shrink" }]);
    expect(DEFAULT_APERTURE_RING_CONFIG.skin).toBe("lens");
    expect(migrateApertureRingConfigV1({ petals: {} }).skin).toBe("lens");
  });

  it("keeps a config whose skin this build does not know instead of discarding the actions", () => {
    const config = decode({ ...savedBeforeSkins, skin: "halo" });

    expect(config.skin).toBe("halo");
    expect(ids(config)).toContain("condense");
    expect(decode({ ...savedBeforeSkins, skin: "orbit" }).skin).toBe("orbit");
  });

  it("draws every retired skin a saved config may name as Lens, and keeps the three it ships", () => {
    for (const retired of ["default", "halo", "orbit", "micro", "capsule", "bloom", "from-a-newer-build"]) {
      expect(toApertureSkinId(retired), retired).toBe("lens");
    }
    for (const kept of ["lens", "liquid", "frost"]) expect(toApertureSkinId(kept)).toBe(kept);
  });
});

describe("custom action CRUD", () => {
  it("adds, reorders and deletes a custom action but never a built-in", () => {
    const withEli5 = added(DEFAULT_APERTURE_RING_CONFIG);
    expect(ids(withEli5).at(-1)).toBe("eli5");

    const moved = moveApertureAction(withEli5, "eli5", -1);
    expect(ids(moved).slice(-2)).toEqual(["eli5", "prove"]);

    expect(ids(deleteApertureAction(moved, "eli5"))).not.toContain("eli5");
    expect(ids(deleteApertureAction(moved, "condense"))).toContain("condense");
  });

  it("gives a second action with the same label a fresh suffixed id", () => {
    const twice = added(added(DEFAULT_APERTURE_RING_CONFIG), { ...ELI5, shortcut: "t" });

    expect(ids(twice).slice(-2)).toEqual(["eli5", "eli5-2"]);
  });
});

describe("shortcut collisions", () => {
  it("rejects a key held by a built-in, a custom action, a global shortcut or a slot digit", () => {
    const withEli5 = added(DEFAULT_APERTURE_RING_CONFIG);

    expect(addApertureAction(withEli5, { ...ELI5, shortcut: "w" })).toEqual({
      ok: false,
      reason: "duplicateShortcut",
    });
    expect(addApertureAction(withEli5, { ...ELI5, shortcut: "r" })).toMatchObject({
      reason: "duplicateShortcut",
    });
    expect(addApertureAction(withEli5, { ...ELI5, shortcut: "f" })).toMatchObject({
      reason: "duplicateShortcut",
    });
    expect(addApertureAction(withEli5, { ...ELI5, shortcut: "3" })).toMatchObject({
      reason: "reservedShortcut",
    });
    expect(addApertureAction(withEli5, { ...ELI5, shortcut: "Alt+x" })).toMatchObject({
      reason: "invalidShortcut",
    });
  });

  it("rebinds a global shortcut unless another binding already owns it", () => {
    expect(rebindApertureShortcut(DEFAULT_APERTURE_RING_CONFIG, "toggleDiff", "q")).toEqual({
      ok: false,
      reason: "duplicateShortcut",
    });
    expect(
      rebindApertureShortcut(DEFAULT_APERTURE_RING_CONFIG, "toggleDiff", "Alt+Shift+z"),
    ).toMatchObject({ ok: false, reason: "duplicateShortcut" });

    const rebound = rebindApertureShortcut(DEFAULT_APERTURE_RING_CONFIG, "toggleDiff", "shift+G");
    expect(rebound.ok && rebound.config.shortcuts.toggleDiff).toBe("Shift+g");
  });
});

describe("action pack export and import", () => {
  it("exports custom and customized actions, and imports them back as fresh ids", () => {
    const config = added(DEFAULT_APERTURE_RING_CONFIG);
    const exported = exportApertureActionPack(config, translate);

    expect(JSON.parse(exported)).toEqual({
      format: APERTURE_ACTION_PACK_FORMAT,
      actions: [
        {
          id: "eli5",
          label: "ELI5",
          icon: "lightbulb",
          mode: "replace",
          runner: "inline",
          output: "replace",
          scope: "selection",
          prompt: "Explain {{selection}} like I'm five.",
        },
      ],
    });
    const parsed = parseApertureActionPack(exported, config);
    expect(parsed.ok && parsed.actions.map((action) => action.id)).toEqual(["eli5-2"]);
  });

  it("strips unknown keys and shortcuts so a pasted pack cannot hijack a key", () => {
    const parsed = parseApertureActionPack(
      pack([packAction({ id: "zoomIn", shortcut: "q", onLoad: "steal()" })]),
      DEFAULT_APERTURE_RING_CONFIG,
    );

    expect(parsed).toEqual({
      ok: true,
      actions: [
        {
          kind: "custom",
          id: "zoomIn-2",
          label: "Tighten",
          icon: "zap",
          runner: "inline",
          output: "replace",
          scope: "selection",
          prompt: "Tighten {{selection}}.",
        },
      ],
    });
    const imported = importApertureActions(
      DEFAULT_APERTURE_RING_CONFIG,
      parsed.ok ? parsed.actions : [],
    );
    const petal = resolveAperturePetals(imported, translate).at(-1);
    expect(petal?.id).toBe("zoomIn-2");
    expect(petal?.shortcut).toBeUndefined();
  });

  it("rejects non-JSON, wrong formats, oversized packs, long prompts and bad fields", () => {
    const parse = (json: string) => parseApertureActionPack(json, DEFAULT_APERTURE_RING_CONFIG);

    expect(parse("not json")).toEqual({ ok: false, reason: "notJson" });
    expect(parse(JSON.stringify({ format: "other", actions: [packAction()] }))).toEqual({
      ok: false,
      reason: "invalidPack",
    });
    expect(
      parse(pack(Array.from({ length: APERTURE_IMPORT_ACTION_LIMIT + 1 }, () => packAction()))).ok,
    ).toBe(false);
    expect(
      parse(pack(Array.from({ length: APERTURE_IMPORT_ACTION_LIMIT }, () => packAction()))).ok,
    ).toBe(true);
    expect(
      parse(pack([packAction({ prompt: "x".repeat(APERTURE_PROMPT_MAX_LENGTH + 1) })])).ok,
    ).toBe(false);
    expect(parse(pack([packAction({ mode: "exec" })])).ok).toBe(false);
    expect(parse(pack([packAction({ id: "../../etc" })])).ok).toBe(false);
    expect(parse(pack([]))).toEqual({ ok: false, reason: "invalidPack" });
  });

  it("gives every action in a pack its own id when they collide with each other", () => {
    const parsed = parseApertureActionPack(
      pack([packAction(), packAction(), packAction()]),
      DEFAULT_APERTURE_RING_CONFIG,
    );

    expect(parsed.ok && parsed.actions.map((action) => action.id)).toEqual([
      "tighten",
      "tighten-2",
      "tighten-3",
    ]);
  });
});

describe("runner and output in saved configs and packs", () => {
  const custom = (fields: object) => ({
    kind: "custom",
    id: "mine",
    label: "Mine",
    icon: "zap",
    scope: "selection",
    prompt: "Do {{selection}}.",
    ...fields,
  });
  const saved = (...actions: ReadonlyArray<object>) =>
    JSON.stringify({ version: 2, actions, shortcuts: DEFAULT_APERTURE_RING_CONFIG.shortcuts, skin: "lens" });
  const routeOf = (raw: string) => {
    const { config, source } = loadApertureRingConfig(raw, null);
    const petal = resolveAperturePetals(config, translate).find((entry) => entry.id === "mine");
    return { source, route: petal && [petal.runner, petal.output] };
  };

  it("reads each legacy mode as its runner and output", () => {
    expect(routeOf(saved(custom({ mode: "replace" })))).toEqual({ source: "saved", route: ["inline", "replace"] });
    expect(routeOf(saved(custom({ mode: "attach" })))).toEqual({ source: "saved", route: ["inline", "attach"] });
    expect(routeOf(saved(custom({ mode: "sideChat" })))).toEqual({ source: "saved", route: ["fork", "drawer"] });
  });

  it("keeps a saved runner and output over a legacy mode, field by field", () => {
    expect(routeOf(saved(custom({ mode: "replace", runner: "blind", output: "attach" }))).route).toEqual(["blind", "attach"]);
    expect(routeOf(saved(custom({ mode: "sideChat", output: "replace" }))).route).toEqual(["fork", "replace"]);
  });

  it("takes the default for a runner or output only a newer build knows, and keeps the rest of the config", () => {
    const raw = saved(
      { kind: "builtIn", id: "condense", label: "Shrink" },
      custom({ runner: "swarm", output: "attach" }),
    );
    const { config, source } = loadApertureRingConfig(raw, null);

    expect(source).toBe("saved");
    expect(routeOf(raw).route).toEqual(["inline", "attach"]);
    expect(config.actions[0]).toEqual({ kind: "builtIn", id: "condense", label: "Shrink" });
    expect(routeOf(saved(custom({ runner: "fork", output: "hologram" }))).route).toEqual(["fork", "replace"]);
    expect(routeOf(saved(custom({ mode: "sideChat", runner: "swarm", output: "hologram" }))).route).toEqual(["fork", "drawer"]);
    expect(routeOf(saved(custom({}))).route).toEqual(["inline", "replace"]);
  });

  it("refuses a mode outside the legacy three", () => {
    expect(loadApertureRingConfig(saved(custom({ mode: "exec" })), null).source).toBe("rejected");
  });

  it("imports any runner and output pair from a pack, and exports mode only where a legacy mode says the same", () => {
    const parsed = parseApertureActionPack(
      pack([
        packAction({ id: "verify", mode: undefined, runner: "blind", output: "attach" }),
        packAction({ id: "branch", mode: undefined, runner: "fork", output: "drawer" }),
      ]),
      DEFAULT_APERTURE_RING_CONFIG,
    );
    if (!parsed.ok) throw new Error(parsed.reason);
    const config = importApertureActions(DEFAULT_APERTURE_RING_CONFIG, parsed.actions);
    const exported = JSON.parse(exportApertureActionPack(config, translate)).actions;

    expect(exported.map(({ id, mode, runner, output }: Record<string, string>) => ({ id, mode, runner, output }))).toEqual([
      { id: "verify", mode: undefined, runner: "blind", output: "attach" },
      { id: "branch", mode: "sideChat", runner: "fork", output: "drawer" },
    ]);
  });
});
