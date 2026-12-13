#!/usr/bin/env node
// Proves Aperture inside T3 Code itself: starts the real T3 Code server from a built checkout on a
// throwaway data folder, answers through a scripted agent (./agent.mjs), opens T3's own web app in
// headless Chromium and drives the loop a person would: select, ring, edit in place, diagram, dial, a normal
// message, reload.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { chromium } from "playwright-core";

import { findChrome } from "../../../scripts/replayBrowser.mjs";
import { getJson, projectionOf, seedThread, until, waitForRuns } from "./t3.mjs";

const USAGE = "usage: node adapters/t3-custom-frontend/check/run.mjs --t3 <built T3 Code checkout> [--shots <folder>]\n" +
  "  Build the checkout first with `npm run build:t3`. Screenshots go to --shots (default build/t3-check).";
const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const t3 = flag("--t3");
if (!t3) {
  console.error(`check: name the T3 Code checkout with --t3\n${USAGE}`);
  process.exit(2);
}
const shots = resolve(flag("--shots") ?? "build/t3-check");
mkdirSync(shots, { recursive: true });

const run = promisify(execFile);
const bin = join(resolve(t3), "apps/server/src/bin.ts");
const home = mkdtempSync(join(tmpdir(), "aperture-t3-"));
const workspace = join(home, "workspace");
mkdirSync(workspace);
// Every prompt the scripted agent gets lands here, so the check can read what the agent was told.
const AGENT_LOG = join(home, "agent.ndjson");
writeFileSync(AGENT_LOG, "");
const agentLog = () => readFileSync(AGENT_LOG, "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line));
const cli = async (...argv) => (await run(process.execPath, [bin, ...argv, "--base-dir", home])).stdout.trim();
const freePort = () =>
  new Promise((done) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address();
      probe.close(() => done(port));
    });
  });

const DESKTOP_POLICY = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' https://challenges.cloudflare.com",
  "connect-src 'self' blob: http: https: ws: wss:",
  "img-src 'self' t3code: blob: data: http: https:",
  "media-src 'self' t3code: blob: http: https:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' t3code: data:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob: http: https:",
  "object-src 'self' blob: http: https:",
  "form-action 'self'",
].join("; ");

