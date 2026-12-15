import type { ApertureRoute } from "./types.ts";

/**
 * One job a Petal started on a Selection, from the moment it is staged to its result:
 *
 *   queued ──start──▶ running ──chunk──▶ streaming ──chunk──▶ streaming
 *   running | streaming ──settle(text)──▶ settled          (an empty reply settles as failed: "empty")
 *   queued | running | streaming ──fail(reason)──▶ failed
 *   settled | failed ──undo──▶ undone ──redo──▶ the phase it was undone from
 *
 * Any other event leaves the job as it is, so a late chunk after a settle or a double undo is harmless.
 */
export const APERTURE_EDIT_JOB_PHASES = ["queued", "running", "streaming", "settled", "failed", "undone"] as const;
export type ApertureEditJobPhase = (typeof APERTURE_EDIT_JOB_PHASES)[number];

export type ApertureEditJobFailure = "empty" | "error" | "cancelled";

type Ended =
  | { readonly phase: "settled"; readonly text: string }
  | { readonly phase: "failed"; readonly reason: ApertureEditJobFailure; readonly text: string };

export type ApertureEditJobState =
  | { readonly phase: "queued" }
  | { readonly phase: "running" }
  | { readonly phase: "streaming"; readonly text: string }
  | Ended
  | { readonly phase: "undone"; readonly from: Ended };

export interface ApertureEditJob extends ApertureRoute {
  readonly id: string;
  readonly targetId: string;
  readonly state: ApertureEditJobState;
}

export type ApertureEditJobEvent =
  | { readonly type: "start" }
  /** The reply so far, whole: each chunk replaces the text before it. */
  | { readonly type: "chunk"; readonly text: string }
  | { readonly type: "settle"; readonly text: string }
  | { readonly type: "fail"; readonly reason: ApertureEditJobFailure }
  | { readonly type: "undo" }
  | { readonly type: "redo" };

export function createApertureEditJob(job: Omit<ApertureEditJob, "state">): ApertureEditJob {
  return { ...job, state: { phase: "queued" } };
}

const textOf = (state: ApertureEditJobState) => (state.phase === "streaming" ? state.text : "");

function nextState(state: ApertureEditJobState, event: ApertureEditJobEvent): ApertureEditJobState {
  switch (state.phase) {
    case "queued":
      if (event.type === "start") return { phase: "running" };
      if (event.type === "fail") return { phase: "failed", reason: event.reason, text: "" };
      return state;
    case "running":
    case "streaming":
      if (event.type === "chunk") return { phase: "streaming", text: event.text };
      if (event.type === "settle") {
        return event.text.trim()
          ? { phase: "settled", text: event.text }
          : { phase: "failed", reason: "empty", text: event.text };
      }
      if (event.type === "fail") return { phase: "failed", reason: event.reason, text: textOf(state) };
      return state;
    case "settled":
    case "failed":
      return event.type === "undo" ? { phase: "undone", from: state } : state;
    case "undone":
      return event.type === "redo" ? state.from : state;
  }
}

/** Moves a job by one event; an event its phase does not take returns the same job. */
export function apertureEditJobNext(job: ApertureEditJob, event: ApertureEditJobEvent): ApertureEditJob {
  const state = nextState(job.state, event);
  return state === job.state ? job : { ...job, state };
}

/** Still waiting on the host: staged, sent, or replying. */
export const isApertureEditJobLive = (job: ApertureEditJob): boolean =>
  job.state.phase === "queued" || job.state.phase === "running" || job.state.phase === "streaming";

