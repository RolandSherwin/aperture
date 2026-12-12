// A contact sheet for a filmed clip: 8 evenly spaced frames tiled 4x2 in one PNG, so a judge can
// read a clip without playing it. Used by scripts/capture.mjs.
import { spawn } from "node:child_process";
import { renameSync, rmSync } from "node:fs";

const COLUMNS = 4;
const ROWS = 2;
const TILE_WIDTH = 480;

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
