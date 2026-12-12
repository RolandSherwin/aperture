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

const ok = (step) => console.log(`ok   ${step}`);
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
  const shot = (name) => page.screenshot({ path: join(shots, `${name}.png`) });
  await page.goto(`${base}/pair#token=${pairing.credential}`);
  await page.getByText("Aperture check").first().click({ timeout: 30_000 });
  const turn = page.locator("[data-aperture-turn]").first();
  await turn.waitFor({ timeout: 30_000 });
  await page.locator("[data-aperture-host]").waitFor({ state: "attached" });
  ok("T3 Code's own layout shows the thread, and Aperture is mounted on the assistant reply");

  /** Selects `quote` in the first (or last) assistant reply's own text, the way the replay's scripted play does. */
  const select = (quote, which = "first") =>
    page.evaluate(
      ([text, pick]) => {
        const originals = [...document.querySelectorAll("[data-aperture-turn] [data-aperture-original]")];
        const original = pick === "last" ? originals.at(-1) : originals[0];
        if (!original) return false;
        const walker = document.createTreeWalker(original, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const at = node.textContent.indexOf(text);
          if (at < 0) continue;
          const range = document.createRange();
          range.setStart(node, at);
          range.setEnd(node, at + text.length);
          const selection = document.getSelection();
          selection.removeAllRanges();
          selection.addRange(range);
          return true;
        }
        return false;
      },
      [quote, which],
    );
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
  if (!(await select(leased))) throw new Error("the reply does not hold the sentence to select");
  await petal("zoomIn").waitFor({ timeout: 5_000 });
  await page.waitForTimeout(600);
  await shot("1-ring");
  ok("selecting a passage opens the ring");

  await press("zoomIn");
  // The reply streams into the passage; count how many distinct lengths it passes through.
  const steps = await page.evaluate(async (final) => {
    const seen = new Set();
    const text = () => [...document.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot?.textContent ?? slot.textContent ?? "").join("");
    for (let i = 0; i < 600 && !text().includes(final); i++) {
      seen.add(text().length);
      await new Promise((wait) => setTimeout(wait, 25));
    }
    return seen.size;
  }, EDITED);
  await page.getByText(EDITED).first().waitFor({ timeout: 30_000 });
  await waitForReplies(base, token, threadId, 2);
  if ((await page.getByText("aperture:v2").count()) > 0) throw new Error("the edit request shows as its own message");
  if ((await page.locator("[data-aperture-turn]").count()) !== 1) throw new Error("the edit reply shows as its own message");
  await deselect();
  await shot("2-edit-in-place");
  ok(`the edit went out through T3 Code's send path and landed in place, with no extra rows (${steps > 2 ? `streamed in ${steps} steps` : "arrived in one piece"})`);

  const retry = "After five failed attempts the job moves to a dead-letter queue instead.";
  if (!(await select(retry))) throw new Error("the reply does not hold the passage to diagram");
  await press("diagram");
  await page.locator("[data-aperture-mermaid] svg").first().waitFor({ timeout: 30_000 });
  await deselect();
  await shot("3-diagram");
  ok("a diagram rendered inline");

  await say("And what happens to a job nobody ever fixes?", 4);
  await page.locator("[data-aperture-turn]").nth(1).waitFor({ timeout: 30_000 });
  await shot("4-normal-message");
  ok("a normal message typed in T3 Code's composer got its own reply");

  const crash = "That is why every job must be safe to run twice.";
  if (!(await select(crash, "last"))) throw new Error("the new reply does not hold the passage to open the ring on");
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
  if (!(await select(crash, "last"))) throw new Error("the last reply does not hold the passage after reload");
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
