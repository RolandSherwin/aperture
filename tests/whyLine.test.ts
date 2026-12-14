// @vitest-environment happy-dom
// When a finished selection gets no ring, the page says why in one line. Each case below forces one
// of the causes suspected in the owner's T3 window and reads the line the page shows for it.
import {
  APERTURE_RING_CONFIG_KEY,
  type ApertureStorage,
  type ApertureTurn,
  DEFAULT_APERTURE_RING_CONFIG,
} from "@aperture/core";
import { apertureTrail, createDomHostAdapter, mountAperture } from "@aperture/ui";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { mountApertureInT3 } from "../adapters/t3-custom-frontend/src/entry";

const SENTENCE = "The system deploys a distributed Redis cache in front of the database.";
const TURN: ApertureTurn = { id: "a1", role: "assistant", text: SENTENCE };

const ITEM = "Cache the hot keys near the readers";
const PAGE = `
  <div style="overflow-y:auto">
    <div data-aperture-turn="a1">
      <div data-aperture-original=""><p>${SENTENCE}</p><ul><li>${ITEM}</li></ul><button type="button">Copy</button></div>
      <div data-aperture-slot=""></div>
    </div>
    <div data-work-row=""><p>Thinking about which cache to use first</p></div>
    <div data-aperture-turn="a2">
      <div data-aperture-original=""><p>A reply this overlay has not been given yet.</p></div>
      <div data-aperture-slot=""></div>
    </div>
  </div>
  <aside><p>Sidebar text that is not part of the thread</p></aside>`;

const autoConfig = JSON.stringify({ ...DEFAULT_APERTURE_RING_CONFIG, shortcuts: { ...DEFAULT_APERTURE_RING_CONFIG.shortcuts, trigger: "auto" } });

// The why line is a diagnostic, off by default; this suite reads it, so it turns it on.
const WHY_ON = "aperture:why-line:v1";

