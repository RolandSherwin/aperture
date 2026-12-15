import type { ApertureInPlaceMode, ApertureMarkerScope } from "./codec.ts";

export const APERTURE_ICON_IDS = [
  "search",
  "minimize",
  "redirect",
  "research",
  "diagram",
  "prove",
  "lightbulb",
  "table",
  "bug",
  "zap",
  "message",
  "wand",
] as const;

export type ApertureIconId = (typeof APERTURE_ICON_IDS)[number];

/** Where a job runs: in the host's own thread, as a separate task blind to the thread, or in a fork of it. */
export const APERTURE_RUNNERS = ["inline", "blind", "fork"] as const;
export type ApertureRunner = (typeof APERTURE_RUNNERS)[number];

/** Where a job's result lands: in place of the passage, as a card under it, or in a side drawer. */
export const APERTURE_OUTPUTS = ["replace", "attach", "drawer"] as const;
export type ApertureOutput = (typeof APERTURE_OUTPUTS)[number];

export interface ApertureRoute {
  readonly runner: ApertureRunner;
  readonly output: ApertureOutput;
}

export const APERTURE_DEFAULT_ROUTE: ApertureRoute = { runner: "inline", output: "replace" };

/**
 * The single `mode` a Petal had before `runner` and `output`. Still read from saved configs and packs,
 * and still the three plain presets the action form offers.
 */
export const APERTURE_PETAL_MODES = ["replace", "attach", "sideChat"] as const;
export type AperturePetalMode = (typeof APERTURE_PETAL_MODES)[number];

export const APERTURE_MODE_ROUTES: Readonly<Record<AperturePetalMode, ApertureRoute>> = {
  replace: { runner: "inline", output: "replace" },
  attach: { runner: "inline", output: "attach" },
  sideChat: { runner: "fork", output: "drawer" },
};

/** The legacy mode a route still has, so a pack read by an older build keeps working; null when none. */
export const apertureModeOf = (route: ApertureRoute): AperturePetalMode | null =>
  APERTURE_PETAL_MODES.find(
    (mode) => APERTURE_MODE_ROUTES[mode].runner === route.runner && APERTURE_MODE_ROUTES[mode].output === route.output,
  ) ?? null;

export const APERTURE_PETAL_SCOPES = ["selection", "section"] as const;
export type AperturePetalScope = (typeof APERTURE_PETAL_SCOPES)[number];

export interface AperturePreset {
  readonly id: string;
  readonly label: string;
  readonly prompt: string;
}

export interface AperturePetal {
  readonly id: string;
  readonly label: string;
  readonly icon: ApertureIconId;
  readonly shortcut?: string | undefined;
  readonly runner: ApertureRunner;
  readonly output: ApertureOutput;
  readonly scope: AperturePetalScope;
  readonly prompt: string;
  readonly presets?: ReadonlyArray<AperturePreset> | undefined;
  readonly builtIn?: boolean | undefined;
  readonly customized?: boolean | undefined;
}

export interface AperturePetalText {
  readonly label: string;
  readonly prompt: string;
}

export interface ApertureShortcuts {
  /** What opens the ring once a selection is still. */
  readonly trigger: ApertureRingTrigger;
  /** Opens the ring on the current selection, in every trigger mode. */
  readonly openRing: string;
  readonly editActivePetal: string;
  readonly toggleDiff: string;
  readonly undoEdit: string;
}

/**
 * `handle`: a small handle shows at the end of the selection and opens the ring when clicked.
 * `auto`: the ring opens by itself after a short pause. `key`: nothing shows until the key.
 */
export const APERTURE_RING_TRIGGERS = ["handle", "auto", "key"] as const;
export type ApertureRingTrigger = (typeof APERTURE_RING_TRIGGERS)[number];

export interface ApertureRun {
  readonly op: string;
  readonly label: string;
  /** Unset runs `inline`. */
  readonly runner?: ApertureRunner | undefined;
  /** Unset lands as `replace`. */
  readonly output?: ApertureOutput | undefined;
  readonly scope: AperturePetalScope;
  readonly direction?: string | undefined;
  readonly instruction: string;
}

export interface ApertureQueuedEditInput {
  readonly targetId: string;
  readonly op: string;
  readonly label: string;
  readonly mode: ApertureInPlaceMode;
  readonly scope: ApertureMarkerScope;
  readonly citedText: string;
  readonly start: number;
  readonly end: number;
  readonly direction?: string | undefined;
  readonly instruction: string;
  readonly formattedCitation: string;
}

export interface ApertureQueuedEdit extends ApertureQueuedEditInput {
  readonly id: string;
}

export interface ApertureSelection {
  readonly targetId: string;
  readonly text: string;
  readonly start: number;
  readonly end: number;
  readonly context: string;
  readonly markdown?: string | undefined;
  /**
   * Not in the turn's own text: inside a note or diagram Aperture added under the passage, or text that
   * cannot be found in the passage's current version. The ring says so instead of opening.
   */
  readonly outside?: boolean | undefined;
  /** Where the selection sits in the host's viewport, so the ring can open beside it. */
  readonly anchor?: ApertureAnchor | undefined;
}

export interface ApertureAnchor {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  /** Where the selection ends: the trailing edge of its last line. The handle sits here. */
  readonly focus?: { readonly left: number; readonly top: number; readonly height: number } | undefined;
  /** The reading column the selection is in: the ring is sized to it and looks for empty space around it. */
  readonly column?: { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | undefined;
  /** The scrolling pane the column is in. The ring stays inside it, off the host's other panes. */
  readonly pane?: { readonly left: number; readonly top: number; readonly width: number; readonly height: number } | undefined;
}

export interface ApertureTurn {
  readonly id: string;
  readonly role: "user" | "assistant" | "activity";
  readonly text: string;
  readonly streaming?: boolean | undefined;
  /**
   * One plain line about where an edit stands, on the activity turn that stands in for its reply:
   * what it waits on while it runs, or why it did not land once it ended.
   */
  readonly notice?: string | undefined;
  readonly meta?:
    | { readonly messageId?: string | undefined; readonly streamKey?: string | undefined }
    | undefined;
}

export interface RedirectSuggestion {
  readonly label: string;
  readonly direction: string;
}

export interface RedirectSpan {
  readonly selection: string;
  readonly context: string;
}

export interface RedirectPredictor {
  readonly predict: (span: RedirectSpan) => Promise<ReadonlyArray<RedirectSuggestion>>;
}

export const APERTURE_SKIN_IDS = ["lens", "liquid", "frost"] as const;
export type ApertureSkinId = (typeof APERTURE_SKIN_IDS)[number];
export const APERTURE_DEFAULT_SKIN_ID: ApertureSkinId = "lens";

/**
 * A saved id from a newer build, or a retired skin (default, halo, orbit, micro, capsule, bloom),
 * falls back to the default look, so a saved config keeps working.
 */
export const toApertureSkinId = (id: string): ApertureSkinId =>
  (APERTURE_SKIN_IDS as ReadonlyArray<string>).includes(id)
    ? (id as ApertureSkinId)
    : APERTURE_DEFAULT_SKIN_ID;
