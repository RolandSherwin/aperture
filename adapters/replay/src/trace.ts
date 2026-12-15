import batch from "../traces/batch.json";
import customise from "../traces/customise.json";
import diagram from "../traces/diagram.json";
import editPrompt from "../traces/edit-prompt.json";
import note from "../traces/note.json";
import reselect from "../traces/reselect.json";
import rewrite from "../traces/rewrite.json";
import skins from "../traces/skins.json";
import topic from "../traces/topic.json";
import variants from "../traces/variants.json";

/** A conversation turn as recorded: the thread the page opens on. */
export interface ReplayTurn {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
}

/** One piece of a recorded reply; `afterMs` counts from the moment the prompt was sent. */
export interface ReplayChunk {
  readonly afterMs: number;
  readonly text: string;
}

/** A prompt the ring sent while recording, and the reply that came back to it. */
export interface ReplayExchange {
  readonly prompt: string;
  readonly reply: ReadonlyArray<ReplayChunk>;
}

/**
 * A control, named the way the page marks it: `petal:<action id>` is that action on the ring,
 * `queue:send` is the queue tray's send button, and `control:<name>` is any other Aperture control
 * by the name a viewer reads on it (its aria-label, else its text): `control:Customize actions`,
 * `control:Lens`, `control:Edit Condense action`, `control:Run once`, `control:Table`.
 */
export type ReplayTarget = `petal:${string}` | "queue:send" | `control:${string}`;

/** What scripted play does, at `atMs` after it starts. */
export type ScriptStep =
  | { readonly atMs: number; readonly kind: "select"; readonly turnId: string; readonly quote: string }
  | { readonly atMs: number; readonly kind: "click"; readonly target: ReplayTarget; readonly shift?: boolean }
  /** The pointer rests on a control without pressing it: a petal shows its pencil, Diagram fans out its variants. */
  | { readonly atMs: number; readonly kind: "hover"; readonly target: ReplayTarget }
  /** Types `text` at the end of a text field, one character every `charMs` (default TYPE_CHAR_MS), as a person would. */
  | { readonly atMs: number; readonly kind: "type"; readonly target: ReplayTarget; readonly text: string; readonly charMs?: number }
  | { readonly atMs: number; readonly kind: "deselect" }
  | { readonly atMs: number; readonly kind: "end" };

export interface ReplayTrace {
  readonly version: 1;
  readonly title: string;
  readonly turns: ReadonlyArray<ReplayTurn>;
  readonly exchanges: ReadonlyArray<ReplayExchange>;
  readonly script: ReadonlyArray<ScriptStep>;
}

/** A trace file that does not have the recorded shape; the message names the bad field. */
export class ReplayTraceError extends Error {
  override readonly name = "ReplayTraceError";
}

type Obj = Readonly<Record<string, unknown>>;
const isObj = (value: unknown): value is Obj => typeof value === "object" && value !== null && !Array.isArray(value);
const fail = (field: string, expected: string): never => {
  throw new ReplayTraceError(`Trace field \`${field}\` must be ${expected}.`);
};
const obj = (value: unknown, field: string): Obj => (isObj(value) ? value : fail(field, "an object"));
const list = (value: unknown, field: string): ReadonlyArray<unknown> => (Array.isArray(value) ? value : fail(field, "an array"));
const text = (value: unknown, field: string, nonEmpty = true): string =>
  typeof value === "string" && (!nonEmpty || value.length > 0) ? value : fail(field, nonEmpty ? "a non-empty string" : "a string");
const time = (value: unknown, field: string): number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fail(field, "a whole number of milliseconds, 0 or more");

/** The id the replay feed gives the reply to the n-th prompt sent (1-based). */
export const replayReplyId = (n: number) => `replay-assistant-${n}`;

/** How long typing one character takes when a `type` step names no `charMs`. */
export const TYPE_CHAR_MS = 28;

const TARGET = /^(?:petal:[a-zA-Z0-9_-]{1,48}|queue:send|control:[^\n]{1,64})$/u;
const TARGET_FORMAT = '"petal:<action id>", "queue:send" or "control:<name>"';
const target = (value: unknown, field: string): ReplayTarget =>
  typeof value === "string" && TARGET.test(value) ? (value as ReplayTarget) : fail(field, TARGET_FORMAT);

function parseTurn(raw: unknown, field: string): ReplayTurn {
  const turn = obj(raw, field);
  const role = turn["role"] === "user" || turn["role"] === "assistant" ? turn["role"] : fail(`${field}.role`, '"user" or "assistant"');
  return { id: text(turn["id"], `${field}.id`), role, text: text(turn["text"], `${field}.text`) };
}

function parseExchange(raw: unknown, field: string): ReplayExchange {
  const exchange = obj(raw, field);
  const chunks = list(exchange["reply"], `${field}.reply`);
  if (chunks.length === 0) fail(`${field}.reply`, "a non-empty array");
  let previous = 0;
  const reply = chunks.map((chunk, index) => {
    const at = `${field}.reply[${index}]`;
    const entry = obj(chunk, at);
    const afterMs = time(entry["afterMs"], `${at}.afterMs`);
    if (afterMs < previous) fail(`${at}.afterMs`, `at or after the previous chunk (${previous} ms)`);
    previous = afterMs;
    return { afterMs, text: text(entry["text"], `${at}.text`) };
  });
  return { prompt: text(exchange["prompt"], `${field}.prompt`), reply };
}

