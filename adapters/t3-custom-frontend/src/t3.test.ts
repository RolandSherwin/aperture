import {
  type ApertureStorage,
  type ApertureTurn,
  checkApertureHostAdapter,
  dispatchApertureRun,
  parseApertureMarker,
  projectApertureTurns,
} from "@aperture/core";
import { describe, expect, it } from "vitest";

import { createLocalStorage, createT3Adapter, selectionFromQuote } from "./t3Host";
import {
  T3WireError,
  decodeShellThreads,
  decodeThreadTurns,
  extractBlockquoteCitation,
  formatBlockquoteCitation,
} from "./t3Wire";

const threadSnapshot = {
  snapshotSequence: 9,
  projection: {
    thread: { id: "thread-1" },
    messages: [
      { id: "m1", role: "user", text: "How does caching work?", streaming: false },
      { id: "m2", role: "assistant", text: "The system deploys a distributed Redis cache.", streaming: true },
      { id: "m3", role: "system", text: "internal", streaming: false },
    ],
  },
};

describe("T3 wire decoding", () => {
  it("reads user and assistant messages from projection.messages and skips the rest", () => {
    expect(decodeThreadTurns(threadSnapshot)).toEqual([
      { id: "m1", role: "user", text: "How does caching work?", streaming: false, meta: { messageId: "m1" } },
      { id: "m2", role: "assistant", text: "The system deploys a distributed Redis cache.", streaming: true, meta: { messageId: "m2" } },
    ]);
    expect(() => decodeThreadTurns({ projection: {} })).toThrow(T3WireError);
  });

  it("reads the thread list and refuses the compact wire instead of mis-reading it", () => {
    expect(decodeShellThreads({ threads: [{ id: "t1", title: "Plan" }, { id: "t2" }, 7] })).toEqual([
      { id: "t1", title: "Plan" },
      { id: "t2", title: "Untitled thread" },
    ]);
    expect(() => decodeShellThreads({ threads: [], compactShell: true })).toThrow(T3WireError);
  });

  it("quotes a passage as a blockquote and reads exactly that quote back", () => {
    const quoted = formatBlockquoteCitation("line one\n\nline three");
    expect(quoted).toBe("> line one\n>\n> line three\n\n");
    expect(extractBlockquoteCitation(`<!-- marker -->\n${quoted}Shorter.`, "m2")).toBe("line one\n\nline three");
    expect(extractBlockquoteCitation("plain message", "m2")).toBeNull();
  });
});

describe("the T3 host adapter", () => {
  const storage: ApertureStorage = createLocalStorage(
    { getItem: () => null, setItem: () => {} } as unknown as Storage,
  );
  const sent: string[] = [];
  let turns: ReadonlyArray<ApertureTurn> = [];
  const adapter = createT3Adapter({
    feed: { subscribe: (listener) => (listener(turns), () => {}) },
    send: (prompt) => void sent.push(prompt),
    root: {} as Document,
    storage,
  });

  it("implements the eight-member contract and nothing else", () => {
    expect(checkApertureHostAdapter(adapter)).toEqual([]);
  });

  it("re-anchors a phrase that repeats and survives the full dispatch → project round trip", () => {
    const markdown = "The cache is warm.\n\nLater the cache is cold, so we rebuild.";
    const selection = selectionFromQuote({ turnId: "m2", markdown, quote: "cache", context: "Later the cache is cold" })!;
    expect(selection.start).toBe(markdown.lastIndexOf("cache"));

    dispatchApertureRun(
      adapter,
      selection,
      { op: "condense", label: "Condense", mode: "replace", scope: "selection", instruction: "Shorter." },
      false,
    );
    const marker = parseApertureMarker(sent[0]!, adapter.extractCitationText);
    expect(marker).toMatchObject({ target: "m2", citedText: "cache", start: selection.start });

    turns = [
      { id: "m2", role: "assistant", text: markdown, meta: { messageId: "m2" } },
      { id: "m3", role: "user", text: sent[0]!, meta: { messageId: "m3" } },
      { id: "m4", role: "assistant", text: "store", meta: { messageId: "m4" } },
    ];
    const projection = projectApertureTurns(turns, new Set(), adapter.extractCitationText);
    expect(projection.effectsByMessageId.get("m2")?.map((effect) => effect.replyText)).toEqual(["store"]);
  });
});
