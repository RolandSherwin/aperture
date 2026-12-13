export type ApertureInPlaceMode = "replace" | "attach";
export type ApertureMarkerScope = "phrase" | "section";

export const APERTURE_OP_PATTERN = /^[a-zA-Z0-9_-]{1,48}$/u;

const APERTURE_REPLACE_DIRECTIVE =
  "Respond with ONLY the exact replacement text for the cited passage (matching the surrounding markdown style, with no preamble, no surrounding quotes, and no meta-commentary) so it can replace the passage directly in place.";
const APERTURE_SECTION_DIRECTIVE =
  "The quoted markdown is one whole topic: its heading or bold lead and everything under it (paragraphs, bullets, sub-bullets). Read it all, then rewrite it coherently in one pass: carry the change through the title, its body and its sub-points, and adjust any line in the topic that depends on what changed. Respond with ONLY the replacement markdown for the whole topic (its heading or lead included, the same markdown structure, no preamble, no surrounding quotes, no code fence) so it can replace the topic directly in place.";
/** Directives earlier builds wrote into prompts still stored in threads; read back, never sent. */
const LEGACY_DIRECTIVES = [
  "The quoted markdown is a whole section: its heading and every paragraph under it. Rewrite the heading and its body coherently in one pass. Respond with ONLY the replacement markdown for that section (heading included, no preamble, no surrounding quotes, no code fence) so it can replace the section directly in place.",
];

const MARKER_FIELDS = String.raw`mode=(replace|attach) op=([a-zA-Z0-9_-]{1,48}) scope=(phrase|section) target=(\S+) start=(\d+) end=(\d+) label=(\S*)`;
const APERTURE_MARKER_V2 = new RegExp(String.raw`^\s*<!-- aperture:v2 ${MARKER_FIELDS} -->`, "u");
const APERTURE_MARKER_V1 =
  /^\s*<!-- aperture:v1 mode=(replace|attach) op=(\w{1,48}) target=(\S+) start=(\d+) end=(\d+) label=(\S*) -->/u;
const APERTURE_MARKER_START = /^\s*<!-- aperture:(?:v[12]|batch:v1) /u;

export interface ApertureMarkerFields {
  readonly mode: ApertureInPlaceMode;
  readonly op: string;
  readonly scope: ApertureMarkerScope;
  readonly target: string;
  readonly start: number;
  readonly end: number;
  readonly label: string;
}

export interface ApertureMarker extends ApertureMarkerFields {
  readonly citedText: string;
}

export type ApertureCitationReader = (body: string, target: string) => string | null;

const encodeMarkerFields = (fields: ApertureMarkerFields) =>
  `mode=${fields.mode} op=${fields.op} scope=${fields.scope} target=${encodeURIComponent(fields.target)} start=${fields.start} end=${fields.end} label=${encodeURIComponent(fields.label)}`;

export function encodeApertureMarker(fields: ApertureMarkerFields): string {
  return `<!-- aperture:v2 ${encodeMarkerFields(fields)} -->`;
}

export const apertureBlockquote = (text: string) =>
  text
    .split("\n")
    .map((line) => (line ? `> ${line}` : ">"))
    .join("\n");

export interface ApertureInPlaceRequest {
  readonly marker: ApertureMarkerFields;
  readonly citation: string;
  readonly citedText: string;
  readonly instruction: string;
}

const quotedRequest = ({ marker, citation, citedText, instruction }: ApertureInPlaceRequest) =>
  marker.scope === "section"
    ? `${apertureBlockquote(citedText)}\n\n${instruction}`
    : `${citation}${instruction}`;

/** How the agent should answer an edit: the one wording every host sends. Empty for an attach edit. */
export const apertureReplaceDirective = (mode: ApertureInPlaceMode, scope: ApertureMarkerScope) =>
  mode === "replace" ? (scope === "section" ? APERTURE_SECTION_DIRECTIVE : APERTURE_REPLACE_DIRECTIVE) : "";

export function encodeApertureInPlacePrompt(request: ApertureInPlaceRequest): string {
  const { mode, scope } = request.marker;
  const form = apertureReplaceDirective(mode, scope);
  const directive = form ? `\n\n${form}` : "";
  return `${encodeApertureMarker(request.marker)}\n${quotedRequest(request)}${directive}`;
}

export const isApertureInPlacePrompt = (text: string) => APERTURE_MARKER_START.test(text);

function decodeComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function blockquoteText(text: string): string {
  return [...text.matchAll(/^>[ \t]?(.*)$/gmu)].map((match) => match[1]).join("\n");
}

type MarkerMatch = Readonly<
  Record<"mode" | "op" | "scope" | "target" | "start" | "end" | "label", string | undefined>
>;

const v2Match = (groups: ReadonlyArray<string | undefined>): MarkerMatch => {
  const [mode, op, scope, target, start, end, label] = groups;
  return { mode, op, scope, target, start, end, label };
};

