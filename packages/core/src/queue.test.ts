import { describe, expect, it } from "vitest";

import { apertureQueueReducer, formatApertureBatchPrompt } from "./queue.ts";
import {
  parseApertureBatch,
  parseApertureBatchReply,
  parseApertureMarker,
  withApertureRevertNote,
} from "./codec.ts";
import type { ApertureQueuedEdit } from "./types.ts";

const condense: ApertureQueuedEdit = {
  id: "a",
  targetId: "assistant-1",
  op: "condense",
  label: "Condense",
  mode: "replace",
  scope: "phrase",
  citedText: "a TTL of five minutes",
  start: 10,
  end: 31,
  instruction: "Condense the cited passage.",
  formattedCitation: "> a TTL of five minutes\n\n",
};

const diagram: ApertureQueuedEdit = {
  id: "b",
  targetId: "assistant-1",
  op: "diagram",
  label: "Diagram",
  mode: "attach",
  scope: "section",
  citedText: "## Write path\n\nWrites go to Postgres.",
  start: 40,
  end: 76,
  instruction: "Draw a flow diagram of it.",
  formattedCitation: "> Write path\n\n",
};

describe("formatApertureBatchPrompt", () => {
  it("sends one queued edit without a note as the normal in-place prompt", () => {
    const prompt = formatApertureBatchPrompt([condense]);

    expect(prompt).toMatch(
      /^<!-- aperture:v2 mode=replace op=condense scope=phrase target=assistant-1 start=10 end=31 label=Condense -->\n> a TTL of five minutes\n\nCondense the cited passage\./u,
    );
    expect(parseApertureMarker(prompt)).toMatchObject({
      op: "condense",
      target: "assistant-1",
      citedText: "a TTL of five minutes",
    });
  });

  it("sends several queued edits as one self-describing batch, each item read back in place", () => {
    const prompt = formatApertureBatchPrompt([condense, diagram]);

    expect(prompt.split("\n")[0]).toBe("<!-- aperture:batch:v1 count=2 -->");
    expect(prompt).toContain(
      "<!-- aperture:item i=1 mode=replace op=condense scope=phrase target=assistant-1 start=10 end=31 label=Condense -->\n> a TTL of five minutes\n\nCondense the cited passage.",
    );
    expect(prompt).toContain("<!-- aperture:out i=k -->");
    expect(parseApertureMarker(prompt)).toBeNull();
    expect(parseApertureBatch(prompt)).toEqual({
      count: 2,
      items: [
        expect.objectContaining({
          index: 1,
          mode: "replace",
          op: "condense",
          target: "assistant-1",
          start: 10,
          end: 31,
          label: "Condense",
          citedText: "a TTL of five minutes",
        }),
        expect.objectContaining({
          index: 2,
          mode: "attach",
          op: "diagram",
          scope: "section",
          start: 40,
          end: 76,
          label: "Diagram",
          citedText: "## Write path\n\nWrites go to Postgres.",
        }),
      ],
    });
  });

  it("folds the composer note into a batch, even for a single queued edit", () => {
    const prompt = formatApertureBatchPrompt([condense], "  Keep the Redis section short.  ");

    expect(prompt.startsWith("<!-- aperture:batch:v1 count=1 -->")).toBe(true);
    expect(prompt).toContain("Keep the Redis section short.");
    expect(parseApertureBatch(prompt)?.items).toEqual([
      expect.objectContaining({ index: 1, op: "condense", citedText: "a TTL of five minutes" }),
    ]);
  });

  it("keeps a batch out of the revert-note decoration so its header stays first", () => {
    const prompt = formatApertureBatchPrompt([condense, diagram]);

    expect(withApertureRevertNote(prompt, [{ id: "x", label: "Condense", excerpt: "TTL" }])).toBe(
      prompt,
    );
  });
});

describe("parseApertureBatchReply", () => {
  it("reads each tagged output and ignores prose outside the tags", () => {
    const reply = [
      "Sure, here you go.",
      "<!-- aperture:out i=1 -->",
      "a short TTL",
      "<!-- /aperture:out -->",
      "<!-- aperture:out i=2 -->",
      "```mermaid\ngraph TD; A-->B\n```",
      "<!-- /aperture:out -->",
    ].join("\n");

    expect([...parseApertureBatchReply(reply, 2)]).toEqual([
      [1, "a short TTL"],
      [2, "```mermaid\ngraph TD; A-->B\n```"],
    ]);
  });

  it("reads a block still streaming, without its half-written closing tag", () => {
    const reply =
      "<!-- aperture:out i=1 -->\nDone.\n<!-- /aperture:out -->\n<!-- aperture:out i=2 -->\nWhen a < b the <!-- /ape";

    expect([...parseApertureBatchReply(reply, 2)]).toEqual([
      [1, "Done."],
      [2, "When a < b the"],
    ]);
  });

  it("finds nothing in an untagged reply and drops indices outside the batch", () => {
    expect(parseApertureBatchReply("1. a short TTL\n2. a diagram", 2).size).toBe(0);
    expect(
      parseApertureBatchReply("<!-- aperture:out i=3 -->x<!-- /aperture:out -->", 2).size,
    ).toBe(0);
  });
});

describe("apertureQueueReducer", () => {
  it("appends, removes one edit by id, and clears", () => {
    const queued = [condense, diagram].reduce(
      (queue, edit) => apertureQueueReducer(queue, { kind: "add", edit }),
      apertureQueueReducer([], { kind: "clear" }),
    );
    expect(queued.map((edit) => edit.id)).toEqual(["a", "b"]);
    expect(apertureQueueReducer(queued, { kind: "remove", id: "a" })).toEqual([diagram]);
    expect(apertureQueueReducer(queued, { kind: "clear" })).toEqual([]);
    expect(queued).toHaveLength(2);
  });
});
