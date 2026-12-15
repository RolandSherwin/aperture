import type { ApertureTurn } from "@aperture/core";
import { describe, expect, it } from "vitest";

import { createReplayFeed, ReplayGapError } from "./replayFeed";
import { parseReplayTrace, pickReplayTrace, ReplayTraceError } from "./trace";

const TRACE = {
  version: 1,
  title: "Small",
  turns: [
    { id: "u", role: "user", text: "Why cache?" },
    { id: "a", role: "assistant", text: "Because reads repeat." },
  ],
  exchanges: [
    {
      prompt: "Condense it.",
      reply: [
        { afterMs: 100, text: "Reads " },
        { afterMs: 250, text: "repeat." },
      ],
    },
  ],
  script: [
    { atMs: 0, kind: "select", turnId: "a", quote: "reads repeat" },
    { atMs: 500, kind: "click", target: "petal:condense", shift: true },
    { atMs: 900, kind: "end" },
  ],
};

/** A clock that only moves when the test says so. */
function manualClock() {
  const timers: { at: number; run: () => void }[] = [];
  return {
    setTimeout: (run: () => void, ms: number) => void timers.push({ at: ms, run }),
    runAll: () => {
      for (const timer of timers.sort((a, b) => a.at - b.at)) timer.run();
    },
    count: () => timers.length,
  };
}

describe("replay trace format", () => {
  it("reads a well-formed trace", () => {
    const trace = parseReplayTrace(TRACE);
    expect(trace.script.map((step) => step.kind)).toEqual(["select", "click", "end"]);
    expect(trace.exchanges[0]!.reply.map((chunk) => chunk.afterMs)).toEqual([100, 250]);
  });

  it("names the bad field of a malformed trace", () => {
    const bad = { ...TRACE, turns: [{ id: "u", role: "robot", text: "Hi" }] };
    expect(() => parseReplayTrace(bad)).toThrow(ReplayTraceError);
    expect(() => parseReplayTrace(bad)).toThrow('Trace field `turns[0].role` must be "user" or "assistant".');
    expect(() => parseReplayTrace({ ...TRACE, script: [{ atMs: 0, kind: "click", target: "ring" }, { atMs: 1, kind: "end" }] })).toThrow(
      'Trace field `script[0].target` must be "petal:<action id>", "queue:send" or "control:<name>".',
    );
    expect(() => parseReplayTrace({ ...TRACE, script: [{ atMs: 0, kind: "deselect" }] })).toThrow(
      'Trace field `script[0].kind` must be "end" on the last step.',
    );
  });

  it("names the valid traces when asked for an unknown one", () => {
    expect(() => pickReplayTrace("demo")).toThrow('No trace named "demo". Valid traces: rewrite, batch, diagram, customise, skins, edit-prompt, variants, topic, note, reselect.');
  });

  it("reads hover and type steps on named controls, and keeps the next step until typing ends", () => {
    const script = [
      { atMs: 0, kind: "hover", target: "petal:condense" },
      { atMs: 100, kind: "click", target: "control:Edit Condense action" },
      { atMs: 200, kind: "type", target: "control:Action prompt", text: "Short.", charMs: 10 },
      { atMs: 260, kind: "click", target: "control:Run once" },
      { atMs: 900, kind: "end" },
    ];
    expect(parseReplayTrace({ ...TRACE, script }).script.map((step) => step.kind)).toEqual(["hover", "click", "type", "click", "end"]);
    expect(() => parseReplayTrace({ ...TRACE, script: script.map((step, i) => (i === 3 ? { ...step, atMs: 250 } : step)) })).toThrow(
      "Trace field `script[3].atMs` must be at or after the previous step ends (260 ms).",
    );
    expect(() => parseReplayTrace({ ...TRACE, script: script.map((step, i) => (i === 2 ? { ...step, charMs: 0 } : step)) })).toThrow(
      "Trace field `script[2].charMs` must be a whole number of milliseconds above 0.",
    );
  });

  it("bundles six traces, each a 6 to 20 second script with a recorded reply for every prompt it sends", () => {
    for (const name of ["rewrite", "batch", "diagram", "customise", "skins", "edit-prompt", "variants"]) {
      const { trace } = pickReplayTrace(name);
      expect(trace.exchanges.length).toBe(name === "customise" || name === "skins" ? 0 : 1);
      expect(trace.script.at(-1)!.atMs).toBeGreaterThanOrEqual(6000);
      expect(trace.script.at(-1)!.atMs).toBeLessThanOrEqual(20000);
    }
  });
});

describe("replay feed", () => {
  it("fails loudly on an unrecorded prompt, quoting it in full, and appends nothing", () => {
    const { feed, send } = createReplayFeed(parseReplayTrace(TRACE), manualClock());
    let seen: ReadonlyArray<ApertureTurn> = [];
    feed.subscribe((turns) => (seen = turns));
    expect(() => send("Zoom in on it.")).toThrow(ReplayGapError);
    expect(() => send("Zoom in on it.")).toThrow("No recorded reply for this prompt (the trace records 1 exchange):\nZoom in on it.");
    expect(seen.map((turn) => turn.id)).toEqual(["u", "a"]);
  });

  it("streams a recorded reply chunk by chunk on the clock, then ends it", () => {
    const clock = manualClock();
    const { feed, send } = createReplayFeed(parseReplayTrace(TRACE), clock);
    const states: string[] = [];
    feed.subscribe((turns) => {
      const last = turns.at(-1)!;
      states.push(`${turns.length}:${last.id}:${JSON.stringify(last.text)}:${last.streaming === true}`);
    });
    send("Condense it.\r\n  ");
    expect(clock.count()).toBe(2);
    clock.runAll();
    expect(states).toEqual([
      '2:a:"Because reads repeat.":false',
      '4:replay-assistant-1:"":true',
      '4:replay-assistant-1:"Reads ":true',
      '4:replay-assistant-1:"Reads repeat.":false',
    ]);
  });
});
