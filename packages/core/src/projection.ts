import {
  type ApertureCitationReader,
  type ApertureInPlaceMode,
  type ApertureMarker,
  type ApertureMarkerScope,
  parseApertureBatch,
  parseApertureBatchReply,
  parseApertureMarker,
} from "./codec.ts";
import {
  blockSpan,
  locateCitedSpan,
  markdownBlockEnds,
  sectionSpan,
  topicSpan,
} from "./markdownSpans.ts";
import { reanchorQuote } from "./reanchor.ts";
import type { AperturePetalScope, ApertureTurn } from "./types.ts";

export interface ApertureBatchSlot {
  readonly index: number;
  readonly count: number;
}

export interface ApertureProjectedEffect {
  readonly id: string;
  readonly target: string;
  readonly mode: ApertureInPlaceMode;
  readonly op: string;
  readonly scope: ApertureMarkerScope;
  readonly label: string;
  readonly citedText: string;
  readonly start: number;
  readonly end: number;
  readonly replyId: string | null;
  readonly replyStreamKey: string | undefined;
  readonly replyText: string;
  readonly batchSlot: ApertureBatchSlot | null;
  readonly streaming: boolean;
  readonly undone: boolean;
  /** What the edit waits on while it runs, or why it did not land; null when there is nothing to say. */
  readonly notice: string | null;
}

export type ApertureEffectsByMessageId = ReadonlyMap<
  string,
  ReadonlyArray<ApertureProjectedEffect>
>;

export interface ApertureTurnProjection {
  readonly hiddenTurnIds: ReadonlySet<string>;
  readonly effectsByMessageId: ApertureEffectsByMessageId;
  readonly effects: ReadonlyArray<ApertureProjectedEffect>;
}

export interface ApertureReplacement {
  readonly citedText: string;
  readonly start: number;
  readonly replacement: string;
}

const messageIdOf = (turn: ApertureTurn) => turn.meta?.messageId ?? turn.id;

function apertureReply(turns: ReadonlyArray<ApertureTurn>, userIndex: number) {
  let end = userIndex + 1;
  while (end < turns.length && turns[end]!.role !== "user") end++;
  const turn = turns.slice(userIndex + 1, end);
  const reply = turn.findLast((entry) => entry.role === "assistant");
  const live = turn.some((entry) => entry.role === "activity" && entry.streaming === true);
  const notice = turn.findLast((entry) => entry.role === "activity" && entry.notice)?.notice ?? null;
  return reply || live || notice ? { end, reply, live, notice } : null;
}

/** The part of a reply that belongs to one effect: its own `aperture:out` block in a batch. */
export const apertureReplySlice = (batchSlot: ApertureBatchSlot | null, replyText: string) =>
  batchSlot
    ? (parseApertureBatchReply(replyText, batchSlot.count).get(batchSlot.index) ?? "")
    : replyText;

interface ApertureRequest {
  readonly id: string;
  readonly marker: ApertureMarker;
  readonly batchSlot: ApertureBatchSlot | null;
}

function apertureRequests(
  turn: ApertureTurn,
  readCitation: ApertureCitationReader | undefined,
): ReadonlyArray<ApertureRequest> | null {
  if (turn.role !== "user") return null;
  const marker = parseApertureMarker(turn.text, readCitation);
  if (marker) return [{ id: turn.id, marker, batchSlot: null }];
  const batch = parseApertureBatch(turn.text, readCitation);
  return (
    batch?.items.map((item) => ({
      id: `${turn.id}#${item.index}`,
      marker: item,
      batchSlot: { index: item.index, count: batch.count },
    })) ?? null
  );
}

// A finished batch reply with no `aperture:out` block came from a model that ignored the format;
// it stays a visible reply so the answer is never lost.
const ignoredBatchFormat = (
  { batchSlot }: ApertureRequest,
  { reply, live }: NonNullable<ReturnType<typeof apertureReply>>,
) =>
  batchSlot !== null &&
  !live &&
  reply !== undefined &&
  reply.streaming !== true &&
  parseApertureBatchReply(reply.text, batchSlot.count).size === 0;

