import { describe, expect, it } from "vitest";

import { changedBlockRange } from "./TurnEffects";

describe("changedBlockRange", () => {
  const reply = ["## Moves", "Each job enters the queue.", "If it throws, it retries.", "- one\n- two"].join("\n\n");

  it("marks only the passage an edit rewrote", () => {
    expect(changedBlockRange(reply, reply.replace("Each job enters the queue.", "Jobs queue."))).toEqual({ from: 1, to: 2 });
  });

  it("marks inserted blocks, such as a diagram, and nothing around them", () => {
    const after = reply.replace("If it throws, it retries.", "If it throws, it retries.\n\n```mermaid\ngraph LR\n```");
    expect(changedBlockRange(reply, after)).toEqual({ from: 3, to: 4 });
  });

  it("marks nothing when the text is the same", () => {
    expect(changedBlockRange(reply, reply)).toBeNull();
  });
});
