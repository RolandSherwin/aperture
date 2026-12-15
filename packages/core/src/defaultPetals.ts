import type {
  ApertureIconId,
  ApertureOutput,
  ApertureRunner,
  AperturePetalScope,
  ApertureShortcuts,
} from "./types.ts";

export const APERTURE_SELECTION_TOKEN = "{{selection}}";
export const APERTURE_DIRECTION_TOKEN = "{{direction}}";

export interface AperturePetalDefault {
  readonly id: string;
  readonly label: string;
  readonly icon: ApertureIconId;
  readonly shortcut: string;
  readonly runner: ApertureRunner;
  readonly output: ApertureOutput;
  readonly scope: AperturePetalScope;
  readonly prompt: string;
  readonly presets?: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly prompt: string;
  }>;
}

const DIAGRAM_PROMPT = (shape: string) =>
  `Diagram the cited passage as a Mermaid ${shape}, then explain the diagram in two sentences.`;

export const DEFAULT_APERTURE_PETALS: ReadonlyArray<AperturePetalDefault> = [
  {
    id: "zoomIn",
    label: "Zoom in",
    icon: "search",
    shortcut: "q",
    runner: "inline",
    output: "replace",
    scope: "selection",
    prompt:
      "Zoom in on the cited passage. Rewrite it with more depth (the mechanism behind it, the assumption it rests on, and one concrete example) as natural prose that reads in place of the original.",
  },
  {
    id: "condense",
    label: "Condense",
    icon: "minimize",
    shortcut: "w",
    runner: "inline",
    output: "replace",
    scope: "selection",
    prompt:
      "Condense the cited passage to its essentials as tight, natural prose shorter than the original. Keep every decision, number and constraint; drop everything else.",
  },
  {
    id: "redirect",
    label: "Redirect",
    icon: "redirect",
    shortcut: "e",
    runner: "inline",
    output: "replace",
    scope: "selection",
    prompt: `Take the cited passage in a different direction: ${APERTURE_DIRECTION_TOKEN}. Rewrite it around that change, about the same length and in the same voice, naming what it gains and what it costs.`,
  },
  {
    id: "research",
    label: "Research",
    icon: "research",
    shortcut: "a",
    runner: "inline",
    output: "attach",
    scope: "selection",
    prompt:
      "Research the cited passage. Check it against current documentation and primary sources, flag anything outdated or wrong, and cite what you find, as a short note.",
  },
  {
    id: "diagram",
    label: "Diagram",
    icon: "diagram",
    shortcut: "s",
    runner: "inline",
    output: "attach",
    scope: "selection",
    prompt: DIAGRAM_PROMPT(
      "flowchart of the components and how data or control flows between them",
    ),
    presets: [
      {
        id: "flow",
        label: "Flow",
        prompt: DIAGRAM_PROMPT("flowchart of how data or control moves between the parts"),
      },
      {
        id: "sequence",
        label: "Sequence",
        prompt: DIAGRAM_PROMPT("sequence diagram of who calls whom, in order"),
      },
      {
        id: "table",
        label: "Table",
        prompt:
          "Summarize the cited passage as a compact Markdown table of its parts, their roles and their trade-offs, then explain the table in two sentences.",
      },
      {
        id: "mindmap",
        label: "Mind map",
        prompt: DIAGRAM_PROMPT("mindmap of the central idea and the ideas branching from it"),
      },
    ],
  },
  {
    id: "prove",
    label: "Prove",
    icon: "prove",
    shortcut: "d",
    runner: "inline",
    output: "attach",
    scope: "selection",
    prompt:
      "Prove or disprove the cited passage. Show the evidence or a test that would confirm it, and name the conditions under which it fails.",
  },
];

export const DEFAULT_APERTURE_SHORTCUTS: ApertureShortcuts = {
  trigger: "handle",
  openRing: "Alt+a",
  editActivePetal: "f",
  toggleDiff: "Shift+d",
  undoEdit: "Alt+Shift+z",
};

export function renderAperturePrompt(
  template: string,
  values: { readonly selection: string; readonly direction?: string },
): string {
  const direction = values.direction?.trim() ?? "";
  const rendered = template
    .replaceAll(APERTURE_SELECTION_TOKEN, values.selection)
    .replaceAll(APERTURE_DIRECTION_TOKEN, direction)
    .trim();
  return direction && !template.includes(APERTURE_DIRECTION_TOKEN)
    ? `${rendered}\n\nDirection: ${direction}`
    : rendered;
}
