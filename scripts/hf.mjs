#!/usr/bin/env node
// Builds a launch-video composition from video/<name>/ with HyperFrames (pinned in package.json). It stages the
// composition into build/video/<name>/ with what it references, then runs the HyperFrames CLI on it with every
// telemetry, update check and auto-install opt-out forced on.
//
// Staging fills in, from the composition's own references:
//   gsap.min.js                 from the installed gsap
//   fonts/<file>                from video/fonts/
//   footage/<clip>.mp4          from build/<clip>.mp4, a clip filmed by scripts/capture.mjs (each composition's
//                               header names the capture command)
//   footage/<clip>@<frame>.png  frame <frame> (0-based, 60 fps) of build/<clip>.mp4, cut with ffmpeg: a clip
//                               cannot hold one frame partway through, so a held frame is a still
//   audio/<sound>.wav           from build/audio/, made by scripts/foley.mjs
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { findChrome } from "./replayBrowser.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const COMMANDS = ["lint", "render", "snapshot"];
const USAGE =
  "usage: node scripts/hf.mjs <lint|render|snapshot> <name> [hyperframes options]\n" +
  "  Stages video/<name>/ into build/video/<name>/ and runs `hyperframes <command>` on it.\n" +
  "  render  writes build/video/<name>.mp4 (delivery quality, PNG frame extraction for UI text)\n" +
  "  snapshot  needs --at <t1,t2,...>; frames land in build/video/<name>/snapshots/\n" +
  "  Names: " + readdirSync(join(root, "video")).filter((n) => existsSync(join(root, "video", n, "index.html"))).join(", ");

export const HF_ENV = {
  HYPERFRAMES_NO_TELEMETRY: "1",
  DO_NOT_TRACK: "1",
  HYPERFRAMES_NO_UPDATE_CHECK: "1",
  HYPERFRAMES_SKIP_SKILLS: "1",
  HYPERFRAMES_NO_AUTO_INSTALL: "1",
};

function fail(message) {
  console.error(`hf: ${message}`);
  process.exit(2);
}

function stage(name) {
  const src = join(root, "video", name);
  if (!existsSync(join(src, "index.html"))) fail(`no video/${name}/index.html\n${USAGE}`);
  const out = join(root, "build", "video", name);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, "footage"), { recursive: true });
  for (const file of readdirSync(src)) if (statSync(join(src, file)).isFile()) copyFileSync(join(src, file), join(out, file));
  const html = readFileSync(join(src, "index.html"), "utf8");
  const refs = new Set([...html.matchAll(/["(]((?:fonts|footage|audio)\/[^"')]+)|["(](gsap\.min\.js)/g)].map((m) => m[1] ?? m[2]));
  for (const ref of refs) {
    const dest = join(out, ref);
    mkdirSync(dirname(dest), { recursive: true });
    if (ref === "gsap.min.js") {
      copyFileSync(join(root, "node_modules/gsap/dist/gsap.min.js"), dest);
    } else if (ref.startsWith("fonts/")) {
      copyFileSync(join(root, "video", ref), dest);
    } else if (ref.startsWith("audio/")) {
      const sound = join(root, "build", ref);
      if (!existsSync(sound)) fail(`${ref} needs ${sound}: make it first with node scripts/foley.mjs`);
      copyFileSync(sound, dest);
    } else {
      const still = /^footage\/(.+)@(\d+)\.png$/.exec(ref);
      const clip = join(root, "build", `${still ? still[1] : ref.slice("footage/".length).replace(/\.mp4$/, "")}.mp4`);
      if (!existsSync(clip)) fail(`${ref} needs ${clip}: film it first (the command is in the header of video/${name}/index.html)`);
      if (still) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", clip, "-vf", `select=eq(n\\,${still[2]})`, "-frames:v", "1", dest]);
      else copyFileSync(clip, dest);
    }
  }
  return out;
}

const [command, name, ...rest] = process.argv.slice(2);
if (!COMMANDS.includes(command) || !name) fail(USAGE);
if (command === "snapshot" && !rest.includes("--at")) fail("snapshot needs --at <t1,t2,...>");
const dir = stage(name);
const args = [command, dir, ...rest];
if (command === "render" && !rest.includes("--output") && !rest.includes("-o")) {
  args.push("--output", join(root, "build", "video", `${name}.mp4`), "--quality", "delivery", "--video-frame-format", "png");
}
// snapshot describes frames with a paid vision API when a key is present; never here
if (command === "snapshot" && !rest.includes("--describe")) args.push("--describe", "false");
// The CLI keeps its render lock (one render at a time) and any browser it downloads in its cache; a cache in
// build/ is always writable, where a sandbox may make the home one read-only.
const env = { HYPERFRAMES_CACHE_DIR: join(root, "build", ".hyperframes"), ...process.env, ...HF_ENV };
if (!env.HYPERFRAMES_BROWSER_PATH) {
  try {
    env.HYPERFRAMES_BROWSER_PATH = findChrome();
  } catch {
    // none on PATH: HyperFrames uses the browser it manages itself
  }
}
const run = spawnSync(process.execPath, [join(root, "node_modules/hyperframes/bin/hyperframes.mjs"), ...args], { stdio: "inherit", env });
process.exit(run.status ?? 1);
