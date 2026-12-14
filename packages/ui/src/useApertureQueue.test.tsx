// @vitest-environment happy-dom
// Queue mode belongs to the conversation: it holds while the Ring that toggled it comes and goes,
// and it ends with the conversation, or when the queue it filled is sent or cleared.
import type { ApertureQueuedEditInput } from "@aperture/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { useApertureQueue } from "./useApertureQueue";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EDIT: ApertureQueuedEditInput = {
  targetId: "a1",
  op: "condense",
  label: "Condense",
  mode: "replace",
  scope: "selection",
  citedText: "distributed Redis cache",
  start: 22,
  end: 45,
  instruction: "Say it in fewer words.",
  formattedCitation: "> distributed Redis cache\n\n",
};

let unmount: (() => void) | null = null;
afterEach(() => {
  unmount?.();
  unmount = null;
});

/** Renders the hook for one conversation and hands back its latest value and a way to switch conversation. */
function conversation(threadKey: string) {
  let latest: ReturnType<typeof useApertureQueue> | undefined;
  function Probe({ scopeKey }: { scopeKey: string }) {
    latest = useApertureQueue(scopeKey);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const show = (key: string) => act(() => root.render(<Probe scopeKey={key} />));
  show(threadKey);
  unmount = () => act(() => root.unmount());
  return {
    now: () => latest!,
    run: (step: (queue: ReturnType<typeof useApertureQueue>) => void) => act(() => step(latest!)),
    switchTo: show,
  };
}

describe("queue mode", () => {
  it("starts off, and once turned on stays on for the conversation until turned off", () => {
    const chat = conversation("t1");
    expect(chat.now().queueing).toBe(false);
    chat.run((queue) => queue.toggleQueueing());
    chat.switchTo("t1");
    expect(chat.now().queueing).toBe(true);
    chat.run((queue) => queue.toggleQueueing());
    expect(chat.now().queueing).toBe(false);
  });

  it("goes off, with an empty queue, when the conversation changes", () => {
    const chat = conversation("t1");
    chat.run((queue) => {
      queue.toggleQueueing();
      queue.queue(EDIT);
    });
    chat.switchTo("t2");
    expect(chat.now().queueing).toBe(false);
    expect(chat.now().edits).toEqual([]);
  });

  it("stays on while edits wait, whatever the toggle says, and goes off when the queue is cleared", () => {
    const chat = conversation("t1");
    chat.run((queue) => queue.queue(EDIT));
    expect(chat.now().queueing).toBe(true);
    chat.run((queue) => queue.toggleQueueing());
    expect(chat.now().queueing).toBe(true);
    chat.run((queue) => queue.clear());
    expect(chat.now().queueing).toBe(false);
  });

  it("turned on by hand, goes off when the queue it filled is sent (cleared)", () => {
    const chat = conversation("t1");
    chat.run((queue) => queue.toggleQueueing());
    chat.run((queue) => queue.queue(EDIT));
    chat.run((queue) => queue.clear());
    expect(chat.now().queueing).toBe(false);
  });
});
