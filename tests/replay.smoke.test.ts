import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module shared with the capture script; it carries no types.
import { launchReplay, playToEnd, playUntil } from "../scripts/replayBrowser.mjs";

type Scheme = "light" | "dark";
type Locator = import("playwright-core").Locator;

interface Replay {
  readonly page: import("playwright-core").Page;
  readonly failures: string[];
  readonly close: () => Promise<void>;
}

interface PlayOptions {
  readonly skin?: string;
  /** Runs on the paused page before the script plays to its end, e.g. to stop while the Ring is open. */
  readonly midway?: (replay: Replay) => Promise<void>;
}

/** Plays a trace's script to its end on the controlled clock and hands the page over for checks. */
async function played(trace: string, scheme: Scheme, check: (replay: Replay) => Promise<void>, options: PlayOptions = {}) {
  const replay: Replay = await launchReplay({
    trace,
    skin: options.skin,
    play: "scripted",
    viewport: { width: 1280, height: 800 },
    colorScheme: scheme,
  });
  try {
    await options.midway?.(replay);
    await playToEnd(replay.page);
    await settled(replay);
    await check(replay);
    const state = await replay.page.evaluate(() => ({ ...document.documentElement.dataset }));
    expect(state["replay"]).toBe("done");
    expect(state["replayGap"]).toBeUndefined();
    expect(replay.failures).toEqual([]);
  } finally {
    await replay.close();
  }
}

const settled = (replay: Replay) => replay.page.waitForFunction(apertureSettled, undefined, { timeout: 5_000 });

const visible = (replay: Replay, scope: string, text: string) =>
  replay.page.locator(scope).getByText(text).filter({ visible: true }).count();

interface Contrast {
  readonly ratio: number;
  readonly fg: string;
  readonly bg: string;
  readonly text: string;
}

/**
 * WCAG 2.x contrast of an element's text against what it is painted on, measured in the page.
 * The background is the element's own and its ancestors' `background-color`s (crossing shadow
 * roots to their hosts), composited over the first opaque one, else over the page's Canvas. Text
 * inside a Mermaid node sits on the node shape's `fill`, composited over the diagram's background.
 * The text colour is `color` (HTML) or `fill` (SVG text), its alpha scaled by ancestor opacity.
 */