function memoryStorage(initial: Record<string, string> = {}): ApertureStorage {
  const data = new Map(Object.entries({ [WHY_ON]: "on", ...initial }));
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

/** Every trail event recorded from now on, as `kind step`. */
function watchTrail() {
  const seen: string[] = [];
  const stop = apertureTrail.subscribe((event) => seen.push(`${event.kind} ${event.step}`));
  return { seen, stop };
}
const press = (target: Element) => target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
const textOf = (selector: string) => document.querySelector(selector)!.querySelector("p")!.firstChild!;

const sentence = () => document.querySelector("p")!.firstChild!;
const words = (word: string) => [SENTENCE.indexOf(word), SENTENCE.indexOf(word) + word.length] as const;

/** Layout happy-dom does not do: how big an element is drawn, and where the selection sits. */
const layout = { size: 120, selectionTop: 200, cover: null as Element | null };
const box = (top: number) => ({ x: 40, y: top, left: 40, top, width: 200, height: 20, right: 240, bottom: top + 20, toJSON: () => ({}) }) as DOMRect;

let dispose: (() => void) | null = null;
beforeEach(() => {
  layout.size = 120;
  layout.selectionTop = 200;
  layout.cover = null;
  // The browser's hit test, which happy-dom lacks: our own element on top, unless the test lays a cover.
  Object.defineProperty(ShadowRoot.prototype, "elementFromPoint", {
    configurable: true,
    value(this: ShadowRoot) {
      return layout.cover ?? this.querySelector("[data-aperture-ring-anchor] button") ?? null;
    },
  });
  for (const name of ["offsetWidth", "offsetHeight"]) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => layout.size });
  }
  vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(() => box(layout.selectionTop));
  vi.spyOn(Range.prototype, "getClientRects").mockImplementation(() => [box(layout.selectionTop)] as unknown as DOMRectList);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    // The scrolling pane fills the window; everything else is a line of text inside it.
    return this.style.overflowY === "auto" ? ({ ...box(0), height: 768, bottom: 768 } as DOMRect) : box(200);
  });
  // React schedules its work on setImmediate, which stays real; the page's own timers are faked.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "requestAnimationFrame", "cancelAnimationFrame"] });
  localStorage.clear();
  localStorage.setItem(`aperture-t3:${WHY_ON}`, "on");
  document.body.innerHTML = PAGE;
});
afterEach(() => {
  dispose?.();
  dispose = null;
  document.getSelection()?.removeAllRanges();
  vi.restoreAllMocks();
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
    expect(copied.split("\n")[0]).toMatch(/^Aperture trail: /u);
    expect(copied).toMatch(/^Build: dev$/mu);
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

  it("a crash at boot shows its line with no selection, cut to the error's first line, and gives up after three", async () => {
    const trail = watchTrail();
    const broken: ApertureStorage = {
      ...memoryStorage(),
      // The why line was turned on before the store broke; every other read throws.
      get: (key) => {
        if (key === WHY_ON) return "on";
        throw new TypeError("storage is broken\nsecond line quoting a message");
      },
    };
    const adapter = createDomHostAdapter({ feed: { subscribe: (listener) => (listener([TURN]), () => {}) }, send: () => {}, storage: broken });
    const silenced = vi.spyOn(console, "error").mockImplementation(() => {});
    dispose = mountAperture(adapter, { threadKey: "t" }).dispose;
    await advance(10);
    expect(whyLine()).toContain("TypeError: storage is broken");
    expect(whyLine()).not.toContain("second line");

    // Typing in the host's composer does not start the overlay again (it would crash on every key).
    document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true }));
    await advance(10);
    expect(trail.seen.filter((event) => event === "crash render")).toHaveLength(1);

    for (let attempt = 0; attempt < 2; attempt++) {
      press(document.querySelector("aside p")!);
      await advance(10);
    }
    expect(trail.seen.filter((event) => event === "crash render")).toHaveLength(3);
    expect(whyLine()).toMatch(/stopped trying/u);
    press(document.querySelector("aside p")!);
    await advance(10);
    expect(trail.seen.filter((event) => event === "crash render")).toHaveLength(3);
    // Stopped, the overlay still answers each later selection with the stopped line.
    document.querySelector("aside p")!.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
    await advance(10);
    expect(whyLine()).toMatch(/stopped trying/u);
    trail.stop();
    silenced.mockRestore();
  });

  it("a selection in the thread outside any marked reply says it is not a reply Aperture edits; one outside the thread says nothing", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    const work = textOf("[data-work-row]");
    await drag(work, 0, 8);
    await advance(1500);
    expect(whyLine()).toMatch(/isn't marked as an agent reply/u);

    await drag(document.querySelector("aside p")!.firstChild!, 0, 7);
    await advance(1500);
    expect(whyLine()).toBeNull();
  });

  it("a selection in a reply this overlay was not given says the reply isn't loaded", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(textOf('[data-aperture-turn="a2"]'), 0, 12);
    await advance(1500);
    expect(whyLine()).toMatch(/isn't loaded/u);
  });

  it("the why line is off until the reader turns it on: a ring-off view says nothing by default", async () => {
    localStorage.removeItem(`aperture-t3:${WHY_ON}`);
    const mount = mountApertureInT3({ threadKey: "t", send: undefined });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(whyLine()).toBeNull();
  });

  it("an open ring stays open when the thread scrolls its selection out of the pane", async () => {
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, autoConfig);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(400);
    expect(ringShown()).toBe(true);
    // The agent streams and the thread scrolls itself: the selection leaves the pane.
    layout.selectionTop = -600;
    document.dispatchEvent(new Event("scroll"));
    await advance(1500);
    expect(ringShown()).toBe(true);
    expect(whyLine()).toBeNull();
    // Scrolled back, the same ring is still there; Escape is what puts it away.
    layout.selectionTop = 200;
    document.dispatchEvent(new Event("scroll"));
    await advance(100);
    expect(ringShown()).toBe(true);
  });

  it("a ring drawn fully transparent says it could not be seen, from the real element's measure", async () => {
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, autoConfig);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);
    // A host stylesheet (or a stuck animation) leaves Aperture's layer at opacity 0.
    document.querySelector<HTMLElement>("[data-aperture-host]")!.style.opacity = "0";

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(ringShown()).toBe(true);
    expect(whyLine()).toMatch(/opened but could not be seen: it was fully transparent/u);
  });

  it("a ring covered by a page element says what covers it", async () => {
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, autoConfig);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);
    const layer = document.createElement("dialog");
    document.body.append(layer);
    layout.cover = layer;

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(whyLine()).toMatch(/something on the page covers it \(dialog\)/u);
  });

  it("a reader that throws is caught: the line names the error instead of the page going quiet", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);
    vi.spyOn(Selection.prototype, "getRangeAt").mockImplementation(() => {
      throw new TypeError("getRangeAt is not supported here");
    });

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    expect(whyLine()).toMatch(/couldn't read that selection: TypeError: getRangeAt is not supported here/u);
  });

  it("settings an older build saved, which the overlay rejects, show as rejected with the trigger actually in force", async () => {
    // Saved by an older build: trigger auto, but an action this build's loader refuses.
    const old = { ...JSON.parse(autoConfig), actions: [{ kind: "petal-from-v0", id: "zoom" }] };
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, JSON.stringify(old));
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    await advance(1500);
    // The handle stands: the overlay runs the default trigger, not the saved "auto".
    expect(overlay().querySelector("[data-aperture-handle]")).not.toBeNull();
    const { copyApertureTrail } = await import("@aperture/ui");
    await copyApertureTrail("dev", { get: (key) => localStorage.getItem(`aperture-t3:${key}`), set: () => {}, subscribe: () => () => {} });
    const copied = await navigator.clipboard.readText();
    expect(copied).toMatch(/^Trigger: handle/mu);
    expect(copied).toMatch(/^Saved settings: rejected by this build, defaults in use/mu);
  });

  it("selection in a sideways-scrolling block of an agent's work output still says it isn't a reply", async () => {
    // A browser makes overflow-y auto from overflow-x auto by itself; happy-dom needs both written.
    document.querySelector("[data-work-row]")!.insertAdjacentHTML("beforeend", `<pre style="overflow-x:auto;overflow-y:auto"><code>npm run build --workspace web</code></pre>`);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await drag(document.querySelector("pre code")!.firstChild!, 0, 7);
    await advance(1500);
    expect(whyLine()).toMatch(/isn't marked as an agent reply/u);
  });

  it("the copied trail always heads with the build, boot, host, trigger, settings shape and counts, however long the page ran", async () => {
    localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, autoConfig);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    mount.noteHost({ threadKnown: true });
    await advance(0);

    await drag(sentence(), ...words("distributed Redis"));
    // Hundreds of re-reads push the boot and host events out of the kept events.
    for (let tick = 0; tick < 120; tick++) {
      mount.setTurns([]);
      document.dispatchEvent(new Event("scroll"));
      await advance(20);
      mount.setTurns([TURN]);
      document.dispatchEvent(new Event("scroll"));
      await advance(20);
    }
    await advance(1000);
    overlay().querySelector<HTMLElement>("[data-aperture-copy-trail]")!.click();
    await advance(10);
    const copied = await navigator.clipboard.readText();
    const header = copied.split("\n+")[0]!;
    expect(header).toMatch(/^Build: dev$/mu);
    expect(header).toMatch(/^Latest boot: .*overlay started/mu);
    expect(header).toMatch(/^Host: can send: yes; thread known: yes/mu);
    expect(header).toMatch(/^Trigger: auto$/mu);
    expect(header).toMatch(/^Saved settings: .*shortcuts: \{[^}]*trigger: string/mu);
    expect(header).toMatch(/^Events by kind: .*selection \d+/mu);
    expect(copied).not.toContain("distributed Redis");
  });

  it("a read-only view reads selections for the line but paints no scope on the page", async () => {
    const painted = new Map<string, unknown>();
    // happy-dom has no CSS Custom Highlight API; this stands in for the page's highlight registry.
    vi.stubGlobal("Highlight", class {});
    vi.stubGlobal("CSS", { escape: CSS.escape, supports: CSS.supports, highlights: painted });
    try {
      const mount = mountApertureInT3({ threadKey: "t", send: undefined });
      dispose = mount.dispose;
      mount.setTurns([TURN]);
      await advance(0);
      const item = document.querySelector("li")!.firstChild!;
      await drag(item, 0, 20);
      await advance(1500);
      expect(whyLine()).toMatch(/ring is off/u);
      expect(painted.has("aperture-scope")).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("the scope a selection lights before anything is asked", () => {
  it("a bold lead on a list item lights the item with its sub-items, the topic core sends", async () => {
    const markdown = "- **Caching**: put Redis in front.\n  - warm the hot keys\n- **Storage**: keep Postgres.";
    document.body.innerHTML = `
      <div style="overflow-y:auto"><div data-aperture-turn="a1"><div data-aperture-original="">
        <ul><li><strong>Caching</strong>: put Redis in front.<ul><li>warm the hot keys</li></ul></li><li><strong>Storage</strong>: keep Postgres.</li></ul>
      </div><div data-aperture-slot=""></div></div></div>`;
    const painted = new Map<string, { ranges: Range[] }>();
    vi.stubGlobal("Highlight", class { ranges: Range[]; constructor(...ranges: Range[]) { this.ranges = ranges; } });
    vi.stubGlobal("CSS", { escape: CSS.escape, supports: CSS.supports, highlights: painted });
    try {
      const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
      dispose = mount.dispose;
      mount.setTurns([{ id: "a1", role: "assistant", text: markdown }]);
      await advance(0);
      await drag(document.querySelector("strong")!.firstChild!, 0, 7);
      await advance(400);
      const lit = painted.get("aperture-scope")?.ranges[0]?.toString() ?? "";
      expect(lit).toContain("warm the hot keys");
      expect(lit).not.toContain("Storage");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("a finished note is a passage of its own", () => {
  const NOTE_PAGE = (attr: string) => `
    <div style="overflow-y:auto"><div data-aperture-turn="a1"><div data-aperture-original="">
      <p>${SENTENCE}</p>
      <section data-aperture-note="" ${attr}><header data-aperture-chrome="">Zoom in</header><div><p>Redis keeps hot keys in memory.</p><svg><text>Reads go to the cache</text></svg></div></section>
    </div></div></div>`;
  const NOTE: ApertureTurn = { id: "note-r", role: "assistant", text: "Redis keeps hot keys in memory.\n\n```mermaid\nflowchart LR\n  Reads --> Cache\n```" };
  const read = async (attr: string, pick: () => [Node, number, number]) => {
    document.body.innerHTML = NOTE_PAGE(attr);
    const adapter = createDomHostAdapter({ feed: { subscribe: (listener) => (listener([TURN, NOTE]), () => {}) }, send: () => {}, storage: memoryStorage() });
    const seen: Array<ReturnType<typeof Object> | null> = [];
    const stop = adapter.subscribeSelection((selection) => seen.push(selection));
    await advance(0);
    await drag(...pick());
    await advance(50);
    stop();
    return seen.at(-1) as { targetId: string; text: string; outside?: boolean } | null;
  };
  const noteText = () => document.querySelector("section p")!.firstChild!;

  it("a selection in a finished note targets the note's own reply, not the turn it is attached to", async () => {
    const picked = await read('data-aperture-note-turn="note-r"', () => [noteText(), 12, 30]);
    expect(picked).toMatchObject({ targetId: "note-r", text: "hot keys in memory" });
    expect(picked?.outside).toBeUndefined();
  });

  it("a selection on a diagram's drawn labels edits the whole note, source and all", async () => {
    const picked = await read('data-aperture-note-turn="note-r"', () => [document.querySelector("svg text")!.firstChild!, 0, 21]);
    expect(picked).toMatchObject({ targetId: "note-r", text: NOTE.text });
  });

  it("a note still being written is named as such, not edited", async () => {
    const picked = await read("", () => [noteText(), 12, 30]);
    expect(picked?.outside).toBe(true);
  });
});

describe("Queue mode holds for the conversation, not one Ring", () => {
  const TURN_2: ApertureTurn = { id: "a2", role: "assistant", text: "A reply this overlay has not been given yet." };
  const handle = () => overlay().querySelector<HTMLElement>("[data-aperture-handle]");
  const queueButton = () =>
    [...overlay().querySelectorAll<HTMLButtonElement>("[data-aperture-ring-anchor] button")].find((button) => /Queue/u.test(button.textContent ?? "")) ?? null;
  async function openRingOn(node: Node, from: number, to: number) {
    await drag(node, from, to);
    await advance(50);
    handle()!.click();
    await advance(50);
    expect(ringShown()).toBe(true);
  }
  async function closeRing() {
    press(document.querySelector("aside")!);
    document.getSelection()?.removeAllRanges();
    await advance(50);
    expect(ringShown()).toBe(false);
  }

  it("stays on across a closed Ring, a new selection and another turn, keeps queueing at full strength, and goes off once sent", async () => {
    const sent: string[] = [];
    const mount = mountApertureInT3({ threadKey: "t", send: (prompt) => sent.push(prompt) });
    dispose = mount.dispose;
    mount.setTurns([TURN, TURN_2]);
    await advance(0);

    await openRingOn(sentence(), ...words("distributed Redis"));
    expect(queueButton()!.getAttribute("aria-pressed")).toBe("false");
    queueButton()!.click();
    await advance(0);
    expect(queueButton()!.getAttribute("aria-pressed")).toBe("true");

    await closeRing();
    await openRingOn(sentence(), ...words("database"));
    expect(queueButton()!.getAttribute("aria-pressed"), "after the Ring closed and a new selection").toBe("true");

    await closeRing();
    const other = textOf('[data-aperture-turn="a2"]');
    await openRingOn(other, 2, 14);
    expect(queueButton()!.getAttribute("aria-pressed"), "on another turn").toBe("true");

    overlay().querySelector<HTMLElement>('[data-aperture-petal="condense"]')!.click();
    await advance(50);
    expect(sent).toEqual([]);

    await openRingOn(sentence(), ...words("distributed Redis"));
    const locked = queueButton()!;
    expect(locked.disabled, "one edit waits: the toggle is not disabled").toBe(false);
    expect(locked.getAttribute("aria-pressed")).toBe("true");
    expect(locked.querySelector("[data-aperture-queue-count]")?.textContent).toBe("1");
    expect(locked.getAttribute("aria-label")).toMatch(/keep queueing until you send or clear/u);
    locked.click();
    await advance(0);
    expect(queueButton()!.getAttribute("aria-pressed"), "it cannot be turned off while edits wait").toBe("true");

    await closeRing();
    [...overlay().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("Send all"))!.click();
    await advance(50);
    expect(sent).toHaveLength(1);

    await openRingOn(sentence(), ...words("distributed Redis"));
    expect(queueButton()!.getAttribute("aria-pressed"), "sent: the queue starts off again").toBe("false");
  });

  it("goes off when the queue is cleared", async () => {
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);

    await openRingOn(sentence(), ...words("distributed Redis"));
    queueButton()!.click();
    await advance(0);
    overlay().querySelector<HTMLElement>('[data-aperture-petal="condense"]')!.click();
    await advance(50);
    await closeRing();
    [...overlay().querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.trim() === "Clear")!.click();
    await advance(50);

    await openRingOn(sentence(), ...words("database"));
    expect(queueButton()!.getAttribute("aria-pressed")).toBe("false");
  });
});

describe("how soon a finished selection shows its Handle", () => {
  const handleShown = () => overlay().querySelector("[data-aperture-handle]") !== null;
  const select = (from: number, to: number) => {
    const range = document.createRange();
    range.setStart(sentence(), from);
    range.setEnd(sentence(), to);
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.addRange(range);
    document.dispatchEvent(new Event("selectionchange"));
  };
  async function mounted(config?: string) {
    if (config) localStorage.setItem(`aperture-t3:${APERTURE_RING_CONFIG_KEY}`, config);
    const mount = mountApertureInT3({ threadKey: "t", send: () => {} });
    dispose = mount.dispose;
    mount.setTurns([TURN]);
    await advance(0);
  }

  it("shows nothing while the pointer drags, then the Handle at once on release, even when the drag's last selectionchange lands after it", async () => {
    await mounted();
    const target = sentence().parentElement!;
    target.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, composed: true }));
    await advance(0);
    for (const end of [12, 24, 40]) {
      select(4, end);
      await advance(400);
      expect(handleShown(), `dragging to ${end}`).toBe(false);
      expect(ringShown(), `dragging to ${end}`).toBe(false);
    }
    target.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, composed: true }));
    document.dispatchEvent(new Event("selectionchange"));
    await advance(20);
    expect(handleShown()).toBe(true);
  });

  it("a keyboard selection still waits for the selection to stand still, then shows its Handle within a moment", async () => {
    await mounted();
    select(...words("distributed"));
    await advance(40);
    select(...words("distributed Redis"));
    await advance(60);
    expect(handleShown(), "the selection is still moving").toBe(false);
    await advance(100);
    expect(handleShown()).toBe(true);
  });

  it("under the auto trigger, the Ring opens within a short pause of a finished drag", async () => {
    await mounted(autoConfig);
    await drag(sentence(), ...words("distributed Redis"));
    await advance(160);
    expect(ringShown()).toBe(true);
  });
});
