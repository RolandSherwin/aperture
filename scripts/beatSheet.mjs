// The Beat sheet beside a hooked trace (adapters/replay/traces/<trace>.beats.json): one line per
// beat saying what the viewer must understand at that moment, and the subjects the hook stage
// frames for it. A beat names the script moment it starts at (its anchor), so the trace script stays
// the one home of times; the hook stage resolves anchors to ms. A beat runs until the next beat
// starts; the last runs to the clip's end.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * The subjects a beat can frame.
 * - passage: the quote of the select step in play
 * - pointer: the drawn pointer
 * - ring: the Ring
 * - press: the control the next click presses
 * - queue: the Queue tray
 * - result: the edited turn's change
 */
export const BEAT_SUBJECTS = ["passage", "pointer", "ring", "press", "queue", "result"];

const VERSION = 2;
const MAX_LINE_CHARS = 90;

/** The repo-relative path of `trace`'s beat sheet. */
const beatSheetPath = (trace) => `adapters/replay/traces/${trace}.beats.json`;

/** Reads and validates `trace`'s beat sheet under `root`; a missing file throws naming the path. */
export function readBeatSheet(root, trace) {
  const path = beatSheetPath(trace);
  const file = join(root, path);
  if (!existsSync(file)) {
    throw new Error(`beat sheet ${path} is missing: each hooked trace needs a beat sheet beside it (adapters/replay/traces/<trace>.beats.json).`);
  }
  let json;
  try {
    json = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new Error(`beat sheet ${path}: not valid JSON (${error.message})`);
  }
  return parseBeatSheet(json, path);
}

/**
 * A beat's anchor, the script moment it starts at:
 * - "start": the clip's first frame (the first beat's anchor, and only its)
 * - { reach: i }: when the hand starts moving onto script step i (a select or a click)
 * - { after: i }: script step i's time
 * - "landed": when the change has landed (the send click plus the longest reply)
 * @typedef {"start" | "landed" | Readonly<{ reach: number }> | Readonly<{ after: number }>} BeatAnchor
 */

/**
 * Validates a beat sheet read from `source` and returns `{ beats: [{ at, line, frame }] }`, frozen.
 * Only the shape is checked here; the hook stage checks each anchor against the trace's script.
 * Anything off-format throws an Error naming the file and the field.
 * @param {unknown} value
 * @param {string} source
 * @returns {Readonly<{ beats: ReadonlyArray<Readonly<{ at: BeatAnchor, line: string, frame: ReadonlyArray<string> }>> }>}
 */
export function parseBeatSheet(value, source) {
  const fail = (field, expected) => {
    throw new Error(`beat sheet ${source}: \`${field}\` must be ${expected}`);
  };
  const isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
  if (!isObj(value)) fail("(root)", "an object");
  if (value.version !== VERSION) fail("version", `${VERSION}`);
  if (!Array.isArray(value.beats) || value.beats.length === 0) fail("beats", "a non-empty array");
  const beats = value.beats.map((beat, index) => {
    const field = `beats[${index}]`;
    if (!isObj(beat)) fail(field, "an object");
    const { at, line, frame } = beat;
    const anchor = '"start", "landed", { "reach": <script step> } or { "after": <script step> }';
    if (index === 0 && at !== "start") fail(`${field}.at`, '"start" (the first beat starts the clip)');
    if (index > 0 && at === "start") fail(`${field}.at`, `not "start" (only the first beat starts the clip): ${anchor}`);
    if (isObj(at)) {
      const keys = Object.keys(at);
      if (keys.length !== 1 || !["reach", "after"].includes(keys[0])) fail(`${field}.at`, anchor);
      if (!Number.isInteger(at[keys[0]]) || at[keys[0]] < 0) fail(`${field}.at.${keys[0]}`, "a script step index (a whole number from 0)");
    } else if (at !== "start" && at !== "landed") fail(`${field}.at`, anchor);
    if (typeof line !== "string" || line.length === 0) fail(`${field}.line`, "a non-empty string");
    if (line.trim() !== line) fail(`${field}.line`, "trimmed (no leading or trailing whitespace)");
    if (line.length > MAX_LINE_CHARS) fail(`${field}.line`, `at most ${MAX_LINE_CHARS} characters (it has ${line.length})`);
    if (!Array.isArray(frame) || frame.length === 0) fail(`${field}.frame`, "a non-empty array");
    const seen = new Set();
    for (const [n, subject] of frame.entries()) {
      if (!BEAT_SUBJECTS.includes(subject)) fail(`${field}.frame[${n}]`, `one of ${BEAT_SUBJECTS.join(", ")}`);
      if (seen.has(subject)) fail(`${field}.frame[${n}]`, `distinct (\`${subject}\` repeats)`);
      seen.add(subject);
    }
    return Object.freeze({ at: isObj(at) ? Object.freeze({ ...at }) : at, line, frame: Object.freeze([...frame]) });
  });
  return Object.freeze({ beats: Object.freeze(beats) });
}

/** The index of the beat in play at `t` ms in resolved `beats` ({ atMs }): the last whose atMs <= t. */
export function beatAt(beats, t) {
  let index = 0;
  while (index + 1 < beats.length && beats[index + 1].atMs <= t) index += 1;
  return index;
}
