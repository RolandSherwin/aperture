// @vitest-environment happy-dom
// Guards an outside format: the Hermes transcript DOM (`[data-message-id]`, `data-role`,
// `data-message-streaming`) that the plugin reads its turns from and mounts its overlays on.
import { formatApertureBatchPrompt, formatBlockquoteCitation } from "@aperture/core";
import { afterEach, describe, expect, it } from "vitest";

import { hermesTranscriptFixture } from "./testHost";
import { createHermesTranscript, readTranscript } from "./transcript";

afterEach(() => {
  document.body.innerHTML = "";
});

describe("the Hermes transcript as Aperture's Turn feed", () => {
  it("finds every message by data-message-id, with its role, its Markdown and whether it streams", () => {
    hermesTranscriptFixture(document);
    const turns = readTranscript(document);
    expect(turns.map(({ id, role, streaming }) => ({ id, role, streaming }))).toEqual([
      { id: "m-user-1", role: "user", streaming: false },
      { id: "m-asst-1", role: "assistant", streaming: false },
      { id: "m-asst-2", role: "assistant", streaming: true },
    ]);
    expect(turns[1]!.text).toBe(
      "## Retries\n\nA job that fails is retried **five times** with backoff.\n\n- First retry after one second\n- Then doubling\n\n```\nretry(job, 5)\n```",
    );
    // The host's toolbar beside the text is not part of the turn.
    expect(turns[1]!.text).not.toContain("Copy");
    expect(document.querySelector('[data-message-id="m-asst-1"]')!.getAttribute("data-aperture-turn")).toBe("m-asst-1");
  });

  it("hears a new message and a stream ending through the DOM, without polling", async () => {
    hermesTranscriptFixture(document);
    const transcript = createHermesTranscript(document, () => new Set());
    const seen: string[][] = [];
    transcript.feed.subscribe((turns) => seen.push(turns.map((turn) => `${turn.id}${turn.streaming ? "…" : ""}`)));
    document.querySelector("[data-message-streaming]")!.setAttribute("data-message-streaming", "false");
    const next = document.createElement("div");
    next.setAttribute("data-message-id", "m-user-2");
    next.setAttribute("data-role", "user");
    next.textContent = "Thanks";
    document.querySelector("main")!.append(next);
    await new Promise((done) => requestAnimationFrame(() => setTimeout(done, 0)));
    expect(seen.at(0)).toEqual(["m-user-1", "m-asst-1", "m-asst-2…"]);
    expect(seen.at(-1)).toEqual(["m-user-1", "m-asst-1", "m-asst-2", "m-user-2"]);
    transcript.dispose();
  });

  it("mounts an overlay slot inside the message, hides the host's copy under it, and restores it", () => {
    hermesTranscriptFixture(document);
    const transcript = createHermesTranscript(document, () => new Set());
    const message = document.querySelector<HTMLElement>('[data-message-id="m-asst-1"]')!;
    const overlay = transcript.mountTurnOverlay("m-asst-1")!;
    expect(overlay.container.parentElement).toBe(message);
    expect(overlay.container.closest("[data-aperture-turn]")).toBe(message);
    overlay.setOriginalHidden(true);
    expect(message.hasAttribute("data-aperture-hide-original")).toBe(true);
    // The slot is never read back as the turn's own text.
    overlay.container.textContent = "edited copy";
    expect(readTranscript(document)[1]!.text).not.toContain("edited copy");
    overlay.dispose();
    expect(message.hasAttribute("data-aperture-hide-original")).toBe(false);
    expect(message.querySelector("[data-aperture-slot]")).toBeNull();
    expect(transcript.mountTurnOverlay("no-such-message")).toBeNull();
    transcript.dispose();
  });

  const editPrompt = () =>
    formatApertureBatchPrompt([
      {
        targetId: "m-asst-1",
        op: "rewrite",
        label: "Rewrite",
        mode: "replace",
        scope: "phrase",
        citedText: "five times",
        start: 0,
        end: 10,
        instruction: "Say three times.",
        formattedCitation: formatBlockquoteCitation("five times"),
      },
    ]);
  const escape = (line: string) => line.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;");
  /** The ways a host can draw a multi-line user message: each must read back with its lines. */
  const RENDERINGS: ReadonlyArray<readonly [string, (prompt: string) => string]> = [
    ["one text node with its line breaks", (prompt) => escape(prompt)],
    ["a <br> per line break", (prompt) => prompt.split("\n").map(escape).join("<br>")],
    ["a <div> per line", (prompt) => prompt.split("\n").map((line) => `<div>${escape(line) || "<br>"}</div>`).join("\n  ")],
    ["a <p> per paragraph, its lines split by <br>", (prompt) => prompt.split("\n\n").map((para) => `<p>${para.split("\n").map(escape).join("<br>")}</p>`).join("")],
  ];

  it.each(RENDERINGS)("hides an In-place edit drawn as %s, and its reply, folded into the turn they edit", (_, render) => {
    hermesTranscriptFixture(document);
    const prompt = editPrompt();
    expect(prompt.split("\n").length).toBeGreaterThan(3);
    const edit = document.createElement("div");
    edit.setAttribute("data-message-id", "m-edit");
    edit.setAttribute("data-role", "user");
    edit.innerHTML = `<div data-slot="aui_user-message-text">${render(prompt)}</div>`;
    const reply = document.createElement("div");
    reply.setAttribute("data-message-id", "m-reply");
    reply.setAttribute("data-role", "assistant");
    reply.innerHTML = '<div data-slot="aui_assistant-message-content"><p>three times</p></div>';
    document.querySelector("main")!.append(edit, reply);
    // The Marker leads its own first line, and every line of the citation reads back.
    const read = readTranscript(document).find((turn) => turn.id === "m-edit")!.text;
    expect(read.split("\n")[0]).toBe(prompt.split("\n")[0]);
    expect(read.replace(/\n+/gu, "\n")).toBe(prompt.replace(/\n+/gu, "\n"));
    const transcript = createHermesTranscript(document, () => new Set());
    const folded = [...document.querySelectorAll("[data-aperture-folded]")].map((el) => el.getAttribute("data-message-id"));
    expect(folded).toEqual(["m-edit", "m-reply"]);
    transcript.dispose();
    expect(document.querySelector("[data-aperture-folded]")).toBeNull();
  });
});