/** Claims that failed but let the run go on, so one round reports every later claim too. */
const deferred = [];
const ok = (step) => console.log(`ok   ${step}`);
const note = (fact) => console.log(`note ${fact}`);
let server;
let browser;
let page;
const failures = [];
try {
  const token = await cli("auth", "session", "issue", "--token-only");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [bin, "serve", "--port", String(port), "--host", "127.0.0.1", "--base-dir", home, workspace], {
    stdio: "ignore",
    env: { ...process.env, T3CODE_NO_BROWSER: "1", APERTURE_AGENT_LOG: AGENT_LOG },
  });
  for (let tries = 0; ; tries++) {
    try {
      await getJson(base, token, "/api/orchestration/shell");
      break;
    } catch (error) {
      if (tries > 100) throw new Error(`the T3 Code server did not start: ${error.message}`);
      await new Promise((wait) => setTimeout(wait, 300));
    }
  }
  ok("T3 Code server answers on its own data folder");

  const { threadId } = await seedThread(base, token, {
    agentPath: fileURLToPath(new URL("./agent.mjs", import.meta.url)),
    workspaceRoot: workspace,
    question: "How does our job queue handle a job that keeps failing?",
  });
  await waitForRuns(base, token, threadId, 1);
  ok("a thread started over the real RPC and the scripted agent replied");

  const pairing = JSON.parse(await cli("auth", "pairing", "create", "--json"));
  browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  page.on("pageerror", (error) => failures.push(`${error} at ${(error.stack ?? "").split("\n").slice(1, 7).map((line) => line.trim().slice(0, 140)).join(" < ")}`));
  // The desktop app serves a custom frontend under this policy (T3 Code's ElectronProtocol.ts), so the
  // page gets the same one here, as a meta tag set before any of its scripts run: no eval, inline styles allowed.
  await page.addInitScript((policy) => {
    const add = () => {
      if (!document.head) return false;
      const meta = document.createElement("meta");
      meta.httpEquiv = "Content-Security-Policy";
      meta.content = policy;
      document.head.prepend(meta);
      return true;
    };
    if (!add()) new MutationObserver((_, observer) => add() && observer.disconnect()).observe(document, { childList: true, subtree: true });
    document.addEventListener("securitypolicyviolation", (event) => console.error(`[policy] ${event.violatedDirective} blocked ${event.blockedURI}`));
  }, DESKTOP_POLICY);
  page.on("console", (message) => message.text().startsWith("[policy]") && failures.push(message.text()));
  /** A screenshot of the page at rest: Aperture eases a block that grew, and a frame mid-ease is not the layout. */
  const shot = async (name) => {
    await page.evaluate(() =>
      Promise.all(
        [document, ...[...document.querySelectorAll("[data-aperture-slot]")].flatMap((slot) => slot.shadowRoot ?? [])]
          .flatMap((root) => root.getAnimations())
          .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
          .map((animation) => animation.finished.catch(() => {})),
      ),
    );
    await page.screenshot({ path: join(shots, `${name}.png`) });
  };
  await page.goto(`${base}/pair#token=${pairing.credential}`);
  await page.getByText("Aperture check").first().click({ timeout: 30_000 });
  const turn = page.locator("[data-aperture-turn]").first();
  await turn.waitFor({ timeout: 30_000 });
  await page.locator("[data-aperture-host]").waitFor({ state: "attached" });
  ok("T3 Code's own layout shows the thread, and Aperture is mounted on the assistant reply");

  /** Drags the mouse across `quote` where it shows: in a reply's own text, or in an edited reply's slot. */
  const showing = () =>
    page.evaluate(() => {
      const roots = [...document.querySelectorAll("[data-aperture-host]")].flatMap((host) => host.shadowRoot ?? []);
      const has = (selector) => roots.some((root) => root.querySelector(selector) !== null);
      return { handle: has("[data-aperture-handle]"), ring: has("[data-aperture-ring-anchor]") };
    });
  /**
   * Drags the mouse across `quote` (or from `quote` to the end of `until`) where it shows: in a reply's
   * own text, or in an edited reply's slot. Nothing of Aperture's may show while the button is down.
   */
  const drag = async (quote, where = "first", until = quote) => {
    const ends = await page.evaluate(
      async ([text, pick, last]) => {
        const locate = (text) => {
          const roots =
            pick === "slot" || pick === "last-slot"
              ? [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot).filter(Boolean)
              : [...document.querySelectorAll("[data-aperture-turn] [data-aperture-original]:not([hidden])")];
          for (const root of pick === "last" || pick === "last-slot" ? roots.reverse() : roots) {
            const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
            for (let node = walker.nextNode(); node; node = walker.nextNode()) {
              const at = node.textContent.indexOf(text);
              if (at < 0) continue;
              const range = document.createRange();
              range.setStart(node, at);
              range.setEnd(node, at + text.length);
              return range;
            }
          }
          return null;
        };
        // A mouse can only drag what is on screen, and a virtualized list may rebuild the row as it scrolls.
        locate(text)?.startContainer.parentElement.scrollIntoView({ block: "center" });
        await new Promise((settled) => setTimeout(settled, 400));
        const from = locate(text)?.getClientRects()[0];
        const to = [...(locate(last)?.getClientRects() ?? [])].at(-1);
        return from && to ? { from: { x: from.left + 1, y: from.top + from.height / 2 }, to: { x: to.right - 1, y: to.top + to.height / 2 } } : null;
      },
      [quote, where, until],
    );
    if (!ends) return false;
    await page.mouse.move(ends.from.x, ends.from.y);
    await page.mouse.down();
    await page.mouse.move(ends.to.x, ends.to.y, { steps: 12 });
    // A person pauses at the end of a drag before letting go; nothing may have appeared by then.
    await page.waitForTimeout(450);
    const during = await showing();
    await page.mouse.up();
    if (during.handle || during.ring) throw new Error(`Aperture showed ${during.ring ? "the ring" : "its handle"} while the mouse was still dragging`);
    return true;
  };
  /** Types a normal message into T3 Code's own composer and waits for its reply to finish. */
  const say = async (text, runs) => {
    await page.locator('[contenteditable="true"]').first().click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await waitForRuns(base, token, threadId, runs);
  };
  /** The side chats Aperture opened beside this thread. */
  const sideChats = async () =>
    (await getJson(base, token, "/api/orchestration/shell")).threads.filter((thread) => thread.lineage?.sideChat === true && thread.lineage.parentThreadId === threadId);
  const scrollToTop = async () => {
    await page.mouse.move(740, 420);
    for (let i = 0; i < 6; i++) {
      await page.mouse.wheel(0, -4000);
      await page.waitForTimeout(150);
    }
  };
  const EDITED = "nobody else can take it during that window";
  const petal = (id) => page.locator(`[data-aperture-petal="${id}"]`).first();
  // A petal is a clipped wedge of a button that spans the whole ring; its label sits at its transform origin.
  const press = async (id) => {
    await petal(id).waitFor({ timeout: 5_000 });
    await page.waitForTimeout(500);
    const at = await petal(id).evaluate((button) => {
      const box = button.getBoundingClientRect();
      const [x, y] = getComputedStyle(button).transformOrigin.split(" ").map(Number.parseFloat);
      // The dial is scaled as one piece; a length inside it is that much shorter on the page.
      const zoom = button.currentCSSZoom ?? 1;
      return { x: box.left + x * zoom, y: box.top + y * zoom };
    });
    await page.mouse.click(at.x, at.y);
  };
  const deselect = () => page.evaluate(() => document.getSelection().removeAllRanges());
  const handle = page.locator("[data-aperture-handle]").first();
  const ringBox = page.locator("[data-aperture-ring-anchor]").first();
  /** Opens the ring from its handle, the way a person does with the default trigger. */
  const openRing = async () => {
    await handle.waitFor({ timeout: 5_000 });
    const box = await handle.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await ringBox.waitFor({ timeout: 5_000 });
    await page.waitForTimeout(500);
  };
  /**
   * The ring as painted, against the selection it stands at. The dial may take a fifth of the shorter
   * side of the reading column, or the size its labels stay readable at when that is larger, and it
   * never covers a selected line or the line above or below it.
   */
  const ringFits = async (what, { offText = false } = {}) => {
    const facts = await page.evaluate(() => {
      const root = [...document.querySelectorAll("[data-aperture-host]")].flatMap((host) => host.shadowRoot ?? []).find((shadow) => shadow.querySelector("[data-aperture-ring-anchor]"));
      const plain = (rect) => ({ left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height });
      const box = (el) => plain(el.getBoundingClientRect());
      const selection = document.getSelection();
      const range = selection.getComposedRanges
        ? selection.getComposedRanges({ shadowRoots: [...document.querySelectorAll("[data-aperture-slot]")].flatMap((slot) => slot.shadowRoot ?? []) })[0]
        : selection.getRangeAt(0);
      const live = document.createRange();
      live.setStart(range.startContainer, range.startOffset);
      live.setEnd(range.endContainer, range.endOffset);
      const from = live.commonAncestorContainer;
      const turn = (from.getRootNode() instanceof ShadowRoot ? from.getRootNode().host : from.nodeType === 1 ? from : from.parentElement).closest("[data-aperture-turn]");
      return {
        dial: box(root.querySelector("[data-aperture-skin]").parentElement),
        placed: { ...box(root.querySelector("[data-aperture-ring-anchor]")), side: root.querySelector("[data-aperture-ring-anchor]").dataset.side, column: box(root.querySelector("[data-aperture-dial]")) },
        lines: [...live.getClientRects()].filter((line) => line.width > 0).map(plain),
        column: turn.getBoundingClientRect().width,
        window: { width: window.innerWidth, height: window.innerHeight },
        replies: [...document.querySelectorAll("[data-aperture-turn]")].map(box),
      };
    });
    const { dial, lines, column, window: view } = facts;
    // The compact dial is 146px however narrow the column; a wider column gets its fifth.
    const allowed = Math.max(0.2 * Math.min(column, view.height), 146);
    if (dial.width > allowed + 1) throw new Error(`${what}: the dial is ${dial.width}px across, more than the ${allowed}px it may take in a ${column}px column`);
    if (dial.left < 0 || dial.top < 0 || dial.right > view.width || dial.bottom > view.height) throw new Error(`${what}: the dial is off the window: ${JSON.stringify({ dial, placed: facts.placed, lines })}`);
    const line = lines.at(-1).height;
    const covered = lines.find((rect) => dial.left < rect.right && rect.left < dial.right && dial.top < rect.bottom + line * 0.9 && rect.top - line * 0.9 < dial.bottom);
    if (covered) throw new Error(`${what}: the dial covers the selection or a line right beside it: ${JSON.stringify({ dial, covered })}`);
    const onText = facts.replies.find((reply) => dial.left < reply.right && reply.left < dial.right && dial.top < reply.bottom && reply.top < dial.bottom);
    if (offText && onText) throw new Error(`${what}: the dial stands on a reply though the page has empty space: ${JSON.stringify({ dial, onText })}`);
    return `${Math.round(dial.width)}px dial in a ${Math.round(column)}px column`;
  };

  const leased = "A worker leases it for thirty seconds, runs it, and acknowledges it on success, which removes it for good.";
  // A plain click, and a slip across two characters, are not passages: nothing shows.
  await page.locator("[data-aperture-original]").first().click({ position: { x: 40, y: 12 } });
  await page.waitForTimeout(500);
  if (!(await drag("Ea"))) throw new Error("the reply does not hold the two characters to slip across");
  await page.waitForTimeout(500);
  const slip = await showing();
  if (slip.handle || slip.ring) throw new Error("Aperture showed for a click or a two-character selection");
  ok("a plain click and a two-character selection show nothing");

  if (!(await drag(leased))) throw new Error("the reply does not hold the sentence to select");
  await handle.waitFor({ timeout: 5_000 });
  if ((await showing()).ring) throw new Error("the ring opened by itself with the handle trigger");
  await page.waitForTimeout(300);
  await shot("1-handle");
  ok("nothing shows during a drag; after mouse-up a small handle stands at the end of the selection");

  await openRing();
  const short = await ringFits("one sentence", { offText: true });
  await shot("1-ring");
  ok(`a click on the handle opens the ring within its size, on empty space (${short})`);

  await page.keyboard.press("Escape");
  await ringBox.waitFor({ state: "detached", timeout: 5_000 });
  if ((await showing()).handle) throw new Error("Escape left the handle behind");
  await deselect();
  if (!(await drag("Each job enters the queue", "first", "then twenty, then forty."))) throw new Error("the reply does not hold the two paragraphs to select");
  await openRing();
  const long = await ringFits("two paragraphs", { offText: true });
  await shot("1-ring-long-selection");
  await page.mouse.click(40, 400);
  await ringBox.waitFor({ state: "detached", timeout: 5_000 });
  ok(`Escape and a click away put the ring away, and it stays clear of a long selection (${long})`);

  // The agent is busy with a long, slow answer when the edit is asked for, as a real agent usually is.
  await page.locator('[contenteditable="true"]').first().click();
  await page.keyboard.type("How long do dead letters stay?");
  await page.keyboard.press("Enter");
  await page.getByText("Dead letters stay until someone looks at them").first().waitFor({ timeout: 30_000 });
  const turnsBefore = await page.locator("[data-aperture-turn]").count();
  if (!(await drag(leased))) throw new Error("the reply does not hold the sentence to select");
  await openRing();
  const placeOf = () => page.evaluate(() => document.querySelector("[data-aperture-turn]").getBoundingClientRect().top);
  const placed = await placeOf();
  const clickedAt = Date.now();
  await press("zoomIn");
  // The passage must show it is working at once, long before the agent answers.
  const workingAfter = await page.evaluate(async () => {
    const started = performance.now();
    for (let i = 0; i < 80; i++) {
      const slots = [...document.querySelectorAll("[data-aperture-slot]")].flatMap((slot) => slot.shadowRoot ?? []);
      if (slots.some((root) => root.querySelector("[data-aperture-morphing]"))) return Math.round(performance.now() - started);
      await new Promise((wait) => setTimeout(wait, 25));
    }
    return null;
  });
  if (workingAfter === null) throw new Error("the passage did not show it was working within 2 s of the click");
  ok(`the passage shows it is working ${workingAfter} ms after the click`);
  // While the reply is arriving: does it grow in place, and does anything of the request show anywhere?
  const arriving = await page.evaluate(async ([final, turns]) => {
    // The passage's own words: the shadow root's text without its stylesheet.
    const inPlace = () =>
      [...document.querySelectorAll("[data-aperture-slot]")]
        .map((slot) => [...(slot.shadowRoot?.querySelectorAll("[data-aperture-message]") ?? [])].map((el) => el.textContent ?? "").join(""))
        .join("");
    const started = performance.now();
    const lengths = new Set();
    const seen = [];
    let firstAlone = false;
    let raw = null;
    let counted = false;
    let preamble = false;
    for (let i = 0; i < 1600 && !inPlace().includes(final); i++) {
      if (!lengths.has(inPlace().length)) seen.push(`${Math.round(performance.now() - started)}ms …${inPlace().slice(-50)}`);
      firstAlone ||= inPlace().includes("during that window") && !inPlace().includes("the queue deletes it");
      lengths.add(inPlace().length);
      preamble ||= inPlace().includes("Reading the thread first.");
      counted ||= [...document.querySelectorAll("[data-aperture-host]")].some((host) => host.shadowRoot?.querySelector("[data-aperture-working-count]"));
      const text = document.body.innerText;
      raw ??= /aperture:v2|t3-citation|Assistant quote|aperture-edit/u.exec(text)?.[0] ?? (document.querySelectorAll("[data-aperture-turn]").length > turns ? "an extra reply row" : null);
      await new Promise((wait) => setTimeout(wait, 25));
    }
    return { steps: lengths.size, raw, counted, preamble, seen, firstAlone };
  }, ["the queue deletes it", turnsBefore]);
  if (arriving.raw) throw new Error(`the edit showed raw on the page while it was arriving: ${arriving.raw}`);
  if (arriving.preamble) throw new Error("what the agent said before its tool run stood in the passage for a moment; only the answer may");
  if (!arriving.counted) throw new Error("while the edit worked, nothing quiet said an edit was working");
  // Done is felt: the passage marks the instant it lands.
  await until("the passage did not mark the moment the edit landed", () =>
    page.evaluate(() => [...document.querySelectorAll("[data-aperture-slot]")].some((slot) => slot.shadowRoot?.querySelector("[data-aperture-landed]"))),
  10_000);
  await page.getByText(EDITED).first().waitFor({ timeout: 30_000 });
  const mainBusy = (await projectionOf(base, token, threadId)).runs.some((run) => run.status === "running");
  if (!mainBusy) throw new Error("the edit landed only after the agent's own turn ended; it should run beside it");
  const moved = Math.abs((await placeOf()) - placed);
  if (moved > 4) throw new Error(`the view moved ${Math.round(moved)}px while the edit ran; it must stay where the reader is`);
  await deselect();
  await shot("2-edit-in-place");
  ok("an edit asked while the agent was busy ran beside it and landed in place before the agent finished, and the view stayed put");
  if (!arriving.firstAlone) deferred.push(`the edit appeared in one piece; its first paragraph should show in place before its second arrives (seen: ${arriving.seen.join(" | ")})`);
  else ok("while it worked a quiet count said so, and the passage marked the moment it landed");
  ok(`the edit grew in place a paragraph at a time while its reply was still arriving (${arriving.steps} sizes seen)`);

  // The owner's bug: text an edit wrote stays editable forever; the ring must open on it like on any other.
  if (!(await drag(EDITED, "slot"))) throw new Error("the edited reply does not show the edit's own words");
  await openRing().catch(() => {
    throw new Error("the ring does not open on text an earlier edit wrote (an edited passage must stay editable)");
  });
  await page.keyboard.press("Escape");
  await deselect();
  ok("the ring opens on text an earlier edit wrote, so an edited passage stays editable");

  const userTurns = (await projectionOf(base, token, threadId)).messages.filter((message) => message.role === "user").length;
  if (userTurns !== 2) throw new Error(`the main chat holds ${userTurns} user messages; the edit must not add one`);
  const sides = await sideChats();
  if (sides.length !== 1) throw new Error(`expected one side chat for the edit, found ${sides.length}`);
  if (sides[0].runtimeMode !== "approval-required") throw new Error(`the edit's side chat runs in ${sides[0].runtimeMode} mode; it must ask before acting`);
  const forked = agentLog().some((entry) => entry.kind === "fork");
  // Where the time goes: ours is click to the agent holding the request; the rest is the agent's.
  const editAsk = agentLog().find((entry) => entry.kind === "prompt" && entry.prompt.includes("Zoom in:"));
  if (!editAsk) throw new Error("the agent was never asked for the zoom-in");
  note(`time: ${editAsk.at - clickedAt} ms from the click to the agent holding the request (Aperture and T3), the rest is the agent's`);
  // The edit must carry the earlier conversation, natively forked or handed over as text.
  if (!forked && !editAsk.prompt.includes("How does our job queue handle a job that keeps failing?")) throw new Error("the edit's side chat did not carry the earlier conversation");
  // T3 forks an ACP session natively only while its source is idle; beside a busy agent it hands the thread over as text.
  if (!forked) note("beside the busy agent T3 handed the side chat the thread as text, not a native fork");
  ok(`the edit ran in a side chat that asks before acting${forked ? ", forked natively from the agent's session" : ""}, and the main chat got no extra message`);

  // Two edits at once: each gets its own side chat, and both land.
  const retry = "After five failed attempts the job moves to a dead-letter queue instead.";
  if (!(await drag(retry, "slot"))) throw new Error("the edited reply does not show the passage to diagram");
  await openRing();
  await press("diagram");
  await deselect();
  const crash = "That is why every job must be safe to run twice.";
  if (!(await drag(crash, "slot"))) throw new Error("the edited reply does not hold the passage to condense");
  await openRing();
  await press("condense");
  await deselect();
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 30_000 });
  await page.getByText("five failures send the job to the dead-letter queue").first().waitFor({ timeout: 30_000 });
  const asked = agentLog().filter((entry) => entry.kind === "prompt" && /\b(Diagram|Condense):/u.test(entry.prompt));
  if (asked.length !== 2) throw new Error(`expected the agent to be asked for a diagram and a condense, it was asked ${asked.length} times`);
  if ((await sideChats()).length !== 3) throw new Error("the two edits did not each get their own side chat");
  await shot("3-diagram");
  ok("two edits ran at once, each in its own side chat, and both landed: a diagram inline and a condensed passage");

  // The floor: an edit whose agent errors part-way leaves the passage as it was and says so in one line.
  const doomed = "A retry that cannot succeed only delays the alert.";
  // The drag starts inside a word, as hands do; the quote takes the whole word.
  if (!(await drag(doomed.slice(3), "slot"))) throw new Error("the edited reply does not hold the quote to zoom into");
  await openRing();
  await press("zoomIn");
  await deselect();
  const noticeOf = () =>
    page.evaluate(() =>
      [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.querySelector("[data-aperture-notice]")?.textContent ?? "").find(Boolean) ?? null,
    );
  await until("a failed edit showed no line on its passage", async () => (await noticeOf()) !== null);
  const failedLine = await noticeOf();
  if (!/did not land/u.test(failedLine) || /aperture:|t3-citation|Error:/u.test(failedLine)) throw new Error(`the failed edit's line is not plain: ${failedLine}`);
  const slotText = await page.evaluate(() => [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.textContent ?? "").join(""));
  if (!slotText.includes(doomed)) throw new Error("the failed edit changed its passage; the original must stay");
  if (slotText.includes("Reading the thread first.")) throw new Error("the failed edit's partial reply showed in the passage");
  const doomedAsk = agentLog().findLast((entry) => entry.kind === "prompt" && entry.prompt.includes("cannot succeed only delays"))?.prompt ?? "";
  if (!doomedAsk.includes("retry that cannot") || /(^|[^r])etry that cannot/u.test(doomedAsk)) throw new Error("a drag that started mid-word sent a quote that starts mid-word");
  await shot("3-failed-edit");
  await page.locator("[data-aperture-notice] button").first().click();
  await until("the failed edit's line did not go when dismissed", async () => (await noticeOf()) === null);
  ok(`an edit whose agent errored left the passage as it was and said so in one plain line ("${failedLine}"), gone on dismiss`);

  // Research leaves the passage as it was and puts a quiet note under it.
  const lease = "A worker that crashes never acknowledges, so its lease runs out and another worker picks the job up.";
  if (!(await drag(lease, "slot"))) throw new Error("the edited reply does not hold the passage to research");
  await openRing();
  await press("research");
  await deselect();
  await page.locator('section[aria-label="Research"]').first().waitFor({ timeout: 30_000 });
  await page.getByText("the limit of five match the current release").first().waitFor({ timeout: 30_000 });
  const afterNote = await page.evaluate(() => [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.textContent ?? "").join(""));
  if (!afterNote.includes(lease)) throw new Error("Research changed the passage; it must only add a note");
  if ((await projectionOf(base, token, threadId)).messages.filter((message) => message.role === "user").length !== 2) throw new Error("Research sent a message to the main chat");
  await shot("3-research-note");
  // Dismissing the note undoes it: the main chat must never be handed it.
  const researchNote = page.locator('section[aria-label="Research"]').first();
  await researchNote.getByLabel("Dismiss note").click();
  await researchNote.waitFor({ state: "detached", timeout: 5_000 });
  ok("Research put a quiet note under the passage, left the passage as it was, and sent nothing to the main chat; dismissing it took it away");

  // Before anything is asked: a selected heading lights its whole section, most of a list item lights the item.
  const scopeShown = () => page.evaluate(() => {
    const highlight = CSS.highlights?.get("aperture-scope");
    return highlight ? [...highlight].map((range) => range.toString()).join("") : null;
  });
  if (!(await drag("What the worker checks", "slot"))) throw new Error("the edited reply does not hold the heading to select");
  const section = await until("a selected heading did not light its section", scopeShown, 5_000);
  if (!section.includes("not a bad payload") || section.includes("When a worker crashes")) throw new Error(`the heading lit the wrong part: ${section.slice(0, 200)}`);
  await deselect();
  if (!(await drag("attempt count is below the limit", "slot"))) throw new Error("the edited reply does not hold the list item to select");
  const item = await until("most of a list item did not light the whole item", scopeShown, 5_000);
  if (item.replace(/\s+/gu, " ").trim() !== "The attempt count is below the limit of five.") throw new Error(`the list item lit the wrong part: ${item}`);
  await shot("3-scope-list-item");
  await deselect();
  await until("the lit scope stayed after the selection went", async () => (await scopeShown()) === null, 5_000);
  ok("a selected heading lights its whole section and most of a list item lights the item, before anything is asked, and the light goes with the selection");

  // The edited reply must be set exactly like T3 Code's own: same type size, line height and paragraph gap.
  await page.getByText("Dead letters stay until someone looks at them").first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const type = await page.evaluate(() => {
    const measure = (root) => {
      const [first, second] = root.querySelectorAll('p:not([role="heading"])');
      const style = getComputedStyle(first);
      return { size: style.fontSize, leading: style.lineHeight, family: style.fontFamily, gap: Math.round((second.getBoundingClientRect().top - first.getBoundingClientRect().bottom) * 10) / 10 };
    };
    const own = [...document.querySelectorAll("[data-aperture-original]:not([hidden])")].find((el) => el.querySelectorAll('p:not([role="heading"])').length > 1);
    const edited = [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.querySelector("[data-aperture-markdown]")).find((el) => el && el.querySelectorAll('p:not([role="heading"])').length > 1);
    return own && edited ? { own: measure(own), edited: measure(edited) } : null;
  });
  if (!type) throw new Error("no unedited and edited reply to compare type on");
  if (JSON.stringify(type.own) !== JSON.stringify(type.edited)) throw new Error(`the edited reply is not set like T3 Code's own text: ${JSON.stringify(type)}`);
  const headings = await page.evaluate(() => {
    const own = document.querySelector("[data-aperture-original] h2");
    const edited = [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.querySelector('[role="heading"]')).find(Boolean);
    const look = (el) => el && { size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight };
    return { own: look(own), edited: look(edited) };
  });
  if (headings.own && JSON.stringify(headings.own) !== JSON.stringify(headings.edited)) throw new Error(`an edited reply's heading is not set like T3 Code's own: ${JSON.stringify(headings)}`);
  ok(`the edited reply is set like T3 Code's own text (${type.own.size} on ${type.own.leading}, ${type.own.gap}px between paragraphs)`);
  await shot("4-normal-message");

  // The main agent learns each settled edit on its next turn, one at a time (T3's merge-back).
  await waitForRuns(base, token, threadId, 2);
  const merges = async () => (await projectionOf(base, token, threadId)).contextTransfers.filter((transfer) => transfer.type === "merge_back");
  await until("the first settled edit was not merged back into the main chat", async () => (await merges()).length >= 1);
  await say("Who gets the alert?", 3);
  const toldFirst = agentLog().findLast((entry) => entry.kind === "prompt" && entry.prompt.includes("Who gets the alert?"));
  if (!/nobody else can take it|flowchart|doubling delay/u.test(toldFirst?.prompt ?? "")) throw new Error("the agent's next turn in the main chat did not carry the settled edit");
  await until("the next settled edit was not merged after the first was taken in", async () => (await merges()).length >= 2);
  await say("Can a job skip the queue?", 4);
  await until("the last settled edit was not merged", async () => (await merges()).length >= 3);
  await say("Does a retry keep its place?", 5);
  const told = agentLog().filter((entry) => entry.kind === "prompt" && /Who gets the alert|Can a job skip|keep its place/u.test(entry.prompt)).map((entry) => entry.prompt).join("\n");
  const missing = [["the rewrite", "nobody else can take it"], ["the diagram", "flowchart"], ["the condense", "doubling delay"]].filter(([, text]) => !told.includes(text));
  if (missing.length > 0) throw new Error(`the main agent never learned of ${missing.map(([what]) => what).join(" and ")}`);
  await page.waitForTimeout(2_000);
  const merged = await merges();
  if (merged.length !== 3) throw new Error(`${merged.length} edits were merged into the main chat; the undone Research note must not be`);
  ok("each settled edit merged back into the main chat one at a time, the main agent's next turns carried all three, and the undone note was never handed over");


  const later = "gets the alert, through the same channel as any other page";
  const ringShown = () => showing().then((now) => now.ring);
  const ringTop = () => ringBox.evaluate((el) => el.getBoundingClientRect().top);

  // The owner's bugs, on the newest reply: a second edit on a passage still working waits behind it with
  // its own controls, then acts on what the first one wrote; and the newest reply, once edited, still opens the ring.
  const NEWEST = "Whoever is on call that week gets the page";
  if (!(await drag(later, "last"))) throw new Error("the newest reply does not hold the passage to zoom into");
  await openRing();
  await press("zoomIn");
  await deselect();
  if (!(await drag(later, "slot"))) throw new Error("the newest reply's passage is not in place while its edit works");
  await openRing();
  await press("condense");
  await deselect();
  const heldLine = () => page.evaluate(() => [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.querySelector("[data-aperture-held]")?.textContent ?? "").find(Boolean) ?? null);
  const waiting = await until("a second edit on a passage still working did not show that it waits", heldLine, 5_000);
  if (!/Condense waits for Zoom in/u.test(waiting) || !/Send now/u.test(waiting) || !/Cancel/u.test(waiting)) throw new Error(`the waiting edit's line is not right: ${waiting}`);
  await shot("5-held-edit");
  await page.getByText(NEWEST).first().waitFor({ timeout: 30_000 });
  await until("the waiting edit never went once the passage was free", async () => (await heldLine()) === null, 15_000);
  await until("the waiting edit did not act on what the first edit wrote", () =>
    agentLog().some((entry) => entry.kind === "prompt" && /^Condense:/mu.test(entry.prompt.split("User message:\n").at(-1) ?? "") && entry.prompt.includes("Whoever is on call that week")),
  15_000);
  ok("a second edit on a passage still working waited behind it (with Send now and Cancel), then acted on what the first one wrote");
  await until("the waiting edit did not land on the newest reply", () =>
    page.evaluate(() => [...document.querySelectorAll("[data-aperture-slot]")].at(-1)?.shadowRoot?.textContent?.includes("five failures send the job")),
  30_000);
  await deselect();
  if (!(await drag("doubling delay", "last-slot"))) throw new Error("the newest reply's edited text is not there to select");
  await openRing().catch(() => {
    throw new Error("the ring does not open on the newest reply once it has been edited");
  });
  await page.keyboard.press("Escape");
  await deselect();
  ok("the ring opens on the newest reply after it has been edited twice");

  // The ring belongs to its selection: it moves with the text, and goes when the text leaves or the window loses focus.
  if (!(await drag(later, "last"))) throw new Error("an earlier reply does not hold the passage for the ring");
  await openRing();
  const before = await ringTop();
  await page.mouse.move(740, 420);
  await page.mouse.wheel(0, -120);
  await page.waitForTimeout(400);
  if (!(await ringShown())) throw new Error("a small scroll put the ring away; it should move with its text");
  const followed = (await ringTop()) - before;
  if (Math.abs(followed) < 40) throw new Error(`the ring stayed put (${Math.round(followed)}px) while its text scrolled`);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await page.waitForTimeout(300);
  if (await ringShown()) throw new Error("the ring stayed open after the window lost focus");
  await deselect();
  if (!(await drag(later, "last"))) throw new Error("an earlier reply does not hold the passage for the ring");
  await openRing();
  for (let i = 0; i < 4; i++) {
    await page.mouse.wheel(0, -2500);
    await page.waitForTimeout(200);
  }
  await page.waitForTimeout(300);
  const gone = await showing();
  if (gone.ring || gone.handle) throw new Error("the ring stayed on screen after its text scrolled away");
  await deselect();
  ok(`the ring moved with its text (${Math.round(followed)}px), and went when the window lost focus and when its text scrolled away`);

  if (!(await drag(later, "last"))) throw new Error("the newest reply does not hold the passage to open the ring on");
  await openRing();
  const latest = await ringFits("a later reply");
  await shot("5-ring-on-latest-reply");
  /** Picks a value in the ring's own controls, which is where the trigger lives beside the skins. */
  const customize = async (pick) => {
    await page.getByLabel("Customize actions").first().click({ timeout: 5_000 });
    await pick();
    await page.getByLabel("Close actions").first().click({ timeout: 5_000 });
  };
  const trigger = (mode) => customize(() => page.locator(`[data-aperture-trigger-option="${mode}"]`).first().click({ timeout: 5_000 }));
  await customize(async () => {
    await page.waitForTimeout(400);
    await shot("5-settings");
    const panel = await page.evaluate(() => {
      const root = [...document.querySelectorAll("[data-aperture-host]")].flatMap((host) => host.shadowRoot ?? []).find((shadow) => shadow.querySelector('[role="dialog"]'));
      const dialog = root.querySelector('[role="dialog"]');
      const frame = dialog.getBoundingClientRect();
      const inset = parseFloat(getComputedStyle(dialog).paddingLeft);
      const out = [...dialog.querySelectorAll('[role="radio"]')].filter((radio) => {
        const box = radio.getBoundingClientRect();
        return box.left < frame.left || box.right > frame.right || box.bottom > frame.bottom;
      }).map((radio) => radio.textContent);
      const rows = [...dialog.querySelectorAll("ol > li")].map((row) => Math.round(row.getBoundingClientRect().left - frame.left - inset));
      return { out, rows };
    });
    if (panel.out.length > 0) throw new Error(`the settings panel lets skins out of its frame: ${panel.out.join(", ")}`);
    if (panel.rows.some((offset) => Math.abs(offset) > 1)) throw new Error(`the settings panel's action rows are not flush with its content edge: ${panel.rows.join(", ")}px`);
    await page.locator("[data-aperture-host]").getByText("Lens", { exact: true }).first().click({ timeout: 5_000 });
  });
  await page.locator("[data-aperture-lens-pill]").first().waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("5-dial");
  ok(`the ring switched to the Lens dial (${latest})`);

  // The trigger is a setting with three values. Handle is the default and has run until here.
  await trigger("auto");
  await deselect();
  if (!(await drag(later, "last"))) throw new Error("the newest reply does not hold the passage for the auto trigger");
  await ringBox.waitFor({ timeout: 3_000 });
  if ((await showing()).handle) throw new Error("the auto trigger showed the handle");
  await page.waitForTimeout(400);
  await trigger("key");
  await deselect();
  if (!(await drag(later, "last"))) throw new Error("the newest reply does not hold the passage for the key trigger");
  await page.waitForTimeout(1_200);
  const quiet = await showing();
  if (quiet.handle || quiet.ring) throw new Error("the key trigger showed something before the key");
  await page.keyboard.press("Alt+a");
  await ringBox.waitFor({ timeout: 3_000 });
  await page.waitForTimeout(400);
  await deselect();
  ok("the trigger setting works in all three values: handle, auto (opens by itself after a pause), key (nothing until Alt+A)");

  // T3 Code's timeline unmounts rows that scroll far away; the edit has to come back with its row.
  for (const [index, text] of ["Who reads the dead letters?", "Is there a dashboard?", "What about cron jobs?"].entries()) {
    await say(text, 6 + index);
  }
  await scrollToTop();
  await page.getByText(EDITED).first().waitFor({ timeout: 10_000 });
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 10_000 });
  await shot("6-scrolled-back");
  ok("after a longer thread, scrolling back shows the edit and the diagram still in place");

  const url = page.url();
  await page.reload();
  await page.locator("[data-aperture-turn]").first().waitFor({ timeout: 30_000 });
  if (page.url() !== url) throw new Error(`reload moved from ${url} to ${page.url()}`);
  if (!(await drag(later, "last"))) throw new Error("the newest reply does not hold the passage after reload");
  // The trigger was left on key: it has to come back from storage, so nothing shows until the key.
  await page.waitForTimeout(1_200);
  const kept = await showing();
  if (kept.handle || kept.ring) throw new Error("the key trigger did not survive the reload");
  await page.keyboard.press("Alt+a");
  await ringBox.waitFor({ timeout: 3_000 });
  await page.locator("[data-aperture-lens-pill]").first().waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("7-reload");
  await deselect();
  await scrollToTop();
  await page.getByText(EDITED).first().waitFor({ timeout: 10_000 });
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 30_000 });
  ok("reload returns to the thread with the saved key trigger, the dial, the edit and the diagram still there");

  if (failures.length > 0) throw new Error(`the page threw: ${failures.join("; ").slice(0, 600)}`);
  if (deferred.length > 0) throw new Error(deferred.join("\n"));
  console.log(`\nAperture works inside T3 Code. Screenshots: ${shots}`);
} catch (error) {
  await page?.screenshot({ path: join(shots, "failed.png") }).catch(() => {});
  console.error(`\nFAILED: ${error.message}\n(the page as it stood: ${join(shots, "failed.png")})`);
  if (failures.length > 0) console.error(`the page threw: ${failures.join("; ").slice(0, 600)}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
  rmSync(home, { recursive: true, force: true });
}
