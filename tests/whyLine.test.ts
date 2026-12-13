// @vitest-environment happy-dom
// When a finished selection gets no ring, the page says why in one line. Each case below forces one
// of the causes suspected in the owner's T3 window and reads the line the page shows for it.
import {
  APERTURE_RING_CONFIG_KEY,
  type ApertureStorage,
  type ApertureTurn,
  DEFAULT_APERTURE_RING_CONFIG,
} from "@aperture/core";
import { createDomHostAdapter, mountAperture } from "@aperture/ui";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountApertureInT3 } from "../adapters/t3-custom-frontend/src/entry";

const SENTENCE = "The system deploys a distributed Redis cache in front of the database.";
const TURN: ApertureTurn = { id: "a1", role: "assistant", text: SENTENCE };

const PAGE = `
  <div style="overflow-y:auto">
    <div data-aperture-turn="a1">
      <div data-aperture-original=""><p>${SENTENCE}</p><button type="button">Copy</button></div>
      <div data-aperture-slot=""></div>
    </div>
  </div>`;

const autoConfig = JSON.stringify({ ...DEFAULT_APERTURE_RING_CONFIG, shortcuts: { ...DEFAULT_APERTURE_RING_CONFIG.shortcuts, trigger: "auto" } });

function memoryStorage(initial: Record<string, string> = {}): ApertureStorage {
  const data = new Map(Object.entries(initial));
  const listeners = new Set<() => void>();
  return {
    get: (key) => data.get(key) ?? null,
    set: (key, value) => {
      data.set(key, value);
      for (const listener of listeners) listener();
    },
    subscribe: (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
  };
}

const overlay = () => document.querySelector<HTMLElement>("[data-aperture-host]")!.shadowRoot!;
const whyLine = () => overlay().querySelector("[data-aperture-why]")?.textContent ?? null;
const ringShown = () => overlay().querySelector("[data-aperture-ring-anchor]") !== null;

/** A drag that ends on `from`..`to` of a text node, as the pointer makes it. */
async function drag(node: Node, from: number, to: number) {
  const target = node.parentElement!;
  target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
  await flush();
  const range = document.createRange();
  range.setStart(node, from);
  range.setEnd(node, to);
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  // A drag takes the reader a moment.
  await flush();
  target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
  await advance(0);
}

/** Lets React finish the work it scheduled. */
const flush = async () => {
  for (let turn = 0; turn < 5; turn++) await new Promise((done) => setImmediate(done));
};
/** Moves the page's clock on in small steps, letting React render between them. */
async function advance(ms: number) {
  await flush();
  for (let at = 0; at < ms; at += 10) {
    vi.advanceTimersByTime(Math.min(10, ms - at));
    await flush();
  }
}

const sentence = () => document.querySelector("p")!.firstChild!;
const words = (word: string) => [SENTENCE.indexOf(word), SENTENCE.indexOf(word) + word.length] as const;

let dispose: (() => void) | null = null;
beforeEach(() => {
  // React schedules its work on setImmediate, which stays real; the page's own timers are faked.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "requestAnimationFrame", "cancelAnimationFrame"] });
  localStorage.clear();
  document.body.innerHTML = PAGE;
});
afterEach(() => {
  dispose?.();
  dispose = null;
  document.getSelection()?.removeAllRanges();
  vi.useRealTimers();
});

describe("the one line that says why no ring opened", () => {
  it("a render that throws says so in the line, and the next selection gets a working ring", async () => {
    // React renders once more after an error before giving up, so the fault holds until it is mended.
    let broken = true;
    function Button(props: Record<string, unknown>) {
      if (broken) throw new Error("the footer button broke");
      return createElement("button", props);
    }
    const adapter = createDomHostAdapter({
      feed: { subscribe: (listener) => (listener([TURN]), () => {}) },
      send: () => {},
      storage: memoryStorage({ [APERTURE_RING_CONFIG_KEY]: autoConfig }),
    });
    const silenced = vi.spyOn(console, "error").mockImplementation(() => {});
    dispose = mountAperture(adapter, { threadKey: "t", components: { Button } }).dispose;
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(whyLine()).toContain("the footer button broke");
    expect(ringShown()).toBe(false);

    broken = false;
    await drag(sentence(), ...words("database"));
    await advance(1500);
    expect(ringShown()).toBe(true);
    expect(whyLine()).toBeNull();
    silenced.mockRestore();
  });

  it("under the auto trigger, a selection the page keeps losing on re-read says the ring kept waiting", async () => {
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, autoConfig);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    // A live thread redraws while the reader waits: the turn drops out of the feed and comes back,
    // and the page reads the selection again on each scroll, every 150 ms, quicker than the pause.
    for (let tick = 0; tick < 10; tick++) {
      await advance(75);
      mount.setTurns([]);
      document.dispatchEvent(new Event("scroll"));
      await advance(75);
      mount.setTurns([TURN]);
      document.dispatchEvent(new Event("scroll"));
    }
    await advance(20);
    expect(ringShown()).toBe(false);
    expect(whyLine()).toMatch(/kept waiting/u);
  });

  it("a timeline with no way to send says the ring is off, and opens no ring or handle", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: undefined });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(whyLine()).toMatch(/ring is off/u);
    expect(ringShown()).toBe(false);
    expect(overlay().querySelector("[data-aperture-handle]")).toBeNull();

    // One press on the line copies what happened, its build first, and no message text.
    overlay().querySelector<HTMLElement>("[data-aperture-copy-trail]")!.click();
    await advance(10);
    const copied = await navigator.clipboard.readText();
    expect(copied.split("\n")[0]).toMatch(/^Aperture trail · build dev · /u);
    expect(copied).toMatch(/ring off: this view has no way to send/u);
    expect(copied).not.toContain("distributed Redis");
  });

  it("a selection the quote reader drops (only a button's text) says why it was dropped", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(document.querySelector("button")!.firstChild!, 0, 4);
    await advance(1500);
    expect(whyLine()).toMatch(/Buttons and labels/u);
    expect(overlay().querySelector("[data-aperture-handle]")).toBeNull();
  });

  it("a handle standing at the selection is the ring working: no line", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(overlay().querySelector("[data-aperture-handle]")).not.toBeNull();
    expect(whyLine()).toBeNull();
  });
});
