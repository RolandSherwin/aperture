// The `drive` proof: real Playwright mouse and keyboard input against the built replay page.
// Never locator.click(), element.click(), dispatchEvent or a scripted selection: a hand's input only.
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { findChrome, launchReplay } from "../../../../scripts/replayBrowser.mjs";

export const root = fileURLToPath(new URL("../../../../", import.meta.url));
export const EVIDENCE_PREFIX = "verify-aperture-";

const TURN = '[data-aperture-turn="turn-2"]';
const PASSAGE = `${TURN} [data-aperture-original] p`;
const SLOT = `${TURN} [data-aperture-slot]`;

/** A fresh dir under the OS temp dir, or `out`, which must lie outside the repo. */
export function evidenceDir(out) {
  if (!out) return mkdtempSync(join(tmpdir(), EVIDENCE_PREFIX));
  const dir = resolve(out);
  const inside = relative(root, dir);
  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    throw Object.assign(new Error(`--out ${dir} is inside the repo; pick a dir outside it, or leave --out off for a temp dir.`), { usage: true });
  }
  mkdirSync(dir, { recursive: true });
  return dir;
}

class StepError extends Error {}
const must = (condition, message) => {
  if (!condition) throw new StepError(message);
};

/** Runs the page clock in `sliceMs` slices until `probe()` is truthy or `limitMs` passes. */
async function advanceUntil(page, probe, { limitMs = 2_000, sliceMs = 50 } = {}) {
  for (let waited = 0; waited <= limitMs; waited += sliceMs) {
    if (await probe()) return true;
    await page.clock.runFor(sliceMs);
  }
  return Boolean(await probe());
}

/** Runs the clock until no edit is working and no diagram is still drawing (Mermaid draws on real time). */
async function repliesDone(page, what) {
  const busy = page.locator("[data-aperture-working-count], [data-aperture-mermaid='pending']");
  const done = await advanceUntil(
    page,
    async () => {
      await page.waitForTimeout(20);
      return (await busy.count()) === 0;
    },
    { limitMs: 10_000, sliceMs: 100 },
  );
  must(done, `${what} was still working after 10 s of page clock`);
  await page.waitForFunction(settledAnimations, undefined, { timeout: 5_000 });
}

function ringIsOpen() {
  for (const host of document.querySelectorAll("[data-aperture-host]")) {
    for (const petal of host.shadowRoot?.querySelector("[data-aperture-ring-anchor]")?.querySelectorAll("[data-aperture-petal]") ?? []) {
      if (petal.getClientRects().length > 0) return true;
    }
  }
  return false;
}

/** A real mouse drag from a paragraph's first character to past the end of its last line. */
async function dragSelect(page, passage) {
  await passage.waitFor({ state: "visible", timeout: 5_000 });
  const box = await passage.boundingBox();
  must(box, "the passage has no box to drag across");
  const top = box.y + 8;
  const bottom = box.y + box.height - 8;
  await page.mouse.move(box.x + 1, top);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, (top + bottom) / 2, { steps: 8 });
  await page.mouse.move(box.x + box.width - 1, bottom, { steps: 8 });
  await page.mouse.up();
  const length = await page.evaluate(() => document.getSelection()?.toString().length ?? 0);
  must(length > 20, `the drag selected ${length} characters, not more than 20`);
  const handle = page.locator("[data-aperture-host] [data-aperture-handle]");
  must(await advanceUntil(page, async () => (await handle.count()) > 0), "the Handle never appeared after the drag");
  return length;
}

