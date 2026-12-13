#!/usr/bin/env node
// The owner's shape, on the exact build he gets: serves a built try folder (--web) from the real T3 Code
// server, replays a real thread's shape (fixtures/real-thread-shape.json: his roles, Markdown, old edit
// markers, diagrams; filler words) through the scripted agent, seeds the ring settings an earlier build
// saved, then selects text the way a reader does in every reply and checks the ring opens.
// usage: node adapters/t3-custom-frontend/check/accept.mjs --t3 <built T3 Code checkout> --web <try folder>
import { execFile, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { chromium } from "playwright-core";

import { findChrome } from "../../../scripts/replayBrowser.mjs";
import { connect, getJson, seedThread, waitForRuns } from "./t3.mjs";

const args = process.argv.slice(2);
const flag = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const t3 = flag("--t3");
const web = flag("--web");
if (!t3 || !web) {
  console.error("usage: accept.mjs --t3 <built T3 Code checkout> --web <built try folder>");
  process.exit(2);
}
const FIXTURE = fileURLToPath(new URL("../../../fixtures/real-thread-shape.json", import.meta.url));
// What the owner's build saved: the auto trigger, the halo skin, the six built-in petals.
const SAVED = {
  key: "aperture-t3:aperture:ring-config:v2",
  value: JSON.stringify({
    version: 2,
    actions: ["zoomIn", "condense", "redirect", "research", "diagram", "prove"].map((id) => ({ kind: "builtIn", id })),
    shortcuts: { trigger: "auto", openRing: "Alt+a", editActivePetal: "f", toggleDiff: "Shift+d", undoEdit: "Alt+Shift+z" },
    skin: "halo",
  }),
};

const run = promisify(execFile);
const bin = join(resolve(t3), "apps/server/src/bin.ts");
// The server serves a bundled client from here before its own web build; the try folder goes in for this run.
const client = join(resolve(t3), "apps/server/src/client");
if (existsSync(client)) rmSync(client, { recursive: true, force: true });
symlinkSync(resolve(web), client);
const home = mkdtempSync(join(tmpdir(), "aperture-accept-"));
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
const errors = [];
try {
  const token = await cli("auth", "session", "issue", "--token-only");
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  server = spawn(process.execPath, [bin, "serve", "--port", String(port), "--host", "127.0.0.1", "--base-dir", home, workspace], {
    stdio: "ignore",
    env: { ...process.env, T3CODE_NO_BROWSER: "1", APERTURE_AGENT_REPLAY: FIXTURE },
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
  const users = JSON.parse(readFileSync(FIXTURE, "utf8")).messages.filter((message) => message.role === "user");
  const { threadId } = await seedThread(base, token, {
    agentPath: fileURLToPath(new URL("./agent.mjs", import.meta.url)),
    workspaceRoot: workspace,
    question: users[0].text,
  });
  await waitForRuns(base, token, threadId, 1);
  const rpc = await connect(base, token);
  for (const [index, user] of users.slice(1).entries()) {
    await rpc.call("orchestration.dispatchCommand", { type: "message.dispatch", commandId: randomUUID(), threadId, messageId: randomUUID(), text: user.text, attachments: [] });
    await waitForRuns(base, token, threadId, index + 2);
  }
  rpc.close();
  ok(`the owner's thread shape replayed: ${users.length} messages of his, with old edit markers and a diagram`);

  const pairing = JSON.parse(await cli("auth", "pairing", "create", "--json"));
  browser = await chromium.launch({ executablePath: findChrome(), headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  page.on("pageerror", (error) => errors.push(`${error.message} @ ${(error.stack ?? "").split("\n")[1]?.trim() ?? ""}`));
  page.on("console", (message) => message.type() === "error" && errors.push(`console: ${message.text().slice(0, 300)}`));
  await page.addInitScript(({ key, value }) => localStorage.getItem(key) ?? localStorage.setItem(key, value), SAVED);
  await page.goto(`${base}/pair#token=${pairing.credential}`);
  await page.getByText("Aperture check").first().click({ timeout: 30_000 });
  await page.locator("[data-aperture-turn]").first().waitFor({ timeout: 30_000 });
  await page.waitForTimeout(1500);
  const plain = await page.evaluate(() => [...document.querySelectorAll("[data-aperture-host]")].map((host) => host.shadowRoot?.querySelector("[data-aperture-error]")?.textContent).find(Boolean) ?? null);
  if (plain) throw new Error(`Aperture said it stopped: ${plain}`);

  // Every reply on the page: a reader's drag across the middle of a sentence, starting and ending mid-word.
  const replies = await page.locator("[data-aperture-turn]").count();
  const results = [];
  for (let index = 0; index < replies; index++) {
    const ends = await page.evaluate(async (at) => {
      const turn = document.querySelectorAll("[data-aperture-turn]")[at];
      const roots = [turn.querySelector("[data-aperture-original]:not([hidden])"), ...[...turn.querySelectorAll("[data-aperture-slot]")].map((slot) => slot.shadowRoot)].filter(Boolean);
      for (const root of roots) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const text = node.textContent ?? "";
          if (text.length < 40 || node.parentElement?.closest("pre, code, svg, style, button")) continue;
          node.parentElement.scrollIntoView({ block: "center" });
          await new Promise((settled) => setTimeout(settled, 300));
          const range = document.createRange();
          range.setStart(node, 3);
          range.setEnd(node, Math.min(text.length - 2, 38));
          const rects = [...range.getClientRects()];
          if (rects.length === 0) continue;
          const first = rects[0];
          const last = rects.at(-1);
          return { from: { x: first.left + 1, y: first.top + first.height / 2 }, to: { x: last.right - 1, y: last.top + last.height / 2 }, slot: root instanceof ShadowRoot };
        }
      }
      return null;
    }, index);
    if (!ends) continue;
    await page.mouse.move(ends.from.x, ends.from.y);
    await page.mouse.down();
    await page.mouse.move(ends.to.x, ends.to.y, { steps: 10 });
    await page.mouse.up();
    const opened = await page
      .waitForFunction(() => [...document.querySelectorAll("[data-aperture-host]")].some((host) => host.shadowRoot?.querySelector("[data-aperture-ring-anchor]")), null, { timeout: 2500 })
      .then(() => true, () => false);
    results.push({ index, opened, edited: ends.slot });
    await page.keyboard.press("Escape");
    await page.mouse.click(20, 450);
    await page.waitForTimeout(200);
  }
  await page.screenshot({ path: resolve("build/t3-check/accept.png") }).catch(() => {});
  const shut = results.filter((result) => !result.opened);
  console.log(`note replies tried: ${results.length}; ring opened on ${results.length - shut.length}`);
  if (errors.length > 0) console.log(`note page errors:\n  ${[...new Set(errors)].slice(0, 8).join("\n  ")}`);
  if (results.length === 0) throw new Error("no reply on the page held text to select");
  if (shut.length > 0) throw new Error(`the ring did not open on ${shut.length} of ${results.length} replies (${shut.map((result) => `#${result.index}${result.edited ? " edited" : ""}`).join(", ")})`);
  ok("with settings an earlier build saved, the ring opens on every reply of the owner's thread shape, edited ones too");
  console.log("\nAccepted on the owner's shape.");
} catch (error) {
  console.error(`FAILED: ${error.message}`);
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.kill();
  rmSync(client, { force: true });
  rmSync(home, { recursive: true, force: true });
}
