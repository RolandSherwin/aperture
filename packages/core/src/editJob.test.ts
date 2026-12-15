import { describe, expect, it } from "vitest";

import {
  APERTURE_EDIT_JOB_PHASES,
  type ApertureEditJob,
  type ApertureEditJobEvent,
  apertureEditJobNext,
  createApertureEditJob,
  isApertureEditJobLive,
} from "./editJob.ts";

const fresh = () => createApertureEditJob({ id: "j1", targetId: "a1", runner: "inline", output: "replace" });
const run = (...events: ReadonlyArray<ApertureEditJobEvent>): ApertureEditJob => events.reduce(apertureEditJobNext, fresh());
const phase = (...events: ReadonlyArray<ApertureEditJobEvent>) => run(...events).state.phase;

const start = { type: "start" } as const;
const chunk = (text: string) => ({ type: "chunk", text }) as const;
const settle = (text: string) => ({ type: "settle", text }) as const;
const fail = { type: "fail", reason: "error" } as const;
const undo = { type: "undo" } as const;
const redo = { type: "redo" } as const;

describe("EditJob lifecycle", () => {
  it("lists exactly the six phases", () => {
    expect([...APERTURE_EDIT_JOB_PHASES]).toEqual(["queued", "running", "streaming", "settled", "failed", "undone"]);
  });

  it("goes queued → running → streaming → settled, keeping its route and the reply", () => {
    expect(phase()).toBe("queued");
    expect(phase(start)).toBe("running");
    expect(run(start, chunk("The"), chunk("The store")).state).toEqual({ phase: "streaming", text: "The store" });
    const settled = run(start, chunk("The"), settle("The store is warm."));
    expect(settled).toEqual({
      id: "j1", targetId: "a1", runner: "inline", output: "replace",
      state: { phase: "settled", text: "The store is warm." },
    });
  });

  it("fails on an empty reply, on an error, and when cancelled before it starts", () => {
    expect(run(start, settle("  \n")).state).toEqual({ phase: "failed", reason: "empty", text: "  \n" });
    expect(run(start, chunk("half"), fail).state).toEqual({ phase: "failed", reason: "error", text: "half" });
    expect(run({ type: "fail", reason: "cancelled" }).state).toMatchObject({ phase: "failed", reason: "cancelled" });
  });

  it("undoes a settled or failed job and redoes it back to where it was", () => {
    expect(phase(start, settle("x"), undo)).toBe("undone");
    expect(run(start, settle("x"), undo, redo).state).toEqual({ phase: "settled", text: "x" });
    expect(run(start, fail, undo, redo).state).toMatchObject({ phase: "failed", reason: "error" });
  });

  it("ignores an event its phase does not take, returning the same job", () => {
    const settled = run(start, settle("done"));
    for (const late of [start, chunk("late"), settle("again"), fail, redo]) {
      expect(apertureEditJobNext(settled, late)).toBe(settled);
    }
    const queued = fresh();
    for (const early of [chunk("x"), settle("x"), undo, redo]) expect(apertureEditJobNext(queued, early)).toBe(queued);
    const undone = run(start, settle("x"), undo);
    expect(apertureEditJobNext(undone, undo)).toBe(undone);
    expect(apertureEditJobNext(run(start), undo).state.phase).toBe("running");
  });

  it("is live only while it waits on the host", () => {
    expect([fresh(), run(start), run(start, chunk("a"))].map(isApertureEditJobLive)).toEqual([true, true, true]);
    expect([run(start, settle("a")), run(start, fail), run(start, settle("a"), undo)].map(isApertureEditJobLive)).toEqual([false, false, false]);
  });
});