function matchMarker(text: string) {
  const v2 = APERTURE_MARKER_V2.exec(text);
  if (v2) return { source: v2[0], fields: v2Match(v2.slice(1)) };
  const v1 = APERTURE_MARKER_V1.exec(text);
  if (!v1) return null;
  const [source, mode, op, target, start, end, label] = v1;
  return { source, fields: { mode, op, scope: "phrase", target, start, end, label } };
}

function decodeMarker(
  match: MarkerMatch,
  body: string,
  readCitation: ApertureCitationReader | undefined,
): ApertureMarker | null {
  const target = decodeComponent(match.target!);
  const label = decodeComponent(match.label!);
  if (!target || label === null) return null;
  const scope: ApertureMarkerScope = match.scope === "section" ? "section" : "phrase";
  const citedText =
    (scope === "phrase" ? readCitation?.(body, target) : null) ?? blockquoteText(body);
  if (!citedText.trim()) return null;
  return {
    mode: match.mode === "attach" ? "attach" : "replace",
    op: match.op!,
    scope,
    target,
    start: Number(match.start),
    end: Number(match.end),
    label,
    citedText,
  };
}

export function parseApertureMarker(
  text: string,
  readCitation?: ApertureCitationReader,
): ApertureMarker | null {
  const match = matchMarker(text);
  return match ? decodeMarker(match.fields, text.slice(match.source.length), readCitation) : null;
}

const APERTURE_BATCH_HEADER = /^\s*<!-- aperture:batch:v1 count=(\d+) -->/u;
const APERTURE_BATCH_ITEM = new RegExp(
  String.raw`^<!-- aperture:item i=(\d+) ${MARKER_FIELDS} -->\n?`,
  "gmu",
);
const APERTURE_OUT_OPEN = /<!-- aperture:out i=(\d+) -->/gu;
const APERTURE_OUT_CLOSE = "<!-- /aperture:out -->";
const APERTURE_OUT_OPEN_PREFIX = "<!-- aperture:out i=";
const isPartialOutTag = (tail: string) =>
  APERTURE_OUT_CLOSE.startsWith(tail) ||
  APERTURE_OUT_OPEN_PREFIX.startsWith(tail) ||
  /^<!-- aperture:out i=\d+ ?-?-?$/u.test(tail);

const withoutPartialOutTag = (text: string) => {
  const cut = text.lastIndexOf("<");
  return cut !== -1 && isPartialOutTag(text.slice(cut)) ? text.slice(0, cut) : text;
};

const batchDirective = (count: number) =>
  [
    `Apply all ${count} edits in one response. Wrap each edit's exact output between \`<!-- aperture:out i=k -->\` and \`${APERTURE_OUT_CLOSE}\` (with no preamble or extra prose outside the tags) so each edit applies directly in place.`,
    "For a mode=replace edit, the output is ONLY the replacement text for its cited passage, matching the surrounding markdown style. For a mode=attach edit, it is ONLY the content to add right after its passage.",
    "A scope=section edit quotes one whole topic (its heading or bold lead and everything under it): rewrite the whole topic coherently, carrying the change through its title, body and sub-points, and output the whole topic's markdown, its heading or lead included.",
  ].join("\n");

export interface ApertureBatchItem extends ApertureMarker {
  readonly index: number;
}

export interface ApertureBatch {
  readonly count: number;
  readonly items: ReadonlyArray<ApertureBatchItem>;
}

export function encodeApertureBatchPrompt(
  requests: ReadonlyArray<ApertureInPlaceRequest>,
  note = "",
): string {
  const items = requests.map(
    (request, index) =>
      `<!-- aperture:item i=${index + 1} ${encodeMarkerFields(request.marker)} -->\n${quotedRequest(request).trim()}`,
  );
  const constraint = note ? [`Applies to every edit: ${note}`] : [];
  return [
    `<!-- aperture:batch:v1 count=${requests.length} -->\n${batchDirective(requests.length)}`,
    ...constraint,
    ...items,
  ].join("\n\n");
}

export function parseApertureBatch(
  text: string,
  readCitation?: ApertureCitationReader,
): ApertureBatch | null {
  const header = APERTURE_BATCH_HEADER.exec(text);
  if (!header) return null;
  const count = Number(header[1]);
  const markers = [...text.matchAll(APERTURE_BATCH_ITEM)];
  if (count === 0 || markers.length !== count) return null;
  const items: ApertureBatchItem[] = [];
  for (const [position, match] of markers.entries()) {
    const index = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const body = text.slice(bodyStart, markers[position + 1]?.index ?? text.length);
    const marker = decodeMarker(v2Match(match.slice(2)), body, readCitation);
    if (!marker || index !== position + 1) return null;
    items.push({ ...marker, index });
  }
  return { count, items };
}

