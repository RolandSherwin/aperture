import { describe, expect, it } from "vitest";

import {
  APERTURE_RING_START,
  APERTURE_RING_TRANSITIONS,
  type ApertureRingEvent,
  type ApertureRingState,
  passagePhase,
  recitedEdit,
  shownWhileStreaming,
  ringNext,
} from "./lifecycle.ts";
import { parseApertureMarker, splitAperturePrompt } from "./codec.ts";
import { formatApertureBatchPrompt } from "./queue.ts";

// The oracle is the owner's own rules for the ring, written here as checks on a run of events, not
// read from the transition table: the ring belongs to its selection; it closes on Escape, a click away,
// a new selection, the passage leaving the view or the window losing focus; never orphaned.
const PASSAGES = ["a", "b", "c"];
const PUT_AWAY = new Set(["escape", "clickAway", "scrollOut", "blur", "act"]);

function seeded(seed: number) {
  let x = seed;
  return () => {
    x = (x * 1103515245 + 12345) % 2 ** 31;
    return x / 2 ** 31;
  };
}

function randomEvent(random: () => number): ApertureRingEvent {
  const pick = <T,>(items: ReadonlyArray<T>) => items[Math.floor(random() * items.length)]!;
  const type = pick(["select", "select", "deselect", "open", "open", "escape", "clickAway", "scrollOut", "blur", "act"] as const);
  if (type === "select") return { type, passage: pick(PASSAGES) };
  if (type === "open") return { type, fromHandle: random() < 0.5 };
  return { type };
}

/** Runs events and returns the first rule the ring breaks, or null. */
function breaksARule(events: ReadonlyArray<ApertureRingEvent>, transitions = APERTURE_RING_TRANSITIONS): string | null {
  let state: ApertureRingState = APERTURE_RING_START;
  let selection: string | null = null;
  let away: string | null = null;
  for (const [step, event] of events.entries()) {
    const fail = (rule: string) => `${rule} (step ${step + 1})`;
    const before = state;
    state = ringNext(state, event, transitions);
    if (event.type === "select") {
      if (event.passage !== selection) away = null;
      selection = event.passage;
    }
    if (event.type === "deselect") selection = null;
    if (PUT_AWAY.has(event.type) && before.kind !== "none") away = selection;
    const shown = state.kind === "none" ? null : state.passage;
    if (selection === null && state.kind !== "none") return fail("the ring shows with nothing selected");
    if (shown !== null && shown !== selection) return fail("the ring stands at a passage that is not the selection");
    if (PUT_AWAY.has(event.type) && state.kind !== "none") return fail(`${event.type} left the ring showing`);
    if (selection !== null && selection === away && state.kind !== "none") return fail("a passage put away came back while still selected");
    if (selection !== null && selection !== away && state.kind === "none") return fail("a selection shows nothing though it was never put away");
    if (event.type === "open" && before.kind === "selected" && state.kind !== "open") return fail("open did not open the ring on its selection");
    if (state.kind === "open" && before.kind !== "open" && event.type !== "open") return fail("the ring opened without being asked");
    if (event.type === "select" && before.kind === "open" && before.passage === event.passage && state.kind !== "open") return fail("the same selection read again (a scroll) closed the ring");
    if (event.type === "select" && event.passage !== (before.kind === "none" ? null : before.passage) && event.passage !== away && state.kind !== "selected") return fail("a new selection did not replace what stood before");
  }
  return null;
}

const RUNS = Array.from({ length: 400 }, (_, run) => {
  const random = seeded(run + 1);
  return Array.from({ length: 40 }, () => randomEvent(random));
});
const firstBreak = (transitions = APERTURE_RING_TRANSITIONS) => {
  for (const run of RUNS) {
    const broken = breaksARule(run, transitions);
    // The run is named in the failure, so a broken rule can be replayed by hand.
    if (broken) return `${broken} after ${run.map((event) => (event.type === "select" ? `select ${event.passage}` : event.type)).join(", ")}`;
  }
  return null;
};

