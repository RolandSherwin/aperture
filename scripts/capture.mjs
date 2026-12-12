#!/usr/bin/env node
// Films one replay trace in scripted play, frame by frame, to an h264 mp4 (1920x1080, 60 fps, no
// audio). Frame n is a pure function of n: the page clock and every Web Animation (shadow trees
// included) are paused and moved only by the frame step. --hook films it through the hook stage
// (scripts/hookStage.mjs). Build first: `npm run build:replay`.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { beatAt, readBeatSheet } from "./beatSheet.mjs";
import { writeBeatContactSheet, writeContactSheet } from "./contactSheet.mjs";
import { DEVICE_SCALE, VIEW_HEIGHT, VIEW_WIDTH } from "./hookCamera.mjs";
import { createHookStage } from "./hookStage.mjs";
import { launchReplay } from "./replayBrowser.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const FPS = 60;
const FRAME_MS = 1000 / FPS;
const SCHEMES = ["light", "dark"];
const USAGE = "usage: node scripts/capture.mjs <trace> [--hook] [--skin <id>] [--scheme light|dark] [--out <path>]\n" +
  "  Films adapters/replay/traces/<trace>.json in scripted play to build/<trace>.mp4 (1920x1080, 60 fps, h264),\n" +
  "  with the page seeing the OS colour scheme --scheme (default light), and writes a contact sheet\n" +
  "  (8 evenly spaced frames, 4x2) beside it as <name>.png.\n" +
  "  --hook  film it as a hook to build/<trace>-hook.mp4: the camera frames each beat of the trace's beat\n" +
  "          sheet (adapters/replay/traces/<trace>.beats.json), a drawn pointer selects and clicks, and the\n" +
  "          clip ends once the change has landed and the picture has held still for one second. Its contact\n" +
  "          sheet shows each beat's last frame with the beat's line under it.";

function usage(message) {
  console.error(`capture: ${message}\n${USAGE}`);
  process.exit(2);
}

function parseArgs(argv) {
  const options = { trace: undefined, skin: undefined, scheme: "light", out: undefined, hook: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      console.log(USAGE);
      process.exit(0);
    }
    if (arg === "--hook") {
      options.hook = true;
    } else if (arg === "--skin" || arg === "--scheme" || arg === "--out") {
      const value = argv[++i];
      const example = { "--skin": "halo", "--scheme": "dark", "--out": "build/clip.mp4" }[arg];
      if (!value || value.startsWith("--")) usage(`${arg} needs a value, e.g. ${arg} ${example}`);
      if (arg === "--scheme" && !SCHEMES.includes(value)) usage(`--scheme is light or dark, not "${value}"`);
      options[arg.slice(2)] = value;
    } else if (arg.startsWith("-")) {
      usage(`unknown option ${arg}; the options are --hook, --skin, --scheme and --out`);
    } else if (options.trace) {
      usage(`one trace only (got "${options.trace}" and "${arg}")`);
    } else {
      options.trace = arg;
    }
  }
  if (!options.trace) usage("name a trace, e.g. `node scripts/capture.mjs rewrite`");
  if (!existsSync(join(root, "adapters/replay/traces", `${options.trace}.json`))) {
    usage(`no trace "${options.trace}" in adapters/replay/traces; pick one of its file names without .json`);
  }
  return options;
}

/**
 * Pauses every Web Animation in the document and its open shadow trees and moves each one by
 * `stepMs`; one seen for the first time starts at 0. `document.getAnimations()` leaves out shadow
 * trees, so each shadow root is asked on its own. An animation that reaches its end is finished,
 * so `finished`, `animationend` and `transitionend` still fire.
 */
