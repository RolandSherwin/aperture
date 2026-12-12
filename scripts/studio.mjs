#!/usr/bin/env node
// Renders a motion study, an HTML page that composes filmed hook clips with motion graphics, to an
// h264 mp4, frame by frame. The page loads scripts/studio-kit.js and calls Study.define(), which
// publishes `window.__study = { duration, seek(t) }`; frame n is the page after seek(n / fps), so
// every frame is a pure function of its time. The page and its footage frames are served from
// --root on loopback; any other request fails the render.
import { spawn } from "node:child_process";
import { createReadStream, existsSync, mkdirSync, renameSync, statSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { chromium } from "playwright-core";

import { writeContactSheet } from "./contactSheet.mjs";
import { findChrome } from "./replayBrowser.mjs";

const USAGE = "usage: node scripts/studio.mjs <page.html> --root <dir> [--out <clip.mp4>] [--fps 60] [--probe t1,t2,...]\n" +
  "  Renders <page.html> (inside --root, which also holds its footage frames and fonts) to a 1920x1080 h264 mp4\n" +
  "  (default: beside the page, same name) and a contact sheet <name>.png beside it.\n" +
  "  --probe  write full-size PNGs of the page at those seconds to <name>-probe/ instead of rendering.";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".jpg": "image/jpeg", ".png": "image/png", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".json": "application/json" };
const LOOPBACK = new Set(["127.0.0.1", "localhost"]);
const KIT = resolve(dirname(new URL(import.meta.url).pathname), "studio-kit.js");

function parseArgs(argv) {
  const options = { page: undefined, root: undefined, out: undefined, fps: 60, probe: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") (console.log(USAGE), process.exit(0));
    else if (arg === "--root") options.root = resolve(argv[++i]);
    else if (arg === "--out") options.out = resolve(argv[++i]);
    else if (arg === "--fps") options.fps = Number(argv[++i]);
    else if (arg === "--probe") options.probe = argv[++i].split(",").map(Number);
    else if (!options.page) options.page = resolve(arg);
    else (console.error(`studio: unexpected argument ${arg}\n${USAGE}`), process.exit(2));
  }
  if (!options.page || !options.root) (console.error(`studio: a page and --root are required\n${USAGE}`), process.exit(2));
  if (relative(options.root, options.page).startsWith("..")) (console.error("studio: the page must sit inside --root"), process.exit(2));
  return options;
}

/** Serves --root, plus the kit at /studio-kit.js, on a free loopback port. */
function serve(root) {
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
    const file = path === "/studio-kit.js" ? KIT : join(root, path);
    if (!(file === KIT || file.startsWith(root + sep)) || !existsSync(file) || !statSync(file).isFile()) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" });
    createReadStream(file).pipe(res);
  });
  return new Promise((ok) => server.listen(0, "127.0.0.1", () => ok(server)));
}

function encoder(path, fps) {
  const ffmpeg = spawn("ffmpeg", [
    "-hide_banner", "-loglevel", "error", "-y",
    "-f", "image2pipe", "-framerate", String(fps), "-i", "-",
    "-an", "-c:v", "libx264", "-profile:v", "high", "-pix_fmt", "yuv420p", "-preset", "medium", "-crf", "14",
    "-movflags", "+faststart", "-f", "mp4", path,
  ], { stdio: ["pipe", "inherit", "inherit"] });
  const exited = new Promise((ok, fail) => {
    ffmpeg.on("error", fail);
    ffmpeg.on("close", (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg exited with code ${code}`))));
  });
  const write = (png) => new Promise((ok, fail) => ffmpeg.stdin.write(png, (error) => (error ? fail(error) : ok())));
  return { write, end: () => (ffmpeg.stdin.end(), exited) };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const name = options.page.replace(/\.html$/, "");
  const out = options.out ?? `${name}.mp4`;
  const server = await serve(options.root);
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true, args: ["--force-color-profile=srgb", "--font-render-hinting=none"] });
  const failures = [];
  try {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.protocol === "data:" || LOOPBACK.has(url.hostname)) return route.continue();
      failures.push(`network: ${url.href}`);
      return route.abort("blockedbyclient");
    });
    page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
    page.on("console", (message) => message.type() === "error" && failures.push(`console: ${message.text()}`));
    const { port } = server.address();
    await page.goto(`http://127.0.0.1:${port}/${relative(options.root, options.page).split(sep).join("/")}`, { waitUntil: "load" });
    await page.waitForFunction(() => window.__study?.ready === true, null, { timeout: 30000 });
    const duration = await page.evaluate(() => window.__study.duration);
    const seek = (t) => page.evaluate((at) => window.__study.seek(at), t);
    if (failures.length) throw new Error(failures.join("\n"));
    if (options.probe) {
      const dir = `${name}-probe`;
      mkdirSync(dir, { recursive: true });
      for (const t of options.probe) {
        await seek(t);
        await page.screenshot({ path: join(dir, `${t.toFixed(2)}.png`) });
      }
      console.log(`studio: ${options.probe.length} probes in ${dir}`);
    } else {
      const frames = Math.round(duration * options.fps);
      const temp = `${out}.partial-${process.pid}.mp4`;
      const encode = encoder(temp, options.fps);
      for (let n = 0; n < frames; n++) {
        await seek(n / options.fps);
        await encode.write(await page.screenshot({ type: "png" }));
      }
      await encode.end();
      if (failures.length) throw new Error(failures.join("\n"));
      renameSync(temp, out);
      await writeContactSheet(out, frames, out.replace(/\.mp4$/, ".png"));
      console.log(`studio: ${out} (${frames} frames, ${duration.toFixed(2)} s)`);
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(`studio: ${error.message}`);
  process.exit(1);
});