/** Reads each `aperture:out i=k` block; an unclosed last block is the part streamed so far. */
export function parseApertureBatchReply(
  replyText: string,
  expectedCount: number,
): ReadonlyMap<number, string> {
  const outputs = new Map<number, string>();
  const opens = [...replyText.matchAll(APERTURE_OUT_OPEN)];
  for (const [position, open] of opens.entries()) {
    const index = Number(open[1]);
    if (index < 1 || index > expectedCount || outputs.has(index)) continue;
    const slice = replyText.slice(
      open.index + open[0].length,
      opens[position + 1]?.index ?? replyText.length,
    );
    const close = slice.indexOf(APERTURE_OUT_CLOSE);
    const output = close === -1 ? withoutPartialOutTag(slice) : slice.slice(0, close);
    outputs.set(index, output.trim());
  }
  return outputs;
}

export interface ApertureRevertEntry {
  readonly id: string;
  readonly label: string;
  readonly excerpt: string;
}

const REVERTED_HEADER = /^<!-- aperture:reverted ids=\S* -->\n(?:\[Note: [^\n]*\]\n?)?/u;

const flat = (text: string) => text.replace(/[\s\]"]+/gu, " ").trim();

export function encodeApertureRevertNote(entries: ReadonlyArray<ApertureRevertEntry>): string {
  const ids = entries.map((entry) => encodeURIComponent(entry.id)).join(",");
  const edits = entries
    .map((entry) => `reverted earlier "${flat(entry.label)}" edit on "${flat(entry.excerpt)}"`)
    .join("; ");
  return `<!-- aperture:reverted ids=${ids} -->\n[Note: ${edits}; treat original as active.]\n`;
}

export function withApertureRevertNote(
  text: string,
  entries: ReadonlyArray<ApertureRevertEntry>,
): string {
  return entries.length === 0 || isApertureInPlacePrompt(text)
    ? text
    : `${encodeApertureRevertNote(entries)}${text}`;
}

export const stripApertureRevertedHeader = (text: string) => text.replace(REVERTED_HEADER, "");

/** One edit read back out of an in-place prompt or a batch: what a host needs to run it on its own. */
export interface ApertureEditRequest {
  readonly marker: ApertureMarkerFields;
  readonly citedText: string;
  /** The action's instruction as the reader would read it, without the quote or the reply format. */
  readonly instruction: string;
  /** The batch's note for every edit, empty when there is none. */
  readonly note: string;
  /** This edit alone as an in-place prompt, which the projection folds into the turn it edits. */
  readonly prompt: string;
}

const DIRECTIVES = [APERTURE_REPLACE_DIRECTIVE, APERTURE_SECTION_DIRECTIVE, ...LEGACY_DIRECTIVES];
const BATCH_NOTE = /^Applies to every edit: (.*)$/mu;

/** The instruction in an edit's body: what follows its blockquote, without the reply-format directive. */
function instructionOf(body: string): string {
  let text = body.replace(/^\s*(?:>[^\n]*(?:\n|$))+/u, "").trim();
  for (const directive of DIRECTIVES) if (text.endsWith(directive)) text = text.slice(0, -directive.length).trim();
  return text;
}

const fieldsOf = ({ citedText: _cited, ...fields }: ApertureMarker): ApertureMarkerFields => fields;

/**
 * Splits what Aperture sends into its edits, so a host can run each one apart (in its own side
 * chat, say) and still fold every reply into the turn it edits. Null for a prompt that is no edit.
 */
export function splitAperturePrompt(text: string): ReadonlyArray<ApertureEditRequest> | null {
  const quoted = (body: string) => {
    const lines = body.split("\n");
    const start = lines.findIndex((line) => line.startsWith(">"));
    if (start === -1) return null;
    const end = lines.findIndex((line, index) => index > start && !line.startsWith(">"));
    return blockquoteText(lines.slice(start, end === -1 ? undefined : end).join("\n"));
  };
  const read = (marker: ApertureMarker, body: string, note: string): ApertureEditRequest => {
    const instruction = instructionOf(body);
    const fields = fieldsOf(marker);
    const citation = `${apertureBlockquote(marker.citedText)}\n\n`;
    const withNote = note ? `${instruction}\n\n${note}` : instruction;
    return {
      marker: fields,
      citedText: marker.citedText,
      instruction,
      note,
      prompt: encodeApertureInPlacePrompt({ marker: fields, citation, citedText: marker.citedText, instruction: withNote }),
    };
  };
  const match = matchMarker(text);
  if (match) {
    const body = text.slice(match.source.length);
    const marker = decodeMarker(match.fields, body, (inner) => quoted(inner));
    return marker ? [read(marker, body, "")] : null;
  }
  const batch = parseApertureBatch(text, (inner) => quoted(inner));
  if (!batch) return null;
  const note = BATCH_NOTE.exec(text)?.[1]?.trim() ?? "";
  const items = [...text.matchAll(APERTURE_BATCH_ITEM)];
  return batch.items.map((item, position) => {
    const match = items[position]!;
    const body = text.slice(match.index + match[0].length, items[position + 1]?.index ?? text.length);
    return read(item, body, note);
  });
}