function stepAnimations(stepMs) {
  const clocks = (window.__captureClocks ??= new WeakMap());
  const roots = [document];
  for (let i = 0; i < roots.length; i++) {
    for (const element of roots[i].querySelectorAll("*")) if (element.shadowRoot) roots.push(element.shadowRoot);
  }
  for (const scope of roots) {
    for (const animation of scope.getAnimations()) {
      const known = clocks.get(animation);
      if (known?.done) continue;
      const time = known ? known.time + stepMs : 0;
      const end = animation.effect?.getComputedTiming().endTime ?? Infinity;
      if (Number.isFinite(end) && time >= end) {
        animation.finish();
        clocks.set(animation, { time, done: true });
      } else {
        animation.pause();
        animation.currentTime = time;
        clocks.set(animation, { time, done: false });
      }
    }
  }
}

/**
 * Some of the page's work runs on real time, not the page clock: `selectionchange` events,
 * IntersectionObserver callbacks and React's scheduler tasks. Lets real rendering updates pass
 * until one pair of them leaves the document and every shadow tree unmutated, so a frame never
 * shows such work half done. Returns how many pairs it took.
 */
async function quiesce(maxRounds) {
  // Rendering updates are counted with an IntersectionObserver: its first callback follows the
  // next one. requestAnimationFrame would not do, since the page clock owns it.
  const renderingUpdate = () =>
    new Promise((done) => {
      const observer = new IntersectionObserver(() => {
        observer.disconnect();
        done();
      });
      observer.observe(document.documentElement);
    });
  for (let round = 1; round <= maxRounds; round++) {
    const roots = [document];
    for (let i = 0; i < roots.length; i++) {
      for (const element of roots[i].querySelectorAll("*")) if (element.shadowRoot) roots.push(element.shadowRoot);
    }
    let mutated = false;
    const watcher = new MutationObserver(() => (mutated = true));
    for (const scope of roots) watcher.observe(scope, { subtree: true, childList: true, attributes: true, characterData: true });
    await renderingUpdate();
    await renderingUpdate();
    if (watcher.takeRecords().length > 0) mutated = true;
    watcher.disconnect();
    if (!mutated) return round;
  }
  throw new Error(`the page kept mutating through ${maxRounds} rendering-update pairs`);
}

/**
 * Network loads (Mermaid's lazy chunks) run on real time, not the page clock. `settle` holds the
 * frame until every request made since the last frame has landed and the page has had real time
 * to evaluate it and start any request it leads to, then until the page stops mutating.
 */
function trackRequests(page) {
  let started = 0;
  let inFlight = 0;
  const waiters = [];
  const landed = () => {
    if (--inFlight === 0) for (const wake of waiters.splice(0)) wake();
  };
  page.on("request", () => {
    started++;
    inFlight++;
  });
  page.on("requestfinished", landed);
  page.on("requestfailed", landed);
  let settled = 0;
  return async function settle() {
    do {
      while (started !== settled || inFlight > 0) {
        settled = started;
        if (inFlight > 0) await new Promise((wake) => waiters.push(wake));
        await page.waitForTimeout(100);
      }
      await page.evaluate(quiesce, 50);
    } while (started !== settled || inFlight > 0);
  };
}