describe("the ring's lifecycle", () => {
  it("keeps every rule over many random runs of select, open, scroll, blur, Escape, click away and act", () => {
    const broken = firstBreak();
    if (broken) throw new Error(broken);
  });

  it("notices when any transition is broken: every changed cell of the table breaks a rule", () => {
    const values = ["keep", "open", "putAway", "none"] as const;
    // The one pair the code treats alike by design: an open ring asked to open stays open.
    const alike = (kind: string, a: string, b: string) => kind === "open" && new Set([a, b]).size === 2 && [a, b].every((v) => v === "keep" || v === "open");
    const survivors: string[] = [];
    for (const kind of ["selected", "open"] as const) {
      for (const [event, value] of Object.entries(APERTURE_RING_TRANSITIONS[kind])) {
        for (const other of values) {
          if (other === value || alike(kind, value, other)) continue;
          const mutant = { ...APERTURE_RING_TRANSITIONS, [kind]: { ...APERTURE_RING_TRANSITIONS[kind], [event]: other } };
          if (firstBreak(mutant) === null) survivors.push(`${kind}.${event}: ${value} → ${other}`);
        }
      }
    }
    expect(survivors).toEqual([]);
  });
});

describe("a passage's phase", () => {
  const effect = { streaming: false, undone: false, notice: null, replyText: "new text" };
  it("reads working, landed for a moment, then settled; failed without a reply; undone over everything", () => {
    expect(passagePhase({ ...effect, streaming: true }, null)).toBe("working");
    expect(passagePhase(effect, 100)).toBe("landed");
    expect(passagePhase(effect, 5_000)).toBe("settled");
    expect(passagePhase({ ...effect, replyText: "", notice: "stopped" }, null)).toBe("failed");
    expect(passagePhase({ ...effect, undone: true }, 100)).toBe("undone");
  });
});

describe("an edit held behind another on the same passage", () => {
  const original = "Intro line.\n\nThe worker leases the job for thirty seconds.\n\nClosing line.";
  const [held] = splitAperturePrompt(
    formatApertureBatchPrompt([
      {
        targetId: "m1",
        op: "condense",
        label: "Condense",
        mode: "replace",
        scope: "phrase",
        citedText: "The worker leases the job for thirty seconds.",
        start: 13,
        end: 58,
        instruction: "Condense it.",
        formattedCitation: "> The worker leases the job for thirty seconds.\n\n",
      },
    ]),
  )!;
  it("acts on what the first edit wrote in its place once that edit has landed", () => {
    const written = "A worker holds each job for thirty seconds, and no one else can take it.";
    const current = original.replace("The worker leases the job for thirty seconds.", written);
    const next = recitedEdit(held!, current, written)!;
    expect(next.citedText).toBe(written);
    expect(parseApertureMarker(next.prompt)?.citedText).toBe(written);
  });
  it("keeps its own quote while the passage still holds it, and gives up when it can follow neither", () => {
    expect(recitedEdit(held!, original, "anything")).toBe(held);
    expect(recitedEdit(held!, "Something else entirely.", "Not here either.")).toBeNull();
  });
});

describe("what of a reply shows while it streams", () => {
  const preamble = "Reading the thread first.";
  const answer = "A worker leases the job for thirty seconds.\n\nIf the worker finishes, the queue deletes it.";
  const prefixes = (text: string) => Array.from({ length: text.length + 1 }, (_, n) => text.slice(0, n));
  it("never shows a one-line preamble, at any point of its stream", () => {
    for (const part of prefixes(preamble)) expect(shownWhileStreaming(part, false)).toBe("");
  });
  it("shows the first paragraph once it is finished and before the second is whole, then all of it once the run ends", () => {
    const shown = new Set(prefixes(answer).map((part) => shownWhileStreaming(part, false)));
    expect(shown).toContain("A worker leases the job for thirty seconds.");
    expect([...shown].some((text) => text.includes("the queue deletes it"))).toBe(false);
    expect(shownWhileStreaming(answer, true)).toBe(answer);
  });
});
