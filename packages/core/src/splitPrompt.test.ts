import { describe, expect, it } from "vitest";

import { formatBlockquoteCitation } from "./blockquoteCitation.ts";
import { parseApertureMarker, splitAperturePrompt } from "./codec.ts";
import { formatApertureBatchPrompt } from "./queue.ts";

const edit = (over: Partial<Parameters<typeof formatApertureBatchPrompt>[0][number]> = {}) => ({
  targetId: "message:provider:acpRegistry:native-item:provider-instance%3Aa%3Aturn%3A1%3Aassistant%3A0",
  op: "zoomIn",
  label: "Zoom in",
  mode: "replace" as const,
  scope: "phrase" as const,
  citedText: "A worker leases it for thirty seconds.",
  start: 120,
  end: 158,
  instruction: "Zoom in on the cited passage.",
  formattedCitation: formatBlockquoteCitation("A worker leases it for thirty seconds."),
  ...over,
});

describe("splitAperturePrompt", () => {
  it("reads one in-place edit back: its marker, quote and instruction without the reply format", () => {
    const [only, ...rest] = splitAperturePrompt(formatApertureBatchPrompt([edit()]))!;
    expect(rest).toEqual([]);
    expect(only!.marker.target).toBe(edit().targetId);
    expect(only!.citedText).toBe("A worker leases it for thirty seconds.");
    expect(only!.instruction).toBe("Zoom in on the cited passage.");
    expect(parseApertureMarker(only!.prompt)?.citedText).toBe(only!.citedText);
  });

  it("splits a batch into its edits, each with the batch's note and a prompt of its own", () => {
    const prompt = formatApertureBatchPrompt(
      [edit(), edit({ op: "condense", label: "Condense", citedText: "Two\nlines.", formattedCitation: formatBlockquoteCitation("Two\nlines."), instruction: "Condense it." })],
      "keep it short",
    );
    const edits = splitAperturePrompt(prompt)!;
    expect(edits.map((item) => [item.marker.op, item.citedText, item.instruction, item.note])).toEqual([
      ["zoomIn", "A worker leases it for thirty seconds.", "Zoom in on the cited passage.", "keep it short"],
      ["condense", "Two\nlines.", "Condense it.", "keep it short"],
    ]);
    expect(parseApertureMarker(edits[1]!.prompt)?.op).toBe("condense");
  });

  it("is null for a prompt that is no edit", () => {
    expect(splitAperturePrompt("How does the queue work?")).toBeNull();
  });
});
