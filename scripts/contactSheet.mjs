// A contact sheet for a filmed clip: 8 evenly spaced frames tiled 4x2 in one PNG, so a judge can
// read a clip without playing it. Used by scripts/capture.mjs. A Hook gets a per-beat contact sheet
// instead: one frame per beat with the beat's line under it, so a judge checks meaning beat by beat.
import { spawn } from "node:child_process";
import { renameSync, rmSync } from "node:fs";

const COLUMNS = 4;
const ROWS = 2;
const TILE_WIDTH = 480;

const BEAT_COLUMNS = 2;
const BEAT_TILE = { width: 944, height: 531 }; // CSS px
const BEAT_GAP_PX = 16;
const BEAT_PADDING_PX = 16;
const BEAT_BACKGROUND = "#111";
const BEAT_FONT = "system-ui, sans-serif";
const BEAT_LINE = { color: "#f2f2f2", sizePx: 26 };
const BEAT_LABEL = { color: "#8a8a8a", sizePx: 16 };
const BEAT_CAPTION_GAP_PX = 6;
const SECONDS_DIGITS = 2;

/** Writes the contact sheet of `mp4` (which has `frames` frames) to `png`, via a temp file. */
export async function writeContactSheet(mp4, frames, png) {
  const count = COLUMNS * ROWS;
  const picks = Array.from({ length: count }, (_, i) => Math.round((i * (frames - 1)) / (count - 1)));
  const select = picks.map((n) => `eq(n\\,${n})`).join("+");
  const temp = `${png}.partial-${process.pid}.png`;
  const args = [
    "-hide_banner", "-loglevel", "error", "-y", "-i", mp4,
    "-vf", `select='${select}',scale=${TILE_WIDTH}:-2,tile=${COLUMNS}x${ROWS}`,
    "-frames:v", "1", "-fps_mode", "vfr", "-f", "image2", "-c:v", "png", temp,
  ];
  try {
    await new Promise((ok, fail) => {
      const ffmpeg = spawn("ffmpeg", args, { stdio: ["ignore", "inherit", "inherit"] });
      ffmpeg.on("error", fail);
      ffmpeg.on("close", (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg (contact sheet) exited with code ${code}`))));
    });
    renameSync(temp, png);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
  return png;
}

const HTML_ESCAPES = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const escapeHtml = (text) => text.replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);

const beatSheetHtml = (tiles) => `<!doctype html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; background: ${BEAT_BACKGROUND}; }
  body { display: grid; grid-template-columns: repeat(${BEAT_COLUMNS}, ${BEAT_TILE.width}px); gap: ${BEAT_GAP_PX}px;
    padding: ${BEAT_PADDING_PX}px; width: max-content; font-family: ${BEAT_FONT}; }
  figure { margin: 0; }
  img { display: block; width: ${BEAT_TILE.width}px; height: ${BEAT_TILE.height}px; object-fit: contain; }
  figcaption { margin-top: ${BEAT_CAPTION_GAP_PX}px; }
  .label { color: ${BEAT_LABEL.color}; font-size: ${BEAT_LABEL.sizePx}px; }
  .line { color: ${BEAT_LINE.color}; font-size: ${BEAT_LINE.sizePx}px; margin-top: ${BEAT_CAPTION_GAP_PX}px; }
</style></head><body>${tiles
  .map(({ png, atSeconds, line }, index) => `<figure>
  <img src="data:image/png;base64,${png.toString("base64")}" alt="">
  <figcaption><div class="label">${index + 1} · ${atSeconds.toFixed(SECONDS_DIGITS)} s</div><div class="line">${escapeHtml(line)}</div></figcaption>
</figure>`)
  .join("")}</body></html>`;

/**
 * Writes the per-beat contact sheet of a Hook to `png`, via a temp file: one tile per beat, in beat
 * order, each frame with its 1-based number, time and line under it. Renders in a new page of the
 * open Playwright `context`; every image is a data: URL, so it needs no network.
 * @param {import("playwright-core").BrowserContext} context
 * @param {ReadonlyArray<{ png: Buffer, atSeconds: number, line: string }>} tiles
 * @param {string} png
 */
export async function writeBeatContactSheet(context, tiles, png) {
  const temp = `${png}.partial-${process.pid}.png`;
  const page = await context.newPage();
  try {
    await page.setContent(beatSheetHtml(tiles), { waitUntil: "load" });
    await page.screenshot({ path: temp, fullPage: true, scale: "css" });
    renameSync(temp, png);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  } finally {
    await page.close();
  }
  return png;
}
