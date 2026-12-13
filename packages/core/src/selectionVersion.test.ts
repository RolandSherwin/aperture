import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { extractBlockquoteCitation } from "./blockquoteCitation.ts";
import { currentApertureVersion, projectApertureTurns, selectionInVersion } from "./projection.ts";
import type { ApertureTurn } from "./types.ts";

// The owner's thread, as its shape: real roles, Markdown and Aperture markers, filler words.
const thread = JSON.parse(readFileSync(new URL("../../../fixtures/real-thread-shape.json", import.meta.url), "utf8")) as {
  messages: Array<{ id: string; role: "user" | "assistant"; text: string }>;
};
const turns: ApertureTurn[] = thread.messages.map((message) => ({ id: message.id, role: message.role, text: message.text }));
const projection = projectApertureTurns(turns, new Set(), extractBlockquoteCitation);
const edited = [...projection.effectsByMessageId.entries()].find(([, effects]) => effects.length >= 3)!;
const [targetId, effects] = edited;
const original = turns.find((turn) => turn.id === targetId)!.text;
const current = currentApertureVersion(original, effects);

describe("a selection on an edited passage (the owner's thread)", () => {
  it("finds text an earlier edit wrote in the current version, so the passage stays editable", () => {
    const written = effects.findLast((effect) => effect.mode === "replace" && effect.replyText.trim().length > 40)!;
    const quote = written.replyText.replace(/[*#>`_-]/gu, "").replace(/\s+/gu, " ").trim().slice(0, 60).trim();
    const placed = selectionInVersion({ text: quote, start: 0, end: quote.length, context: "" }, current);
    expect(placed).not.toBeNull();
    expect(placed!.markdown).toBe(current);
    expect(current.slice(placed!.start, placed!.end).replace(/[*_`]/gu, "").replace(/\s+/gu, " ")).toContain(quote.slice(0, 20));
  });

  it("finds a quote that lost the break between two blocks, as the page reads it", () => {
    const blocks = current.split(/\n\s*\n/u).map((block) => block.replace(/^[*#>\s-]+/u, "").replace(/[*_`]/gu, "").trim()).filter((block) => block.length > 20 && !block.includes("```"));
    const joined = `${blocks[0]!.slice(-15)}${blocks[1]!.slice(0, 15)}`;
    expect(selectionInVersion({ text: joined, start: 0, end: joined.length, context: "" }, current)).not.toBeNull();
  });
});