/** Presses and releases the real mouse on the Handle's centre, then waits for the Ring. */
async function openRing(page) {
  const box = await page.locator("[data-aperture-handle]").first().boundingBox();
  must(box, "the Handle has no box to press");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await page.mouse.down();
  await page.mouse.up();
  must(await advanceUntil(page, () => page.evaluate(ringIsOpen)), "pressing the Handle did not open the Ring");
  await page.waitForFunction(settledAnimations, undefined, { timeout: 5_000 });
  const ring = page.locator("[data-aperture-ring-anchor]");
  const dial = await ring.locator("[data-aperture-dial-centre]").boundingBox();
  must(dial, "the open Ring has no dial centre");
  const centre = { x: dial.x + dial.width / 2, y: dial.y + dial.height / 2 };
  const petals = await ring.locator("[data-aperture-petal]").evaluateAll((keys) => keys.map((key) => key.getAttribute("data-aperture-petal")));
  const point = (radius, degrees) => {
    const angle = (degrees * Math.PI) / 180;
    return { x: centre.x + radius * Math.sin(angle), y: centre.y - radius * Math.cos(angle) };
  };
  const angleOf = (id) => {
    must(petals.includes(id), `the Ring has no "${id}" key (keys: ${petals.join(", ")})`);
    return (petals.indexOf(id) * 360) / petals.length;
  };
  /** Moves the real mouse into a key's well and checks that key lit. */
  const light = async (id) => {
    const { x, y } = point(45, angleOf(id));
    await page.mouse.move(x, y, { steps: 5 });
    const lit = () => ring.locator("[data-aperture-petal][data-active]").getAttribute("data-aperture-petal").catch(() => null);
    must(await advanceUntil(page, async () => (await lit()) === id, { limitMs: 1_000, sliceMs: 16 }), `moving onto the "${id}" key did not light it (lit: ${await lit()})`);
  };
  return { ring, centre, point, angleOf, light };
}

/** True once every finite animation in Aperture's shadow roots has finished. Runs in the page. */
function settledAnimations() {
  return [...document.querySelectorAll("[data-aperture-host], [data-aperture-slot]")].every((host) =>
    (host.shadowRoot?.getAnimations() ?? []).every((a) => a.playState !== "running" || !Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)),
  );
}

/** Opens a trace, runs `body`, and checks the page stayed clean: no failures and no replay gap. */
async function withReplay(trace, body) {
  const replay = await launchReplay({ trace, play: "manual" });
  try {
    await body(replay.page);
    const gap = await replay.page.evaluate(() => document.documentElement.dataset.replayGap);
    must(gap === undefined, `the ${trace} trace has no recorded reply for what was sent: ${gap}`);
    must(replay.failures.length === 0, `the ${trace} page reported: ${replay.failures.join("; ")}`);
  } finally {
    await replay.close();
  }
}

/** The step a trace's note card comes from: its first scripted petal click on an attach exchange. */
function attachPetal(trace) {
  const { script, exchanges } = JSON.parse(readFileSync(join(root, `adapters/replay/traces/${trace}.json`), "utf8"));
  for (const [at, step] of script.entries()) {
    if (step.kind !== "click" || !step.target.startsWith("petal:")) continue;
    const petal = step.target.slice("petal:".length);
    const select = script.slice(0, at).findLast((s) => s.kind === "select");
    if (select && exchanges.some((x) => x.prompt.includes(`mode=attach op=${petal} `))) return { petal, quote: select.quote };
  }
  throw new StepError(`the ${trace} trace scripts no petal click with an attach exchange`);
}

async function contactSheet(dir, shots) {
  const tiles = shots
    .map(({ name, path }) => `<figure><img src="data:image/png;base64,${readFileSync(path).toString("base64")}"><figcaption>${name}</figcaption></figure>`)
    .join("");
  const html = `<!doctype html><style>body{margin:0;padding:16px;background:#111;font:16px system-ui,sans-serif;color:#eee}
main{display:grid;grid-template-columns:repeat(2,1fr);gap:16px}figure{margin:0}img{width:100%;display:block;border:1px solid #444}
figcaption{padding:6px 2px}</style><main>${tiles}</main>`;
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.setContent(html, { waitUntil: "load" });
    const path = join(dir, "contact-sheet.png");
    await page.screenshot({ path, fullPage: true });
    return path;
  } finally {
    await browser.close();
  }
}

