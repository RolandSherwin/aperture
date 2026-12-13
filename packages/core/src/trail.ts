/**
 * The flight recorder: a small ring buffer of plain events about each attempt to open the ring on a
 * selection, so a page can say in one line why no ring opened, and the reader can copy what happened.
 * Events carry lengths, ids, reasons and box numbers, never the text of a message; a crash keeps only
 * its error's name and first line.
 */
export type ApertureTrailKind = "boot" | "host" | "selection" | "trigger" | "timer" | "ring" | "crash" | "line";
export const APERTURE_TRAIL_KINDS: ReadonlyArray<ApertureTrailKind> = ["boot", "host", "selection", "trigger", "timer", "ring", "crash", "line"];

export type ApertureRingCloseCause = "blur" | "scrollOut" | "clickAway" | "escape" | "gone";

/** Why a finished selection got no ring, or got one nobody could use. */
export type ApertureNoRingWhy =
  | { readonly kind: "ringOff" }
  | { readonly kind: "dropped"; readonly cause: "short" | "controls" | "notReply" }
  | { readonly kind: "notMarked" }
  | { readonly kind: "notLoaded" }
  | { readonly kind: "closed"; readonly cause: ApertureRingCloseCause }
  | { readonly kind: "closedSoon"; readonly cause: ApertureRingCloseCause }
  | { readonly kind: "hidden"; readonly cause: "offscreen" | "zeroSize" | "transparent" | "invisible" | "covered"; readonly by?: string }
  | { readonly kind: "waiting"; readonly restarts: number }
  | { readonly kind: "crash"; readonly message: string; readonly stopped?: boolean; readonly reader?: boolean }
  | { readonly kind: "unknown" };

/** Where the line goes: just below the end of the selection, in the page's coordinates. */
export interface ApertureTrailSpot {
  readonly left: number;
  readonly top: number;
}

export interface ApertureTrailEvent {
  readonly at: number;
  readonly kind: ApertureTrailKind;
  /**
   * What happened, as a short machine word. For `selection`: `ended` (the reader finished one and it
   * was kept), `dropped` (finished, and not a passage to act on), `outside` (finished in the thread but
   * outside any reply the host marks), `unknownTurn` (finished in a marked reply this overlay was not
   * given), `reread` (read again on a scroll or change and kept), `lost` (read again and gone), `held`
   * (focus is in Aperture's own controls, so the passage stands). For `timer`: `started`, `restarted`,
   * `fired`. For `ring`: `open`, `placed`, `hidden`, `closed`, `off`, `handle`, `note`. For `trigger`:
   * the trigger in force.
   */
  readonly step: string;
  /** The same in a few plain words, for the copied trail. */
  readonly detail: string;
  /** How many times in a row this same event happened. */
  readonly times: number;
  readonly why?: ApertureNoRingWhy;
  readonly spot?: ApertureTrailSpot;
}

export interface ApertureTrailInput {
  readonly kind: ApertureTrailKind;
  readonly step: string;
  readonly detail: string;
  readonly why?: ApertureNoRingWhy;
  readonly spot?: ApertureTrailSpot;
}

/** What a copied trail always carries, however many events the buffer has let go. */
export interface ApertureTrailSnapshot {
  readonly events: ReadonlyArray<ApertureTrailEvent>;
  /** The latest event of each kind, kept even after the buffer has dropped it. */
  readonly latest: Readonly<Partial<Record<ApertureTrailKind, ApertureTrailEvent>>>;
  /** How many events of each kind the page has recorded, repeats included. */
  readonly counts: Readonly<Record<ApertureTrailKind, number>>;
}

export interface ApertureTrail {
  readonly record: (event: ApertureTrailInput) => void;
  readonly events: () => ReadonlyArray<ApertureTrailEvent>;
  readonly snapshot: () => ApertureTrailSnapshot;
  readonly subscribe: (listener: (event: ApertureTrailEvent) => void) => () => void;
}

export const APERTURE_TRAIL_LIMIT = 200;
/** How many events the copied trail carries. */
export const APERTURE_TRAIL_COPY_COUNT = 50;
/** Finished selections this close together are one gesture (two overlays reading the same drag). */
const GESTURE_MS = 100;
/** A ring put away sooner than this after it opened was never usable. */
export const APERTURE_RING_BRIEF_MS = 800;

