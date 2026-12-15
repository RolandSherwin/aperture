// @vitest-environment happy-dom
// Guards access (a `blind` job never sees the thread and never posts into the focused chat) and an
// outside format (Hermes's gateway RPCs and events, and its `'panes'` contribution).
import { dispatchApertureRun, negotiateApertureCapabilities, type ApertureSelection } from "@aperture/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";

import { DRAWER_STORAGE_KEY } from "./drawer";
import { startHermesAperture } from "./hermesAperture";
import { fakeHermes, hermesTranscriptFixture } from "./testHost";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let stops: Array<() => void> = [];
afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  document.body.innerHTML = "";
});

function started(focused: string | null = "focused-session") {
  hermesTranscriptFixture(document);
  const hermes = fakeHermes(focused);
  let ids = 0;
  const aperture = startHermesAperture({ host: hermes.host, ctx: hermes.ctx, doc: document, newId: () => `job-${++ids}` });
  stops.push(aperture.dispose);
  return { ...hermes, adapter: aperture.adapter()! };
}

const selection: ApertureSelection = {
  targetId: "m-asst-1",
  text: "five times",
  start: 0,
  end: 10,
  context: "A job that fails is retried five times with backoff.",
  markdown: "A job that fails is retried **five times** with backoff.",
};
const run = (runner: "inline" | "blind" | "fork", output: "replace" | "attach" | "drawer") =>
  ({ op: "verify", label: "Verify", instruction: "Is this claim right?", scope: "selection", runner, output }) as const;