export function projectApertureTurns(
  turns: ReadonlyArray<ApertureTurn>,
  undoneIds: ReadonlySet<string>,
  readCitation?: ApertureCitationReader,
): ApertureTurnProjection {
  const assistantIds = new Set<string>();
  const effectsByMessageId = new Map<string, ApertureProjectedEffect[]>();
  const chronological: ApertureProjectedEffect[] = [];
  const hiddenTurnIds = new Set<string>();
  let index = 0;
  while (index < turns.length) {
    const turn = turns[index]!;
    const requests = apertureRequests(turn, readCitation);
    const folded = requests?.every(({ marker }) => assistantIds.has(marker.target))
      ? apertureReply(turns, index)
      : null;
    if (!requests?.[0] || !folded || ignoredBatchFormat(requests[0], folded)) {
      if (turn.role === "assistant") assistantIds.add(messageIdOf(turn));
      index++;
      continue;
    }
    const { end, reply, live, notice } = folded;
    for (const { id, marker, batchSlot } of requests) {
      const effect: ApertureProjectedEffect = {
        id,
        target: marker.target,
        mode: marker.mode,
        op: marker.op,
        scope: marker.scope,
        label: marker.label,
        citedText: marker.citedText,
        start: marker.start,
        end: marker.end,
        replyId: reply ? messageIdOf(reply) : null,
        replyStreamKey: reply?.meta?.streamKey,
        replyText: apertureReplySlice(batchSlot, reply?.text ?? ""),
        batchSlot,
        streaming: reply ? reply.streaming === true : live,
        undone: undoneIds.has(id),
        notice,
      };
      const effects = effectsByMessageId.get(marker.target) ?? [];
      effects.push(effect);
      effectsByMessageId.set(marker.target, effects);
      chronological.push(effect);
    }
    // A note's reply is a passage of its own: a later edit can target it, and is folded like any other.
    if (reply && requests.some(({ marker }) => marker.mode === "attach")) assistantIds.add(messageIdOf(reply));
    for (const hidden of turns.slice(index, end)) hiddenTurnIds.add(hidden.id);
    index = end;
  }
  // A note shows its current version: its reply with every applied edit on that reply spliced in.
  const shown = chronological.map((effect) => {
    const edits = effect.mode === "attach" && effect.replyId ? effectsByMessageId.get(effect.replyId) : undefined;
    return edits ? { ...effect, replyText: currentApertureVersion(effect.replyText, edits) } : effect;
  });
  const byId = new Map(shown.map((effect) => [effect.id, effect]));
  for (const [target, effects] of effectsByMessageId) effectsByMessageId.set(target, effects.map((effect) => byId.get(effect.id)!));
  return { hiddenTurnIds, effectsByMessageId, effects: shown };
}

export const isAppliedReplace = (effect: ApertureProjectedEffect) =>
  effect.mode === "replace" && !effect.undone && effect.replyText.trim().length > 0;

export function apertureReplacements(
  effects: ReadonlyArray<ApertureProjectedEffect>,
): ApertureReplacement[] {
  return effects.filter(isAppliedReplace).map((effect) => ({
    citedText: effect.citedText,
    start: effect.start,
    replacement: effect.replyText,
  }));
}

const QUOTE_PAIRS = [
  ['"', '"'],
  ["'", "'"],
  ["“", "”"],
  ["«", "»"],
] as const;

function cleanReplacement(text: string, citedText: string): string {
  let cleaned = text.trim();
  const fence = /^```[^\n]*\n([\s\S]*?)\n```$/u.exec(cleaned);
  if (fence && !citedText.includes("```")) cleaned = fence[1]!.trim();
  for (const [open, close] of QUOTE_PAIRS) {
    const inner = cleaned.slice(open.length, -close.length);
    if (
      cleaned.length > open.length + close.length &&
      cleaned.startsWith(open) &&
      cleaned.endsWith(close) &&
      !inner.includes(open) &&
      !inner.includes(close)
    ) {
      cleaned = inner.trim();
    }
  }
  return cleaned;
}

function applyReplacement(markdown: string, patch: ApertureReplacement): string {
  const replacement = cleanReplacement(patch.replacement, patch.citedText);
  if (!replacement) return markdown;
  const span = locateCitedSpan(markdown, patch.citedText, patch.start);
  return span
    ? `${markdown.slice(0, span.start)}${replacement}${markdown.slice(span.end)}`
    : `${markdown.trimEnd()}\n\n${replacement}`;
}

export function applyApertureReplacements(
  originalMarkdown: string,
  patches: ReadonlyArray<ApertureReplacement>,
): string {
  return patches.reduce(applyReplacement, originalMarkdown);
}