function encoder(path) {
  const ffmpeg = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "image2pipe", "-framerate", String(FPS), "-i", "-",
    "-an", "-vf", "scale=1920:1080:flags=lanczos", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "18",
    "-movflags", "+faststart", "-f", "mp4", path,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const exited = new Promise((ok, fail) => {
    ffmpeg.on("error", fail);
    ffmpeg.on("close", (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited with code ${code}`))));
  });
  const write = (png) => new Promise((ok, fail) => ffmpeg.stdin.write(png, (error) => (error ? fail(error) : ok())));
  const end = () => {
    ffmpeg.stdin.end();
    return exited;
  };
  return { write, end, kill: () => ffmpeg.kill("SIGKILL"), exited };
}

async function capture({ trace, skin, scheme, out, hook }) {
  const target = resolve(out ?? join(root, "build", `${trace}${hook ? "-hook" : ""}.mp4`));
  mkdirSync(dirname(target), { recursive: true });
  const temp = `${target}.partial-${process.pid}.mp4`;
  const sheetBeats = hook ? readBeatSheet(root, trace).beats : null;
  const replay = await launchReplay({
    trace,
    skin,
    play: "scripted",
    viewport: hook ? { width: VIEW_WIDTH, height: VIEW_HEIGHT } : { width: 1920, height: 1080 },
    colorScheme: scheme,
    deviceScaleFactor: hook ? DEVICE_SCALE : 1,
  });
  const settle = trackRequests(replay.page);
  const video = encoder(temp);
  video.exited.catch(() => {});
  try {
    const { page } = replay;
    await page.waitForFunction(() => document.documentElement.dataset.replayDurationMs !== undefined);
    const duration = Number(await page.evaluate(() => document.documentElement.dataset.replayDurationMs));
    const cap = Math.round((duration * FPS) / 1000);
    if (!(cap > 0)) throw new Error(`trace "${trace}" reports a replay duration of ${duration} ms`);
    // The stage times its pointer and beats by the trace the built page plays, never the source
    // file, which may have changed since `npm run build:replay`.
    const played = hook ? await page.evaluate(() => window.__apertureReplay?.trace) : null;
    if (hook && !played) throw new Error("the replay page published no trace on __apertureReplay; rebuild it with `npm run build:replay`");
    const stage = hook ? createHookStage(page, played, sheetBeats, settle) : null;
    const beats = stage?.beats ?? null; // the sheet's beats with their anchors resolved to ms
    const lastOfBeat = []; // per beat, its last frame so far: { png, t }
    let frames = 0;
    // Frame i shows t = i/60 s; the page clock only keeps whole milliseconds, so it runs to the nearest one.
    for (let i = 0; i < cap; i++) {
      const t = Math.round(i * FRAME_MS);
      await settle();
      await page.evaluate(stepAnimations, i === 0 ? 0 : FRAME_MS);
      const png = stage ? await stage.frame(t) : await page.screenshot({ type: "png" });
      await video.write(png);
      if (beats) lastOfBeat[beatAt(beats, t)] = { png, t };
      frames = i + 1;
      if (stage?.landed(png, t)) break;
      await page.clock.runFor(Math.round((i + 1) * FRAME_MS) - t);
    }
    await settle();
    const state = await page.evaluate(() => document.documentElement.dataset.replay);
    if (stage && frames === cap) {
      throw new Error(`trace "${trace}" reached its end step at ${duration} ms before the change landed and held for 1 s`);
    }
    if (!stage && state !== "done") throw new Error(`the replay ended "${state}", not "done", at ${duration} ms`);
    if (state === "failed" || replay.failures.length) throw new Error(`the replay page failed:\n${replay.failures.join("\n")}`);
    await video.end();
    renameSync(temp, target);
    const sheetPath = target.replace(/\.mp4$/u, "") + ".png";
    let sheet;
    if (beats) {
      const tiles = beats.map(({ atMs, line }, index) => {
        const last = lastOfBeat[index];
        if (!last) throw new Error(`beat ${index + 1} ("${line}") starts at ${atMs} ms, after the clip ends at ${Math.round((frames - 1) * FRAME_MS)} ms`);
        return { png: last.png, atSeconds: last.t / 1000, line };
      });
      sheet = await writeBeatContactSheet(page.context(), tiles, sheetPath);
    } else {
      sheet = await writeContactSheet(target, frames, sheetPath);
    }
    return { path: target, frames, seconds: frames / FPS, sheet };
  } catch (error) {
    video.kill();
    rmSync(temp, { force: true });
    throw error;
  } finally {
    await replay.close();
  }
}

const options = parseArgs(process.argv.slice(2));
try {
  const { path, frames, seconds, sheet } = await capture(options);
  console.log(`${path} ${frames} frames ${seconds.toFixed(2)}s`);
  console.log(sheet);
} catch (error) {
  console.error(`capture: ${error.message}`);
  process.exit(1);
}
