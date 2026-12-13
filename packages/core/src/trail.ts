/**
 * The flight recorder: a small ring buffer of plain events about each attempt to open the ring on a
 * selection, so a page can say in one line why no ring opened, and the reader can copy what happened.
 * Events carry lengths, ids, reasons and box numbers, never the text of a message.
 */
export type ApertureTrailKind = "boot" | "host" | "selection" | "trigger" | "timer" | "ring" | "crash" | "line";

/** Why a finished selection got no ring. */
export type ApertureNoRingWhy =
  | { readonly kind: "ringOff" }
  | { readonly kind: "dropped"; readonly cause: "short" | "controls" | "notReply" }
  | { readonly kind: "closed"; readonly cause: "blur" | "scrollOut" | "clickAway" | "escape" | "gone" }
  | { readonly kind: "waiting"; readonly restarts: number }
  | { readonly kind: "crash"; readonly message: string }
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
   * was kept), `dropped` (finished, and not a passage to act on), `reread` (read again on a scroll or
   * change and kept), `lost` (read again and gone). For `timer`: `started`, `restarted`, `fired`. For
   * `ring`: `open`, `closed`, `off`, `handle`, `note`. For `trigger`: the trigger in force.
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

export interface ApertureTrail {
  readonly record: (event: ApertureTrailInput) => void;
  readonly events: () => ReadonlyArray<ApertureTrailEvent>;
  readonly subscribe: (listener: (event: ApertureTrailEvent) => void) => () => void;
}

export const APERTURE_TRAIL_LIMIT = 200;
/** How many events the copied trail carries. */
export const APERTURE_TRAIL_COPY_COUNT = 50;

export function createApertureTrail(options: { readonly now: () => number; readonly limit?: number }): ApertureTrail {
  const limit = options.limit ?? APERTURE_TRAIL_LIMIT;
  let events: ApertureTrailEvent[] = [];
  const listeners = new Set<(event: ApertureTrailEvent) => void>();
  return {
    record: (input) => {
      const last = events.at(-1);
      const same = last && last.kind === input.kind && last.step === input.step && last.detail === input.detail;
      const event: ApertureTrailEvent = same
        ? { ...last, ...input, at: options.now(), times: last.times + 1 }
        : { ...input, at: options.now(), times: 1 };
      events = same ? [...events.slice(0, -1), event] : [...events.slice(-(limit - 1)), event];
      for (const listener of listeners) listener(event);
    },
    events: () => events,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** A selection the reader finished: the moment from which the ring is expected. */
export const endsApertureSelection = (event: ApertureTrailEvent) =>
  event.kind === "selection" && (event.step === "ended" || event.step === "dropped");

/**
 * Why the ring did not open on the last selection the reader finished, from what happened since; null
 * when it opened, or when something stands at the selection by design (the handle, a note that the
 * text cannot be edited, or nothing at all under the `key` trigger).
 */
export function apertureNoRingWhy(events: ReadonlyArray<ApertureTrailEvent>): ApertureNoRingWhy | null {
  const start = events.findLastIndex(endsApertureSelection);
  if (start === -1) return null;
  const since = events.slice(start);
  const crash = since.findLast((event) => event.kind === "crash");
  if (crash) return crash.why ?? { kind: "crash", message: crash.detail };
  if (since[0]!.step === "dropped") return since[0]!.why ?? { kind: "unknown" };
  if (since.some((event) => event.kind === "ring" && event.step === "open")) return null;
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

/** The last `count` events as plain text, the build first, so a pasted trail names the build it came from. */
export function apertureTrailText(events: ReadonlyArray<ApertureTrailEvent>, build: string, now: number, count = APERTURE_TRAIL_COPY_COUNT): string {
  const shown = events.slice(-count);
  const first = shown[0]?.at ?? now;
  const lines = shown.map((event) => {
    const offset = `+${((event.at - first) / 1000).toFixed(3)}s`;
    const times = event.times > 1 ? ` (×${event.times})` : "";
    return `${offset} ${event.kind} ${event.step}: ${event.detail}${times}`;
  });
  const header = `Aperture trail · build ${build} · copied ${new Date(now).toISOString()} · ${shown.length} of ${events.length} events from ${new Date(first).toISOString()}`;
  return [header, ...lines].join("\n");
}
