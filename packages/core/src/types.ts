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

export const APERTURE_PETAL_MODES = ["replace", "attach", "sideChat"] as const;
export type AperturePetalMode = (typeof APERTURE_PETAL_MODES)[number];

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
  readonly mode: AperturePetalMode;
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
  readonly hoverTrigger: ApertureHoverTrigger;
  readonly editActivePetal: string;
  readonly toggleDiff: string;
  readonly undoEdit: string;
}

export const APERTURE_HOVER_TRIGGERS = ["Control", "Alt", "Alt+a"] as const;
export type ApertureHoverTrigger = (typeof APERTURE_HOVER_TRIGGERS)[number];

export interface ApertureRun {
  readonly op: string;
  readonly label: string;
  readonly mode: AperturePetalMode;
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
  /** Where the selection sits in the host's viewport, so the ring can open beside it. */
  readonly anchor?: ApertureAnchor | undefined;
}

export interface ApertureAnchor {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface ApertureTurn {
  readonly id: string;
  readonly role: "user" | "assistant" | "activity";
  readonly text: string;
  readonly streaming?: boolean | undefined;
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

export const APERTURE_SKIN_IDS = ["default", "halo", "lens", "orbit", "micro"] as const;
export type ApertureSkinId = (typeof APERTURE_SKIN_IDS)[number];
export const APERTURE_DEFAULT_SKIN_ID: ApertureSkinId = "default";

/** A saved id from a newer build, or a removed skin, falls back to the default look. */
export const toApertureSkinId = (id: string): ApertureSkinId =>
  (APERTURE_SKIN_IDS as ReadonlyArray<string>).includes(id)
    ? (id as ApertureSkinId)
    : APERTURE_DEFAULT_SKIN_ID;