function contrastOf(target: Element): Contrast {
  type Rgba = readonly [number, number, number, number];
  const parse = (value: string): Rgba => {
    const css = value.trim();
    const rgb = /^rgba?\((.*)\)$/.exec(css);
    const srgb = /^color\(srgb\s+(.*)\)$/.exec(css);
    const parts = (rgb ?? srgb)?.[1]!.split(/[\s,/]+/).filter(Boolean).map(Number);
    if (!parts || parts.length < 3 || parts.some(Number.isNaN)) throw new Error(`cannot parse the colour "${css}"`);
    const scale = rgb ? 1 : 255;
    return [parts[0]! * scale, parts[1]! * scale, parts[2]! * scale, parts[3] ?? 1];
  };
  /** `top` alpha-composited over an opaque `base`. */
  const over = (top: Rgba, base: Rgba): Rgba => {
    const a = top[3];
    return [top[0] * a + base[0] * (1 - a), top[1] * a + base[1] * (1 - a), top[2] * a + base[2] * (1 - a), 1];
  };
  const parentOf = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
  const canvas = (() => {
    const probe = document.createElement("div");
    probe.style.background = "Canvas";
    document.body.append(probe);
    const colour = parse(getComputedStyle(probe).backgroundColor);
    probe.remove();
    return colour;
  })();
  const backgroundOf = (el: Element): Rgba => {
    const layers: Rgba[] = [];
    for (let at: Element | null = el; at; at = parentOf(at)) {
      const colour = parse(getComputedStyle(at).backgroundColor);
      if (colour[3] > 0) layers.push(colour);
      if (colour[3] >= 1) break;
    }
    let base = layers.at(-1)?.[3] === 1 ? layers.pop()! : canvas;
    for (const layer of layers.reverse()) base = over(layer, base);
    return base;
  };

  let bg: Rgba;
  const node = target.closest("svg .node");
  if (node) {
    const shape = node.querySelector(".label-container") ?? node.querySelector("rect, polygon, path, circle, ellipse");
    if (!shape) throw new Error(`the Mermaid node "${node.textContent}" has no shape`);
    const style = getComputedStyle(shape);
    const fill = parse(style.fill);
    bg = over([fill[0], fill[1], fill[2], fill[3] * Number(style.fillOpacity)], backgroundOf(node.closest("svg")!));
  } else {
    bg = backgroundOf(target);
  }
  const style = getComputedStyle(target);
  const ink = parse(target instanceof SVGElement ? style.fill : style.color);
  let opacity = 1;
  for (let at: Element | null = target; at; at = parentOf(at)) opacity *= Number(getComputedStyle(at).opacity);
  const fg = over([ink[0], ink[1], ink[2], ink[3] * opacity], bg);

  const luminance = (colour: Rgba) => {
    const [r, g, b] = colour.slice(0, 3).map((channel) => {
      const c = channel / 255;
      return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [light, dark] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  const show = (colour: Rgba) => `rgb(${colour.slice(0, 3).map(Math.round).join(", ")})`;
  return {
    ratio: Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100,
    fg: show(fg),
    bg: show(bg),
    text: (target.textContent ?? "").trim().slice(0, 48),
  };
}

/** The first visible text on the card that holds a diagram, outside the diagram itself. */
function cardTextOf(diagram: Element): Element {
  const parentOf = (el: Element): Element | null => el.parentElement ?? (el.getRootNode() as ShadowRoot).host ?? null;
  let card: Element | null = diagram;
  const transparent = (colour: string) => /^transparent$|[,/]\s*0\)$/.test(colour);
  while (card && transparent(getComputedStyle(card).backgroundColor)) card = parentOf(card);
  if (!card) throw new Error("the diagram sits on no card");
  const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
  for (let text = walker.nextNode(); text; text = walker.nextNode()) {
    const owner = text.parentElement!;
    if (!text.textContent?.trim() || diagram.contains(owner) || owner.closest("svg")) continue;
    if (owner.getClientRects().length > 0) return owner;
  }
  throw new Error("the diagram's card shows no text of its own");
}

async function expectLegible(scheme: Scheme, what: string, target: Locator) {
  const { ratio, fg, bg, text } = await target.evaluate(contrastOf);
  expect(ratio, `${scheme}: ${what} "${text}" is ${fg} on ${bg}, contrast ${ratio}`).toBeGreaterThanOrEqual(4.5);
}

/** True once a Ring is open with a petal label laid out. Runs in the page. */
function ringIsOpen() {
  for (const host of document.querySelectorAll("[data-aperture-host]")) {
    const ring = host.shadowRoot?.querySelector("[data-aperture-ring-anchor]");
    for (const petal of ring?.querySelectorAll("[data-aperture-petal]") ?? []) {
      if (petal.getClientRects().length > 0) return true;
    }
  }
  return false;
}

/**
 * True once every finite animation in Aperture's shadow roots (the Ring's bloom, an overlay's
 * morph) has finished; they run on real time, not the page clock. Runs in the page.
 */
function apertureSettled() {
  return [...document.querySelectorAll("[data-aperture-host], [data-aperture-slot]")].every((host) =>
    (host.shadowRoot?.getAnimations() ?? []).every(
      (animation) => animation.playState !== "running" || !Number.isFinite(animation.effect?.getComputedTiming().endTime ?? Infinity),
    ),
  );
}

/**
 * Stops the script while the Ring is open and checks the "Zoom in" action's name is legible. The optical
 * skins name an action on the curve outside the dial once its key has hover or focus.
 */
const ringLabelLegible = (scheme: Scheme) => async (replay: Replay) => {
  await playUntil(replay.page, ringIsOpen);
  await settled(replay);
  const ring = replay.page.locator("[data-aperture-ring-anchor]");
  const always = ring.getByText("Zoom in", { exact: true }).filter({ visible: true });
  const named = ring.locator("[data-aperture-ring-label]").filter({ hasText: "Zoom in", visible: true });
  if ((await always.count()) === 0) {
    await ring.locator('[data-aperture-petal="zoomIn"]').focus();
    await named.first().waitFor({ timeout: 5_000 });
    await settled(replay);
  }
  const label = (await always.count()) > 0 ? always : named;
  expect(await label.count()).toBeGreaterThan(0);
  await expectLegible(scheme, "Ring petal label", label.first());
};

/**
 * Stops the script while the Ring is open and sweeps the real pointer round it in polar terms: round
 * the dial each sector lights its own key with no dead zone between keys, then out along Diagram's
 * angle into the arc corridor, where the fan holds and the lit option follows the pointer's angle.
 */
const polarSweep = async (replay: Replay) => {
  await playUntil(replay.page, ringIsOpen);
  await settled(replay);
  const { page } = replay;
  const ring = page.locator("[data-aperture-ring-anchor]");
  const box = (await ring.locator("[data-aperture-dial-centre]").boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const at = async (radius: number, degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    await page.mouse.move(centre.x + radius * Math.sin(angle), centre.y - radius * Math.cos(angle));
  };
  const petals = await ring.locator("[data-aperture-petal]").evaluateAll((keys) => keys.map((key) => key.getAttribute("data-aperture-petal")!));
  const step = 360 / petals.length;
  const lit = () => ring.locator("[data-aperture-petal][data-active]").getAttribute("data-aperture-petal");

  // Round the dial between the keys' wells and the rim, where no key's button is: each point
  // still lights its nearest key.
  for (let degrees = 5; degrees < 360; degrees += 10) {
    await at(62, degrees);
    expect(await lit(), `at ${degrees} degrees`).toBe(petals[Math.round(degrees / step) % petals.length]);
  }

  const diagram = petals.indexOf("diagram");
  expect(diagram).toBeGreaterThanOrEqual(0);
  await at(45, diagram * step);
  const options = ring.getByRole("group", { name: "Diagram options" });
  await options.waitFor({ timeout: 2_000 });
  await settled(replay);

  // Out into the corridor and along the arc: the fan holds, the key stays, the lit option moves.
  const seen: string[] = [];
  // The arc is laid out clockwise from just before the key, so the sweep runs well past it.
  for (let offset = -90; offset <= 150; offset += 3) {
    await at(90, diagram * step + offset);
    expect(await options.count(), `fan dropped at offset ${offset}`).toBe(1);
    expect(await lit()).toBe("diagram");
    const on = await options.locator(".op-seg[data-on]").getAttribute("aria-label");
    if (on && seen.at(-1) !== on) seen.push(on);
  }
  expect(seen).toEqual(["Flow", "Sequence", "Table", "Mind map"]);
  const glide = await ring.locator("[data-aperture-glide]").getAttribute("data-aperture-glide");
  expect(glide).not.toBeNull();

  // The noisy helper line under the dial is gone; the Queue toggle carries the hint.
  expect(await page.locator("[data-aperture-ring-hint]").count()).toBe(0);
  await page.mouse.move(5, 5);
};

/** The open ring's dial centre, and a mover in polar terms round it (degrees clockwise from twelve). */
async function dialPolar(replay: Replay) {
  await playUntil(replay.page, ringIsOpen);
  return dialOpen(replay);
}

/** As dialPolar, for a Ring that is already open. */
async function dialOpen(replay: Replay) {
  await settled(replay);
  const { page } = replay;
  const ring = page.locator("[data-aperture-ring-anchor]");
  const box = (await ring.locator("[data-aperture-dial-centre]").boundingBox())!;
  const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const point = (radius: number, degrees: number) => {
    const angle = (degrees * Math.PI) / 180;
    return { x: centre.x + radius * Math.sin(angle), y: centre.y - radius * Math.cos(angle) };
  };
  const petals = await ring.locator("[data-aperture-petal]").evaluateAll((keys) => keys.map((key) => key.getAttribute("data-aperture-petal")!));
  const step = 360 / petals.length;
  const angleOf = (id: string) => petals.indexOf(id) * step;
  const lit = () => ring.locator("[data-aperture-petal][data-active]").getAttribute("data-aperture-petal");
  const hover = async (id: string) => {
    // Focus lights the key first: a pointer hop from a fanned key toward its arc waits out the aim
    // grace, and the page's clock is paused while a test drives the ring.
    await ring.locator(`[data-aperture-petal="${id}"]`).focus();
    const { x, y } = point(45, angleOf(id));
    await page.mouse.move(x, y);
    expect(await lit(), `hovering ${id}`).toBe(id);
  };
  return { page, ring, centre, point, petals, angleOf, lit, hover };
}

/**
 * Menu aim: from a key's well straight out to each of its options, the way a hand moves, crossing
 * the neighbouring keys' sectors on the way. The key must hold, its fan must stay mounted, and the
 * option the line ends on must light.
 */
const straightToOptions = async (replay: Replay) => {
  const { page, ring, centre, hover, lit } = await dialPolar(replay);
  let tried = 0;
  for (const [id, name] of [
    ["redirect", "Redirect"],
    ["diagram", "Diagram"],
  ] as const) {
    await hover(id);
    const group = ring.getByRole("group", { name: `${name} options` });
    if (id === "diagram") await group.waitFor({ timeout: 2_000 });
    // Redirect's options come from the passage; a trace whose passage offers none has nothing to aim at.
    if ((await group.count()) === 0) continue;
    await settled(replay);
    const options = await group.locator(".op-seg").evaluateAll((segs) => segs.map((seg) => seg.getAttribute("aria-label")!));
    for (const option of options) {
      await hover(id);
      await group.waitFor({ timeout: 2_000 });
      // The option's angle, read from its curved text's middle, and a point in the corridor there.
      const target = await group.locator(`.op-seg[aria-label="${option}"] textPath`).evaluate((path) => {
        const text = path.closest("text")!;
        const box = text.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      });
      const angle = Math.atan2(target.x - centre.x, -(target.y - centre.y));
      const end = { x: centre.x + 90 * Math.sin(angle), y: centre.y - 90 * Math.cos(angle) };
      await page.mouse.move(end.x, end.y, { steps: 14 });
      expect(await lit(), `${name} -> ${option}: the key switched on the way`).toBe(id);
      expect(await group.count(), `${name} -> ${option}: the fan dropped`).toBe(1);
      expect(await group.locator(".op-seg[data-on]").getAttribute("aria-label"), `${name} -> ${option}`).toBe(option);
      tried += 1;
    }
  }
  expect(tried).toBeGreaterThanOrEqual(4);
  await page.mouse.move(5, 5);
};

/**
 * Every key's curved name is laid on a curve longer than the text, so SVG drops no glyph at either
 * end; a key with no options leaves no glide mark on the rim.
 */
const labelsWholeNoOrphans = async (replay: Replay) => {
  const { page, ring, petals, hover } = await dialPolar(replay);
  expect(petals.length).toBe(6);
  for (const id of petals) {
    await hover(id);
    await settled(replay);
    const fit = await ring.locator("[data-aperture-ring-label]").evaluate((text) => {
      const svg = text.ownerSVGElement!;
      const path = svg.querySelector<SVGPathElement>("[data-aperture-ring-label-path]")!;
      return { text: text.textContent, length: (text as SVGTextContentElement).getComputedTextLength(), room: path.getTotalLength() };
    });
    expect(fit.length, `"${fit.text}" fits its curve`).toBeGreaterThan(0);
    expect(fit.length, `"${fit.text}" is ${fit.length}px on a ${fit.room}px curve`).toBeLessThan(fit.room - 4);
    // The name sits on its own glass pill, filled and covering every letter, so page text behind it never shows through.
    const backed = await ring.locator("[data-aperture-ring-label]").evaluate((text) => {
      const backing = text.closest(".op-arc")!.querySelector<HTMLElement>("[data-aperture-ring-label-backing]");
      if (!backing) return null;
      const band = backing.querySelector<SVGPathElement>(".op-label-backing-band")!;
      const pill = band.getBoundingClientRect();
      const letters = text.getBoundingClientRect();
      const inside = letters.left >= pill.left - 1 && letters.right <= pill.right + 1 && letters.top >= pill.top - 1 && letters.bottom <= pill.bottom + 1;
      return { inside, fill: getComputedStyle(band).fill, blur: getComputedStyle(backing).backdropFilter };
    });
    expect(backed, `${id}: the name has a backing pill`).not.toBeNull();
    expect(backed!.inside, `${id}: the pill covers the name`).toBe(true);
    expect(backed!.fill, `${id}: the pill is filled`).not.toMatch(/^(none|rgba\(0, 0, 0, 0\))$/u);
    expect(backed!.blur, `${id}: the pill blurs what is behind it`).toMatch(/blur/u);
    const fanned = await ring.locator('[role="group"]').count();
    if (fanned === 0) {
      expect(await ring.locator("[data-aperture-glide]").count(), `${id} has no options, so no glide mark`).toBe(0);
      expect(await ring.locator(".op-glide").count(), `${id}: an orphan glide stroke`).toBe(0);
    }
  }
  for (const id of ["prove", "research"]) expect(petals).toContain(id);
  await page.mouse.move(5, 5);
};

const queueToggle = (replay: Replay) => replay.page.locator("[data-aperture-ring-anchor]").getByRole("button", { name: /Queue/u });
const fillOf = (target: Locator) => target.evaluate((el) => getComputedStyle(el).backgroundColor);

/**
 * Stops the batch script at its first Ring, turns Queue on with the real pointer and checks it reads
 * as on at rest, legibly; then, at the next Ring with one edit already queued, that the toggle is
 * still on, enabled and at full strength, with the count.
 */
const queueStaysLit = (scheme: Scheme) => async (replay: Replay) => {
  const { page } = replay;
  await playUntil(page, ringIsOpen);
  await settled(replay);
  const toggle = queueToggle(replay);
  expect(await toggle.getAttribute("aria-pressed")).toBe("false");
  const atRest = await fillOf(toggle);
  await toggle.click();
  await page.mouse.move(5, 5);
  await settled(replay);
  expect(await toggle.getAttribute("aria-pressed")).toBe("true");
  expect(await fillOf(toggle), "on reads differently from off, with no pointer over it").not.toBe(atRest);
  await expectLegible(scheme, "Queue toggle turned on", toggle);

  await playUntil(page, () =>
    [...document.querySelectorAll("[data-aperture-host]")].some((host) => host.shadowRoot?.querySelector("[data-aperture-queue-count]")),
  );
  await settled(replay);
  expect(await toggle.isDisabled(), "an edit is queued: the toggle stays enabled").toBe(false);
  expect(await toggle.getAttribute("aria-pressed")).toBe("true");
  expect(await toggle.evaluate((el) => getComputedStyle(el).opacity), "an edit is queued: the toggle is not faded").toBe("1");
  expect(await toggle.locator("[data-aperture-queue-count]").textContent()).toBe("1");
  await expectLegible(scheme, "Queue toggle with an edit queued", toggle);
};

/** After the batch is sent, a new selection's Ring shows Queue off again. */
async function queueOffAfterSend(replay: Replay) {
  const { page } = replay;
  await page.evaluate(() => {
    const range = window.__apertureReplay!.quoteRange("turn-2", "Write the rollback down before you start");
    document.getSelection()!.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
  });
  for (let waited = 0; waited < 1_000 && !(await page.evaluate(ringIsOpen)); waited += 50) await page.clock.runFor(50);
  expect(await page.evaluate(ringIsOpen), "a new selection after the send opens its Ring").toBe(true);
  expect(await queueToggle(replay).getAttribute("aria-pressed")).toBe("false");
}

const overlay = '[data-aperture-turn="turn-2"] [data-aperture-slot]';
const turn = '[data-aperture-turn="turn-2"]';
const diagramSvg = `${overlay} [data-aperture-mermaid="rendered"] svg`;

describe.each<Scheme>(["light", "dark"])("replay page in the %s scheme (run `npm run build:replay` first)", (scheme) => {
  it("rewrites the selected sentence in place, legibly, with the Ring legible on the way", async () => {
    await played(
      "rewrite",
      scheme,
      async (replay) => {
        expect(await visible(replay, overlay, "Jitter spreads the misses across the window")).toBe(1);
        expect(await visible(replay, turn, "so popular keys do not all expire in the same second")).toBe(0);
        const rewritten = replay.page.locator(overlay).getByText("Jitter spreads the misses across the window");
        await expectLegible(scheme, "rewritten overlay text", rewritten);
        // An unselected paragraph of the same answer: the overlay still shows the whole turn.
        expect(await visible(replay, overlay, "Invalidate on writes as well as on expiry.")).toBe(1);
        await expectLegible(scheme, "unselected overlay text", replay.page.locator(overlay).getByText("Invalidate on writes as well as on expiry."));
      },
      { midway: ringLabelLegible(scheme) },
    );
  }, 90_000);

  it("applies three queued edits as one batch", async () => {
    await played("batch", scheme, async (replay) => {
      expect(await visible(replay, overlay, "Staff pay with real cards")).toBe(1);
      expect(await visible(replay, overlay, "fix the stop thresholds before the numbers arrive")).toBe(1);
      expect(await visible(replay, overlay, "Weekend and Monday traffic shows problems a quiet Tuesday hides.")).toBe(1);
      expect(await visible(replay, turn, "Staff accounts exercise the full flow")).toBe(0);
      expect(await replay.page.locator('[role="region"]').count()).toBe(0);
      await expectLegible(scheme, "rewritten batch sentence", replay.page.locator(overlay).getByText("Staff pay with real cards"));
    });
  }, 90_000);

  it("unfolds a passage into an inline Mermaid diagram, legible on its card", async () => {
    await played("diagram", scheme, async (replay) => {
      const diagram = replay.page.locator(diagramSvg);
      await diagram.waitFor({ state: "visible", timeout: 15_000 });
      expect(await visible(replay, overlay, "Dead-letter queue")).toBeGreaterThan(0);
      await expectLegible(scheme, "Mermaid node label", replay.page.locator(`${diagramSvg} .node`).getByText("Dead-letter queue"));
      // A prose paragraph of the same answer, outside the diagram.
      const prose = "Each job enters the queue with an attempt count of zero.";
      expect(await visible(replay, overlay, prose)).toBe(1);
      await expectLegible(scheme, "overlay prose beside the diagram", replay.page.locator(overlay).getByText(prose));
      const cardText = await replay.page.locator(`${overlay} [data-aperture-mermaid="rendered"]`).evaluateHandle(cardTextOf);
      const { ratio, fg, bg, text } = await cardText.evaluate(contrastOf);
      expect(ratio, `${scheme}: diagram card text "${text}" is ${fg} on ${bg}, contrast ${ratio}`).toBeGreaterThanOrEqual(4.5);
    });
  }, 90_000);

  it("runs an action once with its prompt edited in the pencil's editor", async () => {
    // The editor's prompt field takes focus; the selection must hold or the ring and editor close.
    await played("edit-prompt", scheme, async (replay) => {
      expect(await visible(replay, overlay, "Crashed jobs rerun on lease expiry")).toBe(1);
      expect(await visible(replay, turn, "so its lease runs out and another worker picks the job up")).toBe(0);
      await expectLegible(scheme, "condensed sentence", replay.page.locator(overlay).getByText("Crashed jobs rerun on lease expiry"));
    });
  }, 90_000);

  it("picks Table from Diagram's variants", async () => {
    await played("variants", scheme, async (replay) => {
      expect(await visible(replay, overlay, "Attempt counter")).toBeGreaterThan(0);
      expect(await replay.page.locator(`${overlay} table`).count()).toBe(1);
    });
  }, 90_000);

  it("rearranges the ring and switches it to the frost skin from the Actions panel", async () => {
    await played("customise", scheme, async (replay) => {
      expect(await replay.page.locator('[data-aperture-skin="frost"]').count()).toBe(1);
      expect(await replay.page.getByRole("dialog", { name: "Customize actions" }).count()).toBe(0);
    });
  }, 90_000);

  it("switches the ring through every skin and ends on Lens with the panel closed", async () => {
    await played("skins", scheme, async (replay) => {
      expect(await replay.page.locator('[data-aperture-skin="lens"]').count()).toBe(1);
      expect(await replay.page.getByRole("dialog", { name: "Customize actions" }).count()).toBe(0);
    });
  }, 90_000);

it.each(["lens", "liquid", "frost"])("lights the Queue toggle while it is on, keeps it lit and unfaded with an edit queued, and turns it off once sent, in the %s skin", async (skin) => {
    await played("batch", scheme, queueOffAfterSend, { skin, midway: queueStaysLit(scheme) });
  }, 90_000);

  it.each(["lens", "liquid", "frost"])("tracks the pointer round the %s ring and along its option arc", async (skin) => {
    await played("diagram", scheme, async () => {}, { skin, midway: polarSweep });
  }, 90_000);

  it.each(["lens", "liquid", "frost"])("keeps the key and its fan on a straight line out to each option in the %s skin", async (skin) => {
    await played("diagram", scheme, async () => {}, { skin, midway: straightToOptions });
  }, 90_000);

  it.each(["lens", "liquid", "frost"])("names every key whole, with no orphan glide mark, in the %s skin", async (skin) => {
    await played("diagram", scheme, async () => {}, { skin, midway: labelsWholeNoOrphans });
  }, 90_000);

  it.each(["lens", "liquid", "frost"])("shows a legible Ring label in the %s skin", async (skin) => {
    await played("diagram", scheme, async () => {}, { skin, midway: ringLabelLegible(scheme) });
  }, 90_000);
});

/**
 * Opens the variants trace's Ring by hand on the passage its Exchange was recorded against (no
 * script plays), lights Diagram, whose fan offers Table, and hands over to a check that drives the
 * real pointer and keyboard.
 */
async function diagramFanned(skin: string, check: (fan: Awaited<ReturnType<typeof dialOpen>> & { replay: Replay; group: Locator; table: { x: number; y: number }; tableAngle: number }) => Promise<void>) {
  const replay: Replay = await launchReplay({ trace: "variants", skin, play: "manual", viewport: { width: 1280, height: 800 }, colorScheme: "light" });
  try {
    const { page } = replay;
    const passage = page.locator(`${turn} [data-aperture-original] p`).filter({ hasText: "If the job throws" });
    await passage.waitFor({ state: "visible", timeout: 5_000 });
    await passage.evaluate((p) => document.getSelection()!.selectAllChildren(p));
    const handle = page.locator("[data-aperture-handle]");
    for (let waited = 0; waited < 2_000 && (await handle.count()) === 0; waited += 50) await page.clock.runFor(50);
    await handle.click();
    for (let waited = 0; waited < 2_000 && !(await page.evaluate(ringIsOpen)); waited += 50) await page.clock.runFor(50);
    const polar = await dialOpen(replay);
    await polar.hover("diagram");
    const group = polar.ring.getByRole("group", { name: /^Diagram options/u });
    await group.waitFor({ timeout: 2_000 });
    await settled(replay);
    const table = await group.locator('.op-seg[aria-label="Table"] textPath').evaluate((path) => {
      const box = path.closest("text")!.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    });
    const tableAngle = (Math.atan2(table.x - polar.centre.x, -(table.y - polar.centre.y)) * 180) / Math.PI;
    await check({ ...polar, replay, group, table, tableAngle });
    expect(await replay.page.evaluate(() => document.documentElement.dataset["replayGap"])).toBeUndefined();
    expect(replay.failures).toEqual([]);
  } finally {
    await replay.close();
  }
}

/**
 * A hand's straight move: eased in and out over `frames` pointer moves, with a frame of the page's
 * clock (16 ms) passing between them, so timers the ring starts on the way run as they would.
 */
async function glide(page: Replay["page"], from: { x: number; y: number }, to: { x: number; y: number }, frames: number) {
  for (let frame = 1; frame <= frames; frame += 1) {
    const t = frame / frames;
    const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    await page.mouse.move(from.x + (to.x - from.x) * eased, from.y + (to.y - from.y) * eased);
    await page.clock.runFor(16);
  }
}

/** The edits waiting in the Queue tray. */
const queuedCount = (replay: Replay) => replay.page.getByRole("region", { name: "Queued edits" }).locator("li").count();
const tableSent = (replay: Replay) => replay.page.locator(`${overlay} table`).count();

describe("aiming into a fanned key's options (run `npm run build:replay` first)", () => {
  it.each(["lens", "liquid", "frost"])("keeps the fan through a fast overshoot past the corridor, and a flick released there picks the aligned option, in the %s skin", async (skin) => {
    await diagramFanned(skin, async ({ page, ring, point, angleOf, group, tableAngle, replay }) => {
      // A fast move from Diagram's well, past the arc and well past its corridor, on Table's angle.
      const over = point(150, tableAngle);
      await page.mouse.move(over.x, over.y, { steps: 3 });
      await page.clock.runFor(400);
      expect(await group.count(), "the fan dropped on the overshoot").toBe(1);
      expect(await ring.locator("[data-aperture-petal][data-active]").getAttribute("data-aperture-petal")).toBe("diagram");
      expect(await group.locator(".op-seg[data-on]").getAttribute("aria-label")).toBe("Table");

      // A flick: pressed on Diagram's key, flung past the arc on Table's angle and let go out there.
      const well = point(45, angleOf("diagram"));
      await page.mouse.move(well.x, well.y);
      await page.mouse.down();
      await page.mouse.move(over.x, over.y, { steps: 3 });
      await page.mouse.up();
      for (let waited = 0; waited < 6_000 && (await tableSent(replay)) === 0; waited += 100) await page.clock.runFor(100);
      expect(await tableSent(replay), "the flick sent Table's edit, and its recorded reply came back as a table").toBe(1);
    });
  }, 90_000);

  it("keeps the fan open on a straight trip from each option down to the footer's Queue, turns Queue on, then queues the option clicked next", async () => {
    await diagramFanned("lens", async ({ page, ring, group, replay, hover }) => {
      const toggle = queueToggle(replay);
      const box = (await toggle.boundingBox())!;
      const queue = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const optionAt = (name: string) =>
        group.locator(`.op-seg[aria-label="${name}"] textPath`).evaluate((path) => {
          const text = path.closest("text")!.getBoundingClientRect();
          return { x: text.left + text.width / 2, y: text.top + text.height / 2 };
        });
      // Table last: from it Queue is turned on and the trip goes back up.
      for (const name of ["Flow", "Sequence", "Mind map", "Table"]) {
        await hover("diagram");
        await group.waitFor({ timeout: 2_000 });
        const from = await optionAt(name);
        await glide(page, from, from, 1);
        await glide(page, from, queue, 40);
        await page.clock.runFor(400);
        expect(await group.count(), `${name} -> Queue: the fan dropped on the way to the footer`).toBe(1);
        expect(await ring.locator("[data-aperture-petal][data-active]").getAttribute("data-aperture-petal"), `${name} -> Queue: the key switched`).toBe("diagram");
      }
      await page.mouse.down();
      await page.mouse.up();
      await page.clock.runFor(400);
      expect(await toggle.getAttribute("aria-pressed")).toBe("true");
      expect(await group.count(), "the fan dropped when Queue was turned on").toBe(1);
      expect(await group.getAttribute("aria-label"), "the options say a click queues").toMatch(/a click queues/u);

      // Straight back up across the dial to Table: the fan holds and Table lights, then a click queues it.
      await glide(page, queue, await optionAt("Table"), 40);
      expect(await group.locator(".op-seg[data-on]").getAttribute("aria-label")).toBe("Table");
      await page.mouse.down();
      await page.mouse.up();
      await page.clock.runFor(1_000);
      expect(await queuedCount(replay)).toBe(1);
      expect(await tableSent(replay), "a queued option is not sent").toBe(0);
    });
  }, 90_000);

  it("queues a fanned option on Shift+click, with the arc saying so while Shift is held, and sends nothing", async () => {
    await diagramFanned("lens", async ({ page, group, table, replay }) => {
      await page.mouse.move(table.x, table.y, { steps: 4 });
      expect(await group.getAttribute("aria-label")).toBe("Diagram options");
      await page.keyboard.down("Shift");
      expect(await group.getAttribute("aria-label"), "Shift held: the options say a click queues").toMatch(/a click queues/u);
      expect(await group.locator(".op-seg-queue").count()).toBe(4);
      await page.mouse.down();
      await page.mouse.up();
      await page.keyboard.up("Shift");
      await page.clock.runFor(1_000);
      expect(await queuedCount(replay)).toBe(1);
      expect(await tableSent(replay), "a Shift+clicked option is not sent").toBe(0);
    });
  }, 90_000);
});

describe("a pointer drag on the replay page (run `npm run build:replay` first)", () => {
  it("shows no Handle or Ring while the pointer drags, and the Handle on release with no pause, even with a late selectionchange", async () => {
    const replay: Replay = await launchReplay({ trace: "rewrite", play: "manual", viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    try {
      const { page } = replay;
      const shown = () =>
        page.evaluate(() => {
          const root = document.querySelector("[data-aperture-host]")?.shadowRoot;
          return { handle: root?.querySelector("[data-aperture-handle]") != null, ring: root?.querySelector("[data-aperture-ring-anchor]") != null };
        });
      const passage = page.locator('[data-aperture-turn="turn-2"] [data-aperture-original] p').first();
      await passage.waitFor({ state: "visible", timeout: 5_000 });
      const box = (await passage.boundingBox())!;
      const line = box.y + 10;
      await page.mouse.move(box.x + 2, line);
      await page.mouse.down();
      for (const share of [0.2, 0.4, 0.6, 0.8]) {
        await page.mouse.move(box.x + box.width * share, line, { steps: 4 });
        await page.clock.runFor(400);
        expect(await shown(), `dragging, ${share * 100}% across`).toEqual({ handle: false, ring: false });
      }
      await page.mouse.up();
      // The drag's last selectionchange can reach the page after pointerup; it must not hold the Handle back.
      await page.evaluate(() => document.dispatchEvent(new Event("selectionchange")));
      expect(await page.evaluate(() => document.getSelection()!.toString().length)).toBeGreaterThan(20);
      await page.clock.runFor(16);
      await page.waitForFunction(() => document.querySelector("[data-aperture-host]")?.shadowRoot?.querySelector("[data-aperture-handle]") != null, undefined, { timeout: 2_000 });
      expect(replay.failures).toEqual([]);
    } finally {
      await replay.close();
    }
  }, 60_000);
});
