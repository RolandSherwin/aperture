// @vitest-environment happy-dom
// Guards an outside format: the browser's Selection API at a shadow boundary. Chromium reports a
// selection inside an open shadow root to the document as collapsed on the shadow host; the passage
// is read through `getComposedRanges` or, where that is missing (older Electron), the root's own
// `getSelection()`. happy-dom has neither, so each test gives the document Chromium's answer.
import type { ApertureSelection, ApertureTurn } from "@aperture/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDomHostAdapter } from "./domHost";
import { apertureTrail } from "./pageTrail";

const PASSAGE = "Retries back off exponentially, with jitter so workers never retry in step.";
const TURN: ApertureTurn = { id: "t1", role: "assistant", text: `Intro line.\n\n${PASSAGE}`, streaming: false };

/** An edited turn: the host's copy hidden, and Aperture's copy drawn in the slot's open shadow root. */
function editedTurn() {
  document.body.innerHTML = `<main style="overflow-y:auto"><article data-aperture-turn="t1"><div data-aperture-original hidden><p>Intro line.</p></div><div data-aperture-slot></div></article></main>`;
  const slot = document.querySelector<HTMLElement>("[data-aperture-slot]")!;
  const shadow = slot.attachShadow({ mode: "open" });
  shadow.innerHTML = `<div data-aperture-message><p>Intro line.</p><p>${PASSAGE}</p></div>`;
  const text = shadow.querySelectorAll("p")[1]!.firstChild!;
  const range = document.createRange();
  range.setStart(text, 0);
  range.setEnd(text, PASSAGE.length);
  return { slot, shadow, range };
}

/** The document's selection as Chromium gives it for a passage inside a shadow root. */
function chromiumSelection(slot: HTMLElement, composed: Range | null, rangeCount = 1) {
  const atHost = document.createRange();
  atHost.selectNode(slot);
  atHost.collapse(true);
  const selection = {
    rangeCount,
    isCollapsed: true,
    anchorNode: slot.parentNode,
    anchorOffset: 1,
    focusNode: slot.parentNode,
    focusOffset: 1,
    toString: () => "",
    getRangeAt: () => atHost,
    ...(composed ? { getComposedRanges: (options: { shadowRoots: ShadowRoot[] }) => (options.shadowRoots.includes(slot.shadowRoot!) ? [composed] : [atHost]) } : {}),
  };
  vi.spyOn(document, "getSelection").mockReturnValue(selection as unknown as Selection);
}

function watch() {
  const reports: Array<ApertureSelection | null> = [];
  const adapter = createDomHostAdapter({ feed: { subscribe: (listener) => (listener([TURN]), () => {}) }, send: () => {}, storage: { get: () => null, set: () => {}, subscribe: () => () => {} } });
  const stop = adapter.subscribeSelection((selection) => reports.push(selection));
  return { reports, stop };
}

/** A pointer drag that ends on the slot, then the drag's last selectionchange landing after pointerup. */
function dragInside(slot: HTMLElement) {
  slot.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  document.dispatchEvent(new Event("selectionchange"));
  slot.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
  document.dispatchEvent(new Event("selectionchange"));
  vi.runAllTimers();
}

const lastSelectionStep = () => apertureTrail.events().findLast((event) => event.kind === "selection")?.step;

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("a selection inside an edited turn's shadow root", () => {
  it("is read through getComposedRanges, and a drag that ends there is a finished selection", () => {
    const { slot, range } = editedTurn();
    chromiumSelection(slot, range);
    const { reports, stop } = watch();
    dragInside(slot);
    expect(reports.at(-1)).toMatchObject({ targetId: "t1", text: PASSAGE, start: TURN.text.indexOf(PASSAGE) });
    expect(lastSelectionStep()).toBe("ended");
    stop();
  });

  it("is read through the shadow root's own getSelection where getComposedRanges is missing", () => {
    const { slot, shadow, range } = editedTurn();
    chromiumSelection(slot, null);
    const own = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range };
    Object.assign(shadow, { getSelection: () => own });
    const { reports, stop } = watch();
    dragInside(slot);
    expect(reports.at(-1)).toMatchObject({ targetId: "t1", text: PASSAGE, start: TURN.text.indexOf(PASSAGE) });
    expect(lastSelectionStep()).toBe("ended");
    stop();
  });

  it("is read even when Electron reports document.getSelection().rangeCount === 0 inside a shadow root", () => {
    const { slot, range } = editedTurn();
    chromiumSelection(slot, range, 0);
    const { reports, stop } = watch();
    dragInside(slot);
    expect(reports.at(-1)).toMatchObject({ targetId: "t1", text: PASSAGE, start: TURN.text.indexOf(PASSAGE) });
    expect(lastSelectionStep()).toBe("ended");
    stop();
  });

  it("is nothing when neither the composed range nor the shadow root holds a passage", () => {
    const { slot } = editedTurn();
    chromiumSelection(slot, null);
    const { reports, stop } = watch();
    dragInside(slot);
    expect(reports.at(-1)).toBeNull();
    stop();
  });
});