export async function drive({ out, json }) {
  const dir = evidenceDir(out);
  const steps = [];
  const shots = [];
  const shot = async (page, file, name) => {
    const path = join(dir, file);
    await page.screenshot({ path });
    shots.push({ name, path });
  };
  const step = async (name, run) => {
    try {
      const detail = await run();
      steps.push({ name, ok: true, detail });
    } catch (error) {
      steps.push({ name, ok: false, detail: error.message.split("\n")[0] });
    }
    const last = steps.at(-1);
    if (!json) console.log(`${last.ok ? "ok  " : "FAIL"} ${name}: ${last.detail}`);
    return last.ok;
  };

  // a + b: a real drag selects a passage, the Handle shows, a real press opens the Ring.
  await step("launch rewrite", () =>
    withReplay("rewrite", async (page) => {
      const selected = await step("selection", async () => {
        const length = await dragSelect(page, page.locator(PASSAGE).first());
        await shot(page, "01-selection.png", "1. Drag selection + Handle (rewrite)");
        return `dragged ${length} characters; Handle shown`;
      });
      await step("ring open", async () => {
        must(selected, "skipped: the selection step failed");
        const { ring } = await openRing(page);
        const keys = await ring.locator("[data-aperture-petal]").count();
        await shot(page, "02-ring.png", "2. Ring opened from the Handle (rewrite)");
        return `Ring open with ${keys} keys`;
      });
    }).then(() => "page clean: no failures, no replay gap"),
  );

  // c: polar overshoot flick from Diagram's well out past the arc on Table's angle.
  await step("launch variants", () =>
    withReplay("variants", async (page) => {
      await step("polar flick", async () => {
        await dragSelect(page, page.locator(PASSAGE).filter({ hasText: "If the job throws" }));
        const { ring, centre, point, angleOf, light } = await openRing(page);
        await light("diagram");
        const group = ring.getByRole("group", { name: /^Diagram options/u });
        await group.waitFor({ timeout: 2_000 }).catch(() => must(false, "lighting Diagram did not fan its options"));
        await page.waitForFunction(settledAnimations, undefined, { timeout: 5_000 });
        const table = await group.locator('.op-seg[aria-label="Table"] textPath').evaluate((path) => {
          const box = path.closest("text").getBoundingClientRect();
          return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
        });
        const tableAngle = (Math.atan2(table.x - centre.x, -(table.y - centre.y)) * 180) / Math.PI;
        const well = point(45, angleOf("diagram"));
        const over = point(150, tableAngle);
        await page.mouse.move(well.x, well.y);
        await page.mouse.down();
        await page.mouse.move(over.x, over.y, { steps: 3 });
        await page.mouse.up();
        const tables = page.locator(`${SLOT} table`);
        must(await advanceUntil(page, async () => (await tables.count()) > 0, { limitMs: 6_000, sliceMs: 100 }), "the flick's Table reply never rendered as a table");
        await page.mouse.move(5, 5);
        await repliesDone(page, "the Table reply");
        await shot(page, "03-flick.png", "3. Polar flick Diagram -> Table (variants)");
        return `flicked at ${Math.round(tableAngle)} deg; the recorded reply rendered a table`;
      });
    }).then(() => "page clean: no failures, no replay gap"),
  );

  // d: a petal whose exchange attaches its reply as an output card under the turn.
  await step("launch note", () =>
    withReplay("note", async (page) => {
      await step("output card", async () => {
        const { petal, quote } = attachPetal("note");
        const head = quote.slice(0, 40);
        await dragSelect(page, page.locator(PASSAGE).filter({ hasText: head }));
        const { light, point, angleOf } = await openRing(page);
        await light(petal);
        const well = point(45, angleOf(petal));
        await page.mouse.move(well.x, well.y);
        await page.mouse.down();
        await page.mouse.up();
        const card = page.locator(`${SLOT} [data-aperture-note]`);
        must(await advanceUntil(page, async () => (await card.count()) > 0, { limitMs: 8_000, sliceMs: 100 }), `pressing "${petal}" never showed an output card`);
        await page.mouse.move(5, 5);
        await repliesDone(page, `the ${petal} reply`);
        must((await card.locator("svg").count()) > 0, `the ${petal} card finished with no drawn diagram`);
        await shot(page, "04-card.png", `4. Output card from the ${petal} key (note)`);
        return `pressed "${petal}"; its attach reply showed as an output card`;
      });
    }).then(() => "page clean: no failures, no replay gap"),
  );

  let sheet = null;
  if (shots.length > 0) {
    await step("contact sheet", async () => {
      sheet = await contactSheet(dir, shots);
      return sheet;
    });
  }
  const ok = steps.every((s) => s.ok) && shots.length === 4;
  const screenshots = shots.map((s) => s.path);
  if (json) console.log(JSON.stringify({ v: 1, kind: "live", ok, evidence: dir, screenshots, contactSheet: sheet, steps }));
  else console.log(`${ok ? "PASS" : "FAIL"}: evidence in ${dir}`);
  return ok ? 0 : 1;
}
