// Opens the built replay page (adapters/replay/dist) in headless Chromium on a controlled clock.
// Shared by the replay smoke test and screen capture. Build first: `npm run build:replay`.
import { accessSync, constants, existsSync } from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const LOCAL_SCHEMES = new Set(["data:", "blob:", "about:"]);

const executable = (path) => {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
};

/** The Chromium to drive: `$CHROMIUM_BIN`, else `$CHROME`, else the first of chromium, chromium-browser, google-chrome on PATH. */
export function findChrome() {
  if (process.env.CHROMIUM_BIN) return process.env.CHROMIUM_BIN;
  if (process.env.CHROME) return process.env.CHROME;
  const dirs = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  for (const name of ["chromium", "chromium-browser", "google-chrome"]) {
    for (const dir of dirs) {
      const path = join(dir, name);
      if (executable(path)) return path;
    }
  }
  throw new Error("No Chromium found: set CHROMIUM_BIN=/path/to/chromium (or CHROME=/path/to/chromium), or put chromium, chromium-browser or google-chrome on PATH.");
}

/**
 * Serves the built replay page on loopback and opens it with Playwright's clock installed, so
 * nothing on the page moves until the caller advances time. Any request off loopback is blocked
 * and, with every page error and console error, recorded in `failures`. `colorScheme` ("light" or
 * "dark") is the OS scheme the page sees; `deviceScaleFactor` is how many device pixels a CSS pixel takes.
 */
export async function launchReplay({ trace, skin, play = "scripted", viewport = { width: 1280, height: 800 }, colorScheme = "light", deviceScaleFactor = 1 }) {
  if (!existsSync(join(root, "adapters/replay/dist/index.html"))) {
    throw new Error("adapters/replay/dist is missing: run `npm run build:replay` first.");
  }
  const server = await preview({
    configFile: join(root, "adapters/replay/vite.config.ts"),
    logLevel: "silent",
    preview: { host: "127.0.0.1", port: 0, strictPort: true, open: false },
  });
  const { port } = server.httpServer.address();
  let browser;
  try {
    browser = await chromium.launch({ executablePath: findChrome(), headless: true });
    const context = await browser.newContext({ viewport, colorScheme, deviceScaleFactor, reducedMotion: "no-preference" });
    const page = await context.newPage();
    const failures = [];
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (LOCAL_SCHEMES.has(url.protocol) || LOOPBACK.has(url.hostname)) return route.continue();
      failures.push(`network: ${url.href}`);
      return route.abort("blockedbyclient");
    });
    page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
    page.on("console", (message) => {
      if (message.type() === "error") failures.push(`console: ${message.text()}`);
    });
    // Installed and paused before the page loads: time moves only when the caller runs it.
    await page.clock.install({ time: new Date("2026-01-01T09:00:00Z") });
    await page.clock.pauseAt(new Date("2026-01-01T09:00:01Z"));
    const query = new URLSearchParams({ trace, play, ...(skin ? { skin } : {}) });
    const url = `http://127.0.0.1:${port}/?${query}`;
    await page.goto(url, { waitUntil: "load" });
    const close = async () => {
      await browser.close();
      await server.close();
    };
    return { page, url, failures, close };
  } catch (error) {
    await browser?.close();
    await server.close();
    throw error;
  }
}

const replayDuration = async (page) => {
  await page.waitForFunction(() => document.documentElement.dataset.replayDurationMs !== undefined);
  return Number(await page.evaluate(() => document.documentElement.dataset.replayDurationMs));
};
const replayState = (page) => page.evaluate(() => document.documentElement.dataset.replay);

/**
 * Plays the page's script to its end in `stepMs` slices of clock time, from wherever an earlier
 * `playUntil` left it, then `holdMs` more. Each slice returns control to the page, so selection
 * events, renders and lazy chunks settle between steps. Stops early if the script fails.
 */
export async function playToEnd(page, { stepMs = 50, holdMs = 0 } = {}) {
  const duration = await replayDuration(page);
  for (let elapsed = 0; elapsed < duration && (await replayState(page)) === "playing"; elapsed += stepMs) {
    await page.clock.runFor(stepMs);
  }
  for (let held = 0; held < holdMs; held += stepMs) await page.clock.runFor(stepMs);
  return duration;
}

/**
 * Plays the script in `stepMs` slices until `predicate(arg)`, run in the page, is true, and leaves
 * the clock there. Throws if the script ends or fails first.
 */
export async function playUntil(page, predicate, { stepMs = 50, arg } = {}) {
  const duration = await replayDuration(page);
  for (let elapsed = 0; elapsed <= duration; elapsed += stepMs) {
    if (await page.evaluate(predicate, arg)) return;
    const state = await replayState(page);
    if (state !== "playing") throw new Error(`playUntil: the replay reached "${state}" before the condition held`);
    await page.clock.runFor(stepMs);
  }
  throw new Error(`playUntil: the condition never held within the script's ${duration} ms`);
}