export function createApertureTrail(options: { readonly now: () => number; readonly limit?: number }): ApertureTrail {
  const limit = options.limit ?? APERTURE_TRAIL_LIMIT;
  let events: ApertureTrailEvent[] = [];
  const latest: Partial<Record<ApertureTrailKind, ApertureTrailEvent>> = {};
  const counts = Object.fromEntries(APERTURE_TRAIL_KINDS.map((kind) => [kind, 0])) as Record<ApertureTrailKind, number>;
  const listeners = new Set<(event: ApertureTrailEvent) => void>();
  return {
    record: (input) => {
      const last = events.at(-1);
      const same = last && last.kind === input.kind && last.step === input.step && last.detail === input.detail;
      const event: ApertureTrailEvent = same
        ? { ...last, ...input, at: options.now(), times: last.times + 1 }
        : { ...input, at: options.now(), times: 1 };
      events = same ? [...events.slice(0, -1), event] : [...events.slice(-(limit - 1)), event];
      latest[input.kind] = event;
      counts[input.kind] += 1;
      for (const listener of listeners) listener(event);
    },
    events: () => events,
    snapshot: () => ({ events, latest: { ...latest }, counts: { ...counts } }),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

const FINISHED = new Set(["ended", "dropped", "outside", "unknownTurn"]);
/** A selection the reader finished: the moment from which the ring is expected. */
export const endsApertureSelection = (event: ApertureTrailEvent) => event.kind === "selection" && FINISHED.has(event.step);

/** A crash's message as the trail keeps it: the error's name and first line, never what follows. */
export function apertureCrashMessage(error: unknown): string {
  const name = error instanceof Error ? error.name : "Error";
  const message = error instanceof Error ? error.message : String(error);
  const first = message.split("\n", 1)[0]!.trim();
  return `${name}: ${first.length > 160 ? `${first.slice(0, 159)}…` : first}`;
}

/**
 * Why the ring did not open, or opened unusable, on the last selection the reader finished, from what
 * happened since; null when it opened and stayed, or when something stands at the selection by design
 * (the handle, a note that the text cannot be edited, or nothing at all under the `key` trigger).
 */
export function apertureNoRingWhy(events: ReadonlyArray<ApertureTrailEvent>): ApertureNoRingWhy | null {
  const last = events.findLastIndex(endsApertureSelection);
  if (last === -1) return null;
  // Every overlay on the page reads the same drag: take the whole gesture, and let the one that kept it speak.
  let start = last;
  const lastAt = events[last]!.at;
  for (let index = last - 1; index >= 0 && events[index]!.at >= lastAt - GESTURE_MS && events[index]!.at <= lastAt; index--) {
    if (endsApertureSelection(events[index]!)) start = index;
  }
  const since = events.slice(start);
  const crash = since.findLast((event) => event.kind === "crash");
  if (crash) return crash.why ?? { kind: "crash", message: crash.detail };
  const finished = since.filter(endsApertureSelection);
  if (!finished.some((event) => event.step === "ended")) {
    const first = finished.find((event) => event.step === "dropped") ?? finished[0]!;
    return first.why ?? (first.step === "outside" ? { kind: "notMarked" } : first.step === "unknownTurn" ? { kind: "notLoaded" } : { kind: "unknown" });
  }
  const open = since.findIndex((event) => event.kind === "ring" && event.step === "open");
  if (open !== -1) {
    const after = since.slice(open);
    const hidden = after.find((event) => event.kind === "ring" && event.step === "hidden");
    if (hidden?.why) return hidden.why;
    const closed = after.find((event) => event.kind === "ring" && event.step === "closed");
    const cause = closed?.why?.kind === "closed" ? closed.why.cause : null;
    if (closed && cause && cause !== "escape" && closed.at - since[open]!.at < APERTURE_RING_BRIEF_MS) return { kind: "closedSoon", cause };
    return null;
  }
  if (since.some((event) => event.kind === "ring" && event.step === "off")) return { kind: "ringOff" };
  // What stands at the selection now: the handle or a note is the ring working as set.
  let standing = false;
  let closed: ApertureNoRingWhy | null = null;
  for (const event of since) {
    if (event.kind === "ring" && (event.step === "handle" || event.step === "note")) [standing, closed] = [true, null];
    if (event.kind === "ring" && event.step === "closed") [standing, closed] = [false, event.why ?? { kind: "unknown" }];
    if (event.kind === "trigger" && event.step === "key") return null;
  }
  if (standing) return null;
  const restarts = since.filter((event) => event.kind === "timer" && event.step === "restarted").reduce((sum, event) => sum + event.times, 0);
  const fired = since.some((event) => event.kind === "timer" && event.step === "fired");
  if (restarts > 0 && !fired) return { kind: "waiting", restarts };
  return closed ?? { kind: "unknown" };
}

/**
 * When the auto trigger's pause starts again on the same finished selection before it ever ended, what
 * restarted it, in plain words; null when this is the pause's first start for that selection.
 */
export function apertureTimerRestartCause(events: ReadonlyArray<ApertureTrailEvent>): string | null {
  const start = events.findLastIndex(endsApertureSelection);
  if (start === -1) return null;
  const since = events.slice(start);
  const timer = since.findLastIndex((event) => event.kind === "timer");
  if (timer === -1 || since[timer]!.step === "fired") return null;
  const after = since.slice(timer + 1);
  const lost = after.findLast((event) => event.kind === "selection" && event.step === "lost");
  if (lost) return `the selection was read again and lost (${lost.detail})`;
  const closed = after.findLast((event) => event.kind === "ring" && event.step === "closed");
  return closed ? `the ring was put away (${closed.detail})` : "the selection moved to a different passage";
}

/** Where the last finished selection ended, for the line. */
export function apertureTrailSpot(events: ReadonlyArray<ApertureTrailEvent>): ApertureTrailSpot | null {
  return events.findLast((event) => event.spot !== undefined)?.spot ?? null;
}

/** A stored JSON value's shape: its keys and the type of each value, never a value itself. */
export function apertureJsonShape(raw: string | null): string {
  if (raw === null) return "nothing saved";
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return "not JSON";
  }
  const shape = (item: unknown, depth: number): string => {
    if (Array.isArray(item)) {
      const kinds = [...new Set(item.map((entry) => shape(entry, depth + 1)))];
      return `array(${item.length})${kinds.length ? ` of ${kinds.join(" | ")}` : ""}`;
    }
    if (item === null) return "null";
    if (typeof item !== "object") return typeof item;
    if (depth > 3) return "object";
    return `{ ${Object.entries(item as Record<string, unknown>).map(([key, entry]) => `${key}: ${shape(entry, depth + 1)}`).join(", ")} }`;
  };
  return shape(value, 0);
}

/** The facts a copied trail heads with, which the page reads at the moment of copying. */
export interface ApertureTrailFacts {
  readonly build: string;
  /** The Trigger in force, from the saved Ring config. */
  readonly trigger: string;
  /** The saved Ring config's shape: keys and types only. */
  readonly settings: string;
  readonly whyLine: boolean;
}

/**
 * The trail as plain text: first the facts that name the build and the setup, which no number of
 * re-reads can push out, then the last `count` events.
 */
export function apertureTrailText(snapshot: ApertureTrailSnapshot, facts: ApertureTrailFacts, now: number, count = APERTURE_TRAIL_COPY_COUNT): string {
  const { events, latest, counts } = snapshot;
  const shown = events.slice(-count);
  const first = shown[0]?.at ?? now;
  const fact = (kind: ApertureTrailKind) => {
    const event = latest[kind];
    return event ? `${event.detail} (${new Date(event.at).toISOString()})` : "none recorded";
  };
  const lines = shown.map((event) => {
    const offset = `+${((event.at - first) / 1000).toFixed(3)}s`;
    const times = event.times > 1 ? ` (×${event.times})` : "";
    return `${offset} ${event.kind} ${event.step}: ${event.detail}${times}`;
  });
  return [
    "Aperture trail: lengths, ids, reasons and boxes; no selected or message text, except what an error's first line may quote.",
    `Build: ${facts.build}`,
    `Copied: ${new Date(now).toISOString()}`,
    `Latest boot: ${fact("boot")}`,
    `Host: ${fact("host")}`,
    `Trigger: ${facts.trigger}`,
    `Why line: ${facts.whyLine ? "on" : "off"}`,
    `Saved settings: ${facts.settings}`,
    `Latest crash: ${fact("crash")}`,
    `Events by kind: ${APERTURE_TRAIL_KINDS.map((kind) => `${kind} ${counts[kind]}`).join(", ")}`,
    `Last ${shown.length} of ${events.length} kept events, from ${new Date(first).toISOString()}:`,
    ...lines,
  ].join("\n");
}
