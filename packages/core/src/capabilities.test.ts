import { describe, expect, it } from "vitest";

import { checkApertureHostAdapter } from "./adapter.ts";
import { negotiateApertureCapabilities } from "./capabilities.ts";
import { dispatchApertureRun } from "./dispatch.ts";
import type { ApertureOutput, ApertureRunner, ApertureSelection } from "./types.ts";

const core = {
  subscribeTurns: () => () => {},
  subscribeSelection: () => () => {},
  send: () => {},
  mountTurnOverlay: () => null,
  subscribeKeys: () => () => {},
  storage: { get: () => null, set: () => {}, subscribe: () => () => {} },
  formatCitation: () => "> quoted\n\n",
  extractCitationText: () => null,
};
const noop = () => {};

describe("host capabilities", () => {
  it("lets an overlay-only page and a full chat host both satisfy the contract", () => {
    const overlayOnly = { ...core, capabilities: () => ({ inlineEdit: false }) };
    const full = { ...core, capabilities: () => ({}), runBlind: noop, openSideChat: noop, openDrawer: noop, readContext: () => "" };

    expect(checkApertureHostAdapter(overlayOnly)).toEqual([]);
    expect(checkApertureHostAdapter(full)).toEqual([]);
    expect(negotiateApertureCapabilities(overlayOnly)).toEqual({
      inlineEdit: false, blindVerify: false, sideChat: false, drawer: false, contextRead: false,
    });
    expect(negotiateApertureCapabilities(full)).toEqual({
      inlineEdit: true, blindVerify: true, sideChat: true, drawer: true, contextRead: true,
    });
  });

  it("reads a bare eight-member host as inline edits only", () => {
    expect(negotiateApertureCapabilities(core)).toEqual({
      inlineEdit: true, blindVerify: false, sideChat: false, drawer: false, contextRead: false,
    });
  });

  it("grants a capability only when its member is there and the host does not declare it off", () => {
    const declaredWithoutMember = { capabilities: () => ({ blindVerify: true, drawer: true }) };
    const memberDeclaredOff = { capabilities: () => ({ sideChat: false }), openSideChat: noop, runBlind: noop };

    expect(negotiateApertureCapabilities(declaredWithoutMember)).toMatchObject({ blindVerify: false, drawer: false });
    expect(negotiateApertureCapabilities(memberDeclaredOff)).toMatchObject({ sideChat: false, blindVerify: true });
  });

  it("names an optional member that is not a function, and still refuses members outside the contract", () => {
    expect(checkApertureHostAdapter({ ...core, runBlind: "yes", openT3Thread: noop })).toEqual([
      "runBlind is not a function",
      "openT3Thread is not part of the contract",
    ]);
  });
});

describe("dispatch by runner and output", () => {
  const selection: ApertureSelection = { targetId: "a1", text: "cache", start: 4, end: 9, context: "The cache is warm.", markdown: "The cache is warm." };
  type Route = "send" | "runBlind" | "openSideChat" | "openDrawer" | "queueEdit";

  function routed(host: ReadonlyArray<Route>, runner: ApertureRunner, output: ApertureOutput, staged = false) {
    const calls: Array<{ route: Route; inPlace: boolean }> = [];
    const record = (route: Route) => (prompt: unknown) =>
      calls.push({ route, inPlace: typeof prompt !== "string" || prompt.startsWith("<!-- aperture:") });
    const target = {
      send: record("send"),
      formatCitation: () => "> cache\n\n",
      ...Object.fromEntries(host.map((route) => [route, record(route)])),
    };
    dispatchApertureRun(target, selection, { op: "x", label: "X", runner, output, scope: "selection", instruction: "Do it." }, staged);
    return calls;
  }
  const full: ReadonlyArray<Route> = ["runBlind", "openSideChat", "openDrawer", "queueEdit"];

  it("sends an in-place edit through the transport its runner names on a full host", () => {
    expect(routed(full, "inline", "replace")).toEqual([{ route: "send", inPlace: true }]);
    expect(routed(full, "inline", "attach", true)).toEqual([{ route: "queueEdit", inPlace: true }]);
    expect(routed(full, "blind", "attach")).toEqual([{ route: "runBlind", inPlace: true }]);
    expect(routed(full, "blind", "replace", true)).toEqual([{ route: "runBlind", inPlace: true }]);
    expect(routed(full, "fork", "replace")).toEqual([{ route: "openSideChat", inPlace: true }]);
  });

  it("sends a drawer job the plain citation and instruction, to the drawer unless it runs blind", () => {
    expect(routed(full, "inline", "drawer")).toEqual([{ route: "openDrawer", inPlace: false }]);
    expect(routed(full, "fork", "drawer")).toEqual([{ route: "openDrawer", inPlace: false }]);
    expect(routed(full, "blind", "drawer")).toEqual([{ route: "runBlind", inPlace: false }]);
  });

  it("falls back runBlind → send, openSideChat → send and openDrawer → openSideChat → send", () => {
    expect(routed([], "blind", "attach")).toEqual([{ route: "send", inPlace: true }]);
    expect(routed([], "fork", "replace")).toEqual([{ route: "send", inPlace: true }]);
    expect(routed(["openSideChat"], "fork", "drawer")).toEqual([{ route: "openSideChat", inPlace: false }]);
    expect(routed([], "inline", "drawer")).toEqual([{ route: "send", inPlace: false }]);
  });

  it("runs unset runner and output as an inline replace", () => {
    const sent: string[] = [];
    dispatchApertureRun(
      { send: (prompt) => void sent.push(prompt), formatCitation: () => "> cache\n\n" },
      selection,
      { op: "x", label: "X", scope: "selection", instruction: "Do it." },
      false,
    );
    expect(sent[0]).toMatch(/^<!-- aperture:v2 mode=replace /u);
  });
});
