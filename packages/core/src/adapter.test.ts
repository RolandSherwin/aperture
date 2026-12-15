import { describe, expect, it } from "vitest";

import {
  APERTURE_HOST_ADAPTER_MEMBERS,
  type ApertureHostAdapter,
  checkApertureHostAdapter,
} from "./adapter.ts";
import { dispatchApertureRun } from "./dispatch.ts";
import { parseApertureMarker } from "./codec.ts";
import { projectApertureTurns } from "./projection.ts";
import type { ApertureSelection, ApertureTurn } from "./types.ts";

/** A complete in-memory host: the reference an adapter author can copy. */
function fakeHost(): ApertureHostAdapter & { readonly sent: string[]; turns: ApertureTurn[] } {
  const sent: string[] = [];
  const store = new Map<string, string>();
  const host = {
    sent,
    turns: [] as ApertureTurn[],
    subscribeTurns(listener: (turns: ReadonlyArray<ApertureTurn>) => void) {
      listener(host.turns);
      return () => {};
    },
    subscribeSelection: () => () => {},
    send: (prompt: string) => void sent.push(prompt),
    mountTurnOverlay: () => null,
    subscribeKeys: () => () => {},
    storage: {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, value: string) => void store.set(key, value),
      subscribe: () => () => {},
    },
    formatCitation: (selection: ApertureSelection) => `[[quote ${selection.targetId}]]${selection.text}[[/quote]]\n\n`,
    extractCitationText: (userText: string, targetId: string) =>
      new RegExp(String.raw`\[\[quote ${targetId}\]\]([\s\S]*?)\[\[/quote\]\]`, "u").exec(userText)?.[1] ?? null,
  };
  return host;
}

describe("ApertureHostAdapter contract", () => {
  it("names exactly the eight members", () => {
    expect([...APERTURE_HOST_ADAPTER_MEMBERS]).toEqual([
      "subscribeTurns",
      "subscribeSelection",
      "send",
      "mountTurnOverlay",
      "subscribeKeys",
      "storage",
      "formatCitation",
      "extractCitationText",
    ]);
  });

  it("accepts a complete host and names what a partial one lacks or adds", () => {
    const { sent: _sent, turns: _turns, ...complete } = fakeHost();
    expect(checkApertureHostAdapter(complete)).toEqual([]);
    const { send: _send, ...lacking } = complete;
    expect(checkApertureHostAdapter({ ...lacking, openT3Thread: () => {} })).toEqual([
      "send is missing",
      "openT3Thread is not part of the contract",
    ]);
    expect(checkApertureHostAdapter(null)).toEqual(["adapter is not an object"]);
  });

  it("round-trips an edit end to end through the contract alone: dispatch, project, re-anchor", () => {
    const host = fakeHost();
    const original = "Intro line.\n\nThe cache is warm. Later the cache is cold.";
    const selection: ApertureSelection = {
      targetId: "a1",
      text: "cache",
      start: 0,
      end: 5,
      context: "Later the cache is cold.",
      markdown: original,
    };
    dispatchApertureRun(
      host,
      selection,
      { op: "condense", label: "Condense", runner: "inline", output: "replace", scope: "selection", instruction: "Shorter." },
      false,
    );
    const prompt = host.sent[0]!;
    const marker = parseApertureMarker(prompt, host.extractCitationText);
    expect(marker?.start).toBe(original.lastIndexOf("cache"));

    const turns: ApertureTurn[] = [
      { id: "a1", role: "assistant", text: original },
      { id: "u2", role: "user", text: prompt },
      { id: "a3", role: "assistant", text: "store" },
    ];
    const { effects, hiddenTurnIds } = projectApertureTurns(turns, new Set(), host.extractCitationText);
    expect(effects.map((effect) => [effect.target, effect.replyText])).toEqual([["a1", "store"]]);
    expect([...hiddenTurnIds]).toEqual(["u2", "a3"]);
  });
});