describe("Aperture in Hermes", () => {
  it("declares every capability, and Core negotiates each one from a real route", () => {
    const { adapter } = started();
    expect(negotiateApertureCapabilities(adapter)).toEqual({ inlineEdit: true, blindVerify: true, sideChat: true, drawer: true, contextRead: true });
    expect(adapter.readContext?.("m-asst-1")).toContain("Why do retries need a dead-letter queue?");
  });

  it("sends an inline edit to the focused chat with prompt.submit", async () => {
    const hermes = started();
    dispatchApertureRun(hermes.adapter, selection, run("inline", "replace"), false);
    await hermes.settle();
    expect(hermes.requests).toHaveLength(1);
    expect(hermes.requests[0]!.method).toBe("prompt.submit");
    expect(hermes.requests[0]!.params["session_id"]).toBe("focused-session");
    expect(hermes.requests[0]!.params["text"]).toContain("<!-- aperture:v2 ");
  });

  it("runs a blind Verify in a fresh session of its own that never sees the thread or posts to the focused chat", async () => {
    const hermes = started();
    dispatchApertureRun(hermes.adapter, selection, run("blind", "drawer"), false);
    await hermes.settle();
    expect(hermes.requests.map((request) => request.method)).toEqual(["session.create", "prompt.submit"]);
    const [create, submit] = hermes.requests;
    // Only fields the gateway's session.create accepts; no title, which would reuse a same-named session.
    expect(create!.params).toEqual({ request_id: "aperture-blind-job-1", source: "tool" });
    expect(submit!.params["session_id"]).toBe("side-1");
    expect(hermes.requests.some((request) => request.params["session_id"] === "focused-session")).toBe(false);
    const sent = String(submit!.params["text"]);
    expect(sent).toContain("five times");
    expect(sent).toContain("Is this claim right?");
    // Nothing of the conversation around the passage reaches the blind run.
    expect(sent).not.toContain("dead-letter queue");
    expect(sent).not.toContain("First retry after one second");
  });

  it("carries the thread into a fork, in its own side session", async () => {
    const hermes = started();
    dispatchApertureRun(hermes.adapter, selection, run("fork", "drawer"), false);
    await hermes.settle();
    const submit = hermes.requests.find((request) => request.method === "prompt.submit")!;
    expect(submit.params["session_id"]).toBe("side-1");
    expect(String(submit.params["text"])).toContain("Why do retries need a dead-letter queue?");
  });

  it("registers a right-hand pane that shows a blind job's streamed reply, kept in plugin storage", async () => {
    const hermes = started();
    const pane = hermes.contributions.find((c) => c.area === "panes")!;
    expect(pane.id).toBe("drawer");
    expect(pane.data).toEqual({ placement: "right" });

    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    stops.push(() => act(() => root.unmount()));
    await act(async () => root.render(<>{pane.render!()}</>));
    expect(host.textContent).toContain("its reply shows here");

    await act(async () => {
      dispatchApertureRun(hermes.adapter, selection, run("blind", "drawer"), false);
      await hermes.settle();
    });
    expect(hermes.revealed).toEqual(["aperture:drawer"]);
    await act(async () => {
      hermes.emit({ type: "message.delta", session_id: "side-1", payload: { text: "Mostly right: " } });
      hermes.emit({ type: "message.delta", session_id: "focused-session", payload: { text: "the main chat's own stream" } });
      hermes.emit({ type: "message.delta", session_id: "side-1", payload: { text: "five retries is the default." } });
    });
    const entry = host.querySelector("[data-aperture-drawer-entry]")!;
    expect(entry.getAttribute("data-status")).toBe("streaming");
    expect(entry.textContent).toContain("Mostly right: five retries is the default.");
    expect(entry.textContent).not.toContain("main chat");

    await act(async () => hermes.emit({ type: "message.complete", session_id: "side-1", payload: { text: "Mostly right: five retries is the default.", status: "complete" } }));
    expect(entry.getAttribute("data-status")).toBe("settled");
    expect(hermes.stored.get(DRAWER_STORAGE_KEY)).toEqual([
      expect.objectContaining({ kind: "blind", sessionId: "side-1", status: "settled", text: "Mostly right: five retries is the default." }),
    ]);
  });

  it("says so, and sends nothing, when no chat is open", async () => {
    const hermes = started(null);
    dispatchApertureRun(hermes.adapter, selection, run("inline", "replace"), false);
    await hermes.settle();
    expect(hermes.requests).toEqual([]);
    expect(hermes.notices).toHaveLength(1);
  });

  it("hands an edited turn Hermes's theme tokens and type, resolved outside the overlay's shadow root", () => {
    // Hermes's tokens as its stylesheet sets them on the page, and its reply text's type.
    const tokens = document.createElement("style");
    tokens.textContent = `:root { --foreground: rgb(10, 20, 30); --muted-foreground: rgb(90, 91, 92); --card: rgb(250, 249, 248); --border: rgb(200, 201, 202); --accent: rgb(1, 120, 200); --font-sans: "Hermes Sans"; --font-mono: "Hermes Mono"; }
      [data-slot="aui_assistant-message-content"] p { font-family: "Hermes Sans"; font-size: 15px; line-height: 24px; }`;
    document.head.append(tokens);
    stops.push(() => tokens.remove());
    const hermes = started();
    const slot = hermes.adapter.mountTurnOverlay("m-asst-1")!.container;
    // Aperture's bundled Tailwind theme redefines --font-* on :host; the host's type must still reach in.
    const shadow = slot.attachShadow({ mode: "open" });
    shadow.innerHTML = `<style>:host { --font-sans: ui-sans-serif; --font-mono: ui-monospace; }
      p { color: var(--aperture-host-ink); font-family: var(--aperture-host-font); } code { color: var(--aperture-host-accent); font-family: var(--aperture-host-mono); }</style><p>Edited</p><code>retry(job, 3)</code>`;
    // Resolved on Hermes's message, outside the shadow root, where Hermes's own --font-* still hold.
    const onMessage = getComputedStyle(slot.parentElement!);
    expect(Object.fromEntries(["ink", "ink-muted", "surface", "edge", "accent", "font", "mono"].map((name) => [name, onMessage.getPropertyValue(`--aperture-host-${name}`).trim()]))).toEqual({
      ink: "rgb(10, 20, 30)",
      "ink-muted": "rgb(90, 91, 92)",
      surface: "rgb(250, 249, 248)",
      edge: "rgb(200, 201, 202)",
      accent: "rgb(1, 120, 200)",
      font: '"Hermes Sans"',
      mono: '"Hermes Mono"',
    });
    // And they reach Aperture's own elements inside the shadow root.
    const [text, code] = [shadow.querySelector("p")!, shadow.querySelector("code")!].map((element) => getComputedStyle(element));
    expect([text!.color, text!.fontFamily, code!.color, code!.fontFamily]).toEqual(["rgb(10, 20, 30)", '"Hermes Sans"', "rgb(1, 120, 200)", '"Hermes Mono"']);
    expect(slot.style.getPropertyValue("--aperture-host-text-size")).toBe("15px");
    expect(slot.style.getPropertyValue("--aperture-host-leading")).toBe("24px");
  });

  it("puts the overlay over the page and removes all of it on dispose", () => {
    started();
    expect(document.querySelector("[data-aperture-host]")).not.toBeNull();
    for (const stop of stops) stop();
    stops = [];
    expect(document.querySelector("[data-aperture-host]")).toBeNull();
    expect(document.getElementById("aperture-hermes-transcript")).toBeNull();
    expect(document.getElementById("aperture-hermes-theme")).toBeNull();
  });
});