function parseStep(raw: unknown, field: string, assistantIds: ReadonlySet<string>): ScriptStep {
  const step = obj(raw, field);
  const atMs = time(step["atMs"], `${field}.atMs`);
  switch (step["kind"]) {
    case "select": {
      const turnId = text(step["turnId"], `${field}.turnId`);
      if (!assistantIds.has(turnId)) fail(`${field}.turnId`, "the id of an assistant turn in `turns`, or `replay-assistant-<n>`, the reply to the n-th exchange sent");
      return { atMs, kind: "select", turnId, quote: text(step["quote"], `${field}.quote`) };
    }
    case "click": {
      const on = target(step["target"], `${field}.target`);
      const shift = step["shift"];
      if (shift === undefined) return { atMs, kind: "click", target: on };
      return { atMs, kind: "click", target: on, shift: typeof shift === "boolean" ? shift : fail(`${field}.shift`, "true or false") };
    }
    case "hover":
      return { atMs, kind: "hover", target: target(step["target"], `${field}.target`) };
    case "type": {
      const on = target(step["target"], `${field}.target`);
      const typed = text(step["text"], `${field}.text`);
      const charMs = step["charMs"];
      if (charMs === undefined) return { atMs, kind: "type", target: on, text: typed };
      return { atMs, kind: "type", target: on, text: typed, charMs: typeof charMs === "number" && Number.isInteger(charMs) && charMs > 0 ? charMs : fail(`${field}.charMs`, "a whole number of milliseconds above 0") };
    }
    case "deselect":
      return { atMs, kind: "deselect" };
    case "end":
      return { atMs, kind: "end" };
    default:
      return fail(`${field}.kind`, '"select", "click", "hover", "type", "deselect" or "end"');
  }
}

/** Reads a trace file; anything off-format throws a ReplayTraceError naming the field. */
export function parseReplayTrace(raw: unknown): ReplayTrace {
  const trace = obj(raw, "trace");
  if (trace["version"] !== 1) fail("version", "1");
  const turns = list(trace["turns"], "turns").map((turn, index) => parseTurn(turn, `turns[${index}]`));
  const ids = new Set<string>();
  for (const [index, turn] of turns.entries()) {
    if (ids.has(turn.id)) fail(`turns[${index}].id`, `unique (\`${turn.id}\` repeats)`);
    ids.add(turn.id);
  }
  const exchanges = list(trace["exchanges"], "exchanges").map((exchange, index) => parseExchange(exchange, `exchanges[${index}]`));
  // a selection can also land in a reply the script sent (a finished note): replayFeed names it replay-assistant-<n>
  const assistantIds = new Set([...turns.filter((turn) => turn.role === "assistant").map((turn) => turn.id), ...exchanges.map((_, index) => replayReplyId(index + 1))]);
  const steps = list(trace["script"], "script");
  let previous = 0;
  const script = steps.map((raw, index) => {
    const step = parseStep(raw, `script[${index}]`, assistantIds);
    if (step.atMs < previous) fail(`script[${index}].atMs`, `at or after the previous step ends (${previous} ms)`);
    if ((step.kind === "end") !== (index === steps.length - 1)) fail(`script[${index}].kind`, index === steps.length - 1 ? '"end" on the last step' : 'not "end" before the last step');
    previous = step.kind === "type" ? step.atMs + [...step.text].length * (step.charMs ?? TYPE_CHAR_MS) : step.atMs;
    return step;
  });
  if (script.length === 0) fail("script", "a non-empty array ending in an \"end\" step");
  return { version: 1, title: text(trace["title"], "title"), turns, exchanges, script };
}

/** The recorded traces, bundled into the page so a replay needs no network. */
export const TRACES = { rewrite, batch, diagram, customise, skins, "edit-prompt": editPrompt, variants, topic, note, reselect } as const satisfies Record<string, unknown>;
export type ReplayTraceName = keyof typeof TRACES;
export const REPLAY_TRACE_NAMES = Object.keys(TRACES) as ReadonlyArray<ReplayTraceName>;

/** The trace a `?trace=` value names: none means `rewrite`; an unknown name lists the valid ones. */
export function pickReplayTrace(name: string | null): { readonly name: ReplayTraceName; readonly trace: ReplayTrace } {
  const picked = name ?? "rewrite";
  if (!(REPLAY_TRACE_NAMES as ReadonlyArray<string>).includes(picked)) {
    throw new ReplayTraceError(`No trace named "${picked}". Valid traces: ${REPLAY_TRACE_NAMES.join(", ")}.`);
  }
  return { name: picked as ReplayTraceName, trace: parseReplayTrace(TRACES[picked as ReplayTraceName]) };
}