export function apertureVersionSnapshots(
  originalMarkdown: string,
  patches: ReadonlyArray<ApertureReplacement>,
): string[] {
  const snapshots = [originalMarkdown];
  for (const patch of patches) snapshots.push(applyReplacement(snapshots.at(-1)!, patch));
  return snapshots;
}

/** A turn as the reader sees it now: its original text with every applied edit spliced in, in order. */
export const currentApertureVersion = (originalMarkdown: string, effects: ReadonlyArray<ApertureProjectedEffect>) =>
  apertureVersionSnapshots(originalMarkdown, apertureReplacements(effects)).at(-1)!;

/**
 * Places a selection made on what the reader sees in the current version of its turn, so text an
 * earlier edit wrote is as editable as the original. Null only when the quote is nowhere in it.
 */
export function selectionInVersion<
  S extends { readonly text: string; readonly start: number; readonly end: number; readonly context?: string | undefined; readonly markdown?: string | undefined },
>(selection: S, current: string): S | null {
  const span = reanchorQuote(current, { text: selection.text, start: selection.start, context: selection.context ?? "" });
  return span ? { ...selection, start: span.start, end: span.end, markdown: current } : null;
}

export interface ApertureScopedSelection {
  readonly scope: ApertureMarkerScope;
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

export function expandSelectionScope(
  markdown: string | undefined,
  selection: {
    readonly text: string;
    readonly start: number;
    readonly end: number;
    readonly context?: string | undefined;
  },
  scope: AperturePetalScope,
): ApertureScopedSelection {
  const { text, start, end } = selection;
  const phrase: ApertureScopedSelection = { scope: "phrase", text, start, end };
  if (!markdown) return phrase;
  // Quote plus surrounding context, so a repeated phrase and shifted offsets still find their place.
  const span = reanchorQuote(markdown, { text, start, context: selection.context ?? "" });
  if (!span) return phrase;
  // A selection that starts on a topic's title (a heading, a bold lead) acts on the whole topic.
  const topic = topicSpan(markdown, span);
  if (scope !== "section" && !topic) return { ...phrase, start: span.start, end: span.end };
  const section = topic ?? sectionSpan(markdown, span) ?? blockSpan(markdown, span);
  return {
    scope: "section",
    text: markdown.slice(section.start, section.end),
    start: section.start,
    end: section.end,
  };
}

export type ApertureMarkdownSegment =
  | { readonly kind: "markdown"; readonly text: string }
  | { readonly kind: "attach"; readonly effect: ApertureProjectedEffect };

export function buildAnchoredMarkdownSegments(
  markdown: string,
  attachEffects: ReadonlyArray<ApertureProjectedEffect>,
): ApertureMarkdownSegment[] {
  const blockEnds = markdownBlockEnds(markdown);
  const anchored = attachEffects
    .map((effect) => {
      const span = locateCitedSpan(markdown, effect.citedText, effect.start);
      const cut = span
        ? (blockEnds.find((end) => end >= span.end) ?? markdown.length)
        : markdown.length;
      return { effect, cut };
    })
    .toSorted((left, right) => left.cut - right.cut);
  const segments: ApertureMarkdownSegment[] = [];
  let from = 0;
  for (const { effect, cut } of anchored) {
    const text = markdown.slice(from, cut).replace(/^\n+|\s+$/gu, "");
    if (text) segments.push({ kind: "markdown", text });
    segments.push({ kind: "attach", effect });
    from = Math.max(from, cut);
  }
  const rest = markdown.slice(from).replace(/^\n+|\s+$/gu, "");
  if (rest) segments.push({ kind: "markdown", text: rest });
  return segments;
}

export const streamingApertureEffect = (effects: ReadonlyArray<ApertureProjectedEffect>) =>
  effects.findLast((effect) => effect.streaming && !effect.undone);

/** Overlays text streamed since the last projection onto the effects that are still arriving. */
export function withLiveApertureText(
  effects: ReadonlyArray<ApertureProjectedEffect>,
  live: string | null,
): ReadonlyArray<ApertureProjectedEffect> {
  const streaming = streamingApertureEffect(effects);
  if (live === null || !streaming) return effects;
  // Every edit of a streaming batch reads its own block from the one shared reply.
  return effects.map((effect) =>
    effect.streaming && !effect.undone && effect.replyStreamKey === streaming.replyStreamKey
      ? { ...effect, replyText: apertureReplySlice(effect.batchSlot, live) }
      : effect,
  );
}
