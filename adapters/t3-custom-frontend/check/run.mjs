#!/usr/bin/env node
// Proves Aperture inside T3 Code itself: starts the real T3 Code server from a built checkout on a
// throwaway data folder, answers through a scripted agent (./agent.mjs), opens T3's own web app in
// headless Chromium and drives the loop a person would: select, ring, edit in place, diagram, dial, a normal
// message, reload.
import { execFile, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { chromium } from "playwright-core";

import { findChrome } from "../../../scripts/replayBrowser.mjs";
import { getJson, seedThread, waitForReplies } from "./t3.mjs";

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

const ok = (step) => console.log(`ok   ${step}`);
const note = (fact) => console.log(`note ${fact}`);
let server;
let browser;
let page;
try {
  const token = await cli("auth", "session", "issue", "--token-only");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [bin, "serve", "--port", String(port), "--host", "127.0.0.1", "--base-dir", home, workspace], {
    stdio: "ignore",
    env: { ...process.env, T3CODE_NO_BROWSER: "1" },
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
  await waitForReplies(base, token, threadId, 1);
  ok("a thread started over the real RPC and the scripted agent replied");

  const pairing = JSON.parse(await cli("auth", "pairing", "create", "--json"));
  browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  const failures = [];
  page.on("pageerror", (error) => failures.push(String(error)));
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
  const drag = async (quote, where = "first") => {
    const ends = await page.evaluate(
      async ([text, pick]) => {
        const locate = () => {
          const roots =
            pick === "slot"
              ? [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot).filter(Boolean)
              : [...document.querySelectorAll("[data-aperture-turn] [data-aperture-original]:not([hidden])")];
          for (const root of pick === "last" ? roots.reverse() : roots) {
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
        locate()?.startContainer.parentElement.scrollIntoView({ block: "center" });
        await new Promise((settled) => setTimeout(settled, 400));
        const rects = [...(locate()?.getClientRects() ?? [])];
        const first = rects[0];
        const last = rects.at(-1);
        return first ? { from: { x: first.left + 1, y: first.top + first.height / 2 }, to: { x: last.right - 1, y: last.top + last.height / 2 } } : null;
      },
      [quote, where],
    );
    if (!ends) return false;
    await page.mouse.move(ends.from.x, ends.from.y);
    await page.mouse.down();
    await page.mouse.move(ends.to.x, ends.to.y, { steps: 12 });
    await page.mouse.up();
    return true;
  };
  /** Types a normal message into T3 Code's own composer and waits for its reply to finish. */
  const say = async (text, replies) => {
    await page.locator('[contenteditable="true"]').first().click();
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
    await waitForReplies(base, token, threadId, replies);
  };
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
      return { x: box.left + x, y: box.top + y };
    });
    await page.mouse.click(at.x, at.y);
  };
  const deselect = () => page.evaluate(() => document.getSelection().removeAllRanges());

  const leased = "A worker leases it for thirty seconds, runs it, and acknowledges it on success, which removes it for good.";
  if (!(await drag(leased))) throw new Error("the reply does not hold the sentence to select");
  await petal("zoomIn").waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("1-ring");
  ok("dragging the mouse across a passage opens the ring");

  await press("zoomIn");
  // While the reply is arriving: does it grow in place, and does anything of the request show as a row?
  const arriving = await page.evaluate(async (final) => {
    const inPlace = () => [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.textContent ?? "").join("");
    const lengths = new Set();
    let rawRow = false;
    for (let i = 0; i < 1200 && !inPlace().includes(final); i++) {
      lengths.add(inPlace().length);
      rawRow ||= document.body.innerText.includes("aperture:v2") || document.querySelectorAll("[data-aperture-turn]").length > 1;
      await new Promise((wait) => setTimeout(wait, 25));
    }
    return { steps: lengths.size, rawRow };
  }, "the queue deletes it");
  if (arriving.rawRow) throw new Error("the edit request or its reply showed as its own row while it was arriving");
  await page.getByText(EDITED).first().waitFor({ timeout: 30_000 });
  await waitForReplies(base, token, threadId, 2);
  if ((await page.getByText("aperture:v2").count()) > 0) throw new Error("the edit request shows as its own message");
  if ((await page.locator("[data-aperture-turn]").count()) !== 1) throw new Error("the edit reply shows as its own message");
  await deselect();
  await shot("2-edit-in-place");
  ok("the edit went out through T3 Code's send path and landed in place, with no extra rows at any moment");
  if (arriving.steps < 3) throw new Error("the edit appeared in one piece; its first paragraph should show in place before its second arrives");
  ok(`the edit grew in place while its reply was still arriving (${arriving.steps} sizes seen)`);

  // The reply now shows in Aperture's overlay. A person must still be able to select the rest of it.
  const retry = "After five failed attempts the job moves to a dead-letter queue instead.";
  if (!(await drag(retry, "slot"))) throw new Error("the edited reply does not show the passage to diagram");
  await press("diagram");
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 30_000 });
  await deselect();
  await shot("3-diagram");
  ok("dragging across another passage of the edited reply opens the ring, and its diagram rendered inline");

  await page.locator('[contenteditable="true"]').first().click();
  await page.keyboard.type("And what happens to a job nobody ever fixes?");
  await page.keyboard.press("Enter");
  // T3 Code hands over a reply a paragraph at a time: its first paragraph must show before its last exists.
  const partial = await page.evaluate(async () => {
    const count = (text) => document.body.innerText.split(text).length - 1;
    const before = { first: count("Each job enters the queue"), last: count("safe to run twice") };
    for (let i = 0; i < 600; i++) {
      if (count("Each job enters the queue") > before.first) return count("safe to run twice") === before.last;
      await new Promise((wait) => setTimeout(wait, 25));
    }
    return false;
  });
  await shot("4a-mid-reply");
  if (!partial) throw new Error("a normal reply did not show its first paragraph while the rest was still arriving");
  if ((await page.locator("[data-aperture-host]").count()) === 0) throw new Error("Aperture is gone while a reply streams");
  ok("a normal reply shows paragraph by paragraph while it arrives, with Aperture mounted");
  await waitForReplies(base, token, threadId, 4);
  await page.locator("[data-aperture-turn]").nth(1).waitFor({ timeout: 30_000 });
  // The edited reply must be set exactly like T3 Code's own: same type size, line height and paragraph gap.
  const type = await page.evaluate(() => {
    const measure = (root) => {
      const [first, second] = root.querySelectorAll("p");
      const style = getComputedStyle(first);
      return { size: style.fontSize, leading: style.lineHeight, family: style.fontFamily, gap: Math.round((second.getBoundingClientRect().top - first.getBoundingClientRect().bottom) * 10) / 10 };
    };
    const own = [...document.querySelectorAll("[data-aperture-original]:not([hidden])")].find((el) => el.querySelectorAll("p").length > 1);
    const edited = [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.querySelector("[data-aperture-markdown]")).find((el) => el && el.querySelectorAll("p").length > 1);
    return own && edited ? { own: measure(own), edited: measure(edited) } : null;
  });
  if (!type) throw new Error("no unedited and edited reply to compare type on");
  if (JSON.stringify(type.own) !== JSON.stringify(type.edited)) throw new Error(`the edited reply is not set like T3 Code's own text: ${JSON.stringify(type)}`);
  ok(`the edited reply is set like T3 Code's own text (${type.own.size} on ${type.own.leading}, ${type.own.gap}px between paragraphs)`);
  await shot("4-normal-message");
  ok("a normal message typed in T3 Code's composer got its own reply");

  const crash = "That is why every job must be safe to run twice.";
  if (!(await drag(crash, "last"))) throw new Error("the new reply does not hold the passage to open the ring on");
  await page.waitForTimeout(600);
  await shot("5-ring-on-latest-reply");
  await page.getByLabel("Customize actions").first().click({ timeout: 5_000 });
  await page.locator("[data-aperture-host]").getByText("Lens", { exact: true }).first().click({ timeout: 5_000 });
  await page.getByLabel("Close actions").first().click({ timeout: 5_000 });
  await page.locator("[data-aperture-lens-pill]").first().waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("5-dial");
  await deselect();
  ok("the ring switched to the Lens dial");

  // T3 Code's timeline unmounts rows that scroll far away; the edit has to come back with its row.
  for (const [index, text] of ["Who gets the alert?", "How long do dead letters stay?", "Can a job skip the queue?"].entries()) {
    await say(text, 5 + index);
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
  if (!(await drag(crash, "last"))) throw new Error("the last reply does not hold the passage after reload");
  await page.locator("[data-aperture-lens-pill]").first().waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("7-reload");
  await deselect();
  await scrollToTop();
  await page.getByText(EDITED).first().waitFor({ timeout: 10_000 });
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 30_000 });
  ok("reload returns to the thread with the dial, the edit and the diagram still there");

  if (failures.length > 0) throw new Error(`the page threw: ${failures.join("; ").slice(0, 600)}`);
  console.log(`\nAperture works inside T3 Code. Screenshots: ${shots}`);
} catch (error) {
  await page?.screenshot({ path: join(shots, "failed.png") }).catch(() => {});
  console.error(`\nFAILED: ${error.message}\n(the page as it stood: ${join(shots, "failed.png")})`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
  rmSync(home, { recursive: true, force: true });
}
