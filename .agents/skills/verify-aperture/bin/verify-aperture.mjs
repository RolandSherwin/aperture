#!/usr/bin/env node
// verify-aperture: drives the built replay page (adapters/replay/dist) in headless Chromium with
// real Playwright pointer input and writes evidence under the OS temp dir. See ../SKILL.md.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { findChrome, launchReplay } from "../../../../scripts/replayBrowser.mjs";
import { EVIDENCE_PREFIX, drive, evidenceDir, root } from "./drive.mjs";

const USAGE = `Usage: node .agents/skills/verify-aperture/bin/verify-aperture.mjs <command> [options]

Commands:
  doctor                              Check Chromium, playwright-core and the built replay page.
  launch [--trace T] [--skin S]       Open the replay page, confirm the Aperture host and turns, close.
  drive [--out DIR] [--json]          Drive selection, Ring, polar flick, output card, and reselect and
                                      edit again inside an edited turn's shadow root with the real
                                      pointer; write screenshots and a contact sheet.
  screenshot [--trace T] [--out DIR]  Write one screenshot of the replay page.
  cleanup                             Remove every ${EVIDENCE_PREFIX}* dir under the OS temp dir.

Env: CHROMIUM_BIN, then CHROME, name the Chromium binary; else chromium, chromium-browser or
google-chrome on PATH. Exit: 0 ok, 1 a check or step failed, 2 usage error.`;

const fail = (message) => {
  console.error(`verify-aperture: ${message}`);
  process.exit(2);
};

function doctor() {
  let ok = true;
  const check = (name, run) => {
    try {
      console.log(`ok   ${name}: ${run()}`);
    } catch (error) {
      ok = false;
      console.log(`FAIL ${name}: ${error.message.split("\n")[0]}`);
    }
  };
  check("chromium", () => {
    const chrome = findChrome();
    return `${chrome} (${execFileSync(chrome, ["--version"], { encoding: "utf8" }).trim()})`;
  });
  check("playwright-core", () => createRequire(import.meta.url).resolve("playwright-core"));
  check("replay build", () => {
    const index = join(root, "adapters/replay/dist/index.html");
    if (!existsSync(index)) throw new Error("adapters/replay/dist/index.html is missing: run `npm run build:replay`");
    return "adapters/replay/dist/index.html";
  });
  return ok ? 0 : 1;
}

async function launch({ trace, skin }) {
  const replay = await launchReplay({ trace, skin, play: "manual" });
  try {
    const { page } = replay;
    await page.locator("[data-aperture-turn]").first().waitFor({ timeout: 5_000 });
    const hosts = await page.locator("[data-aperture-host]").count();
    const turns = await page.locator("[data-aperture-turn]").count();
    console.log(`${replay.url}\nAperture hosts: ${hosts}, turns: ${turns}`);
    if (hosts === 0 || turns === 0) return 1;
    if (replay.failures.length > 0) {
      console.log(`failures:\n  ${replay.failures.join("\n  ")}`);
      return 1;
    }
    return 0;
  } finally {
    await replay.close();
  }
}

async function screenshot({ trace, skin, out }) {
  const dir = evidenceDir(out);
  const replay = await launchReplay({ trace, skin, play: "manual" });
  try {
    await replay.page.locator("[data-aperture-turn]").first().waitFor({ timeout: 5_000 });
    const path = join(dir, `${trace}.png`);
    await replay.page.screenshot({ path });
    console.log(path);
    return 0;
  } finally {
    await replay.close();
  }
}

function cleanup() {
  const base = tmpdir();
  const dirs = readdirSync(base, { withFileTypes: true }).filter((entry) => entry.isDirectory() && entry.name.startsWith(EVIDENCE_PREFIX));
  for (const entry of dirs) rmSync(join(base, entry.name), { recursive: true, force: true });
  console.log(`removed ${dirs.length} ${EVIDENCE_PREFIX}* dir${dirs.length === 1 ? "" : "s"} under ${base}`);
  return 0;
}

let parsed;
try {
  parsed = parseArgs({
    allowPositionals: true,
    options: {
      trace: { type: "string", default: "rewrite" },
      skin: { type: "string" },
      out: { type: "string" },
      json: { type: "boolean", default: false },
      help: { type: "boolean", short: "h", default: false },
    },
  });
} catch (error) {
  fail(`${error.message}\nRun with --help for usage.`);
}
const { values, positionals } = parsed;
const [command] = positionals;
if (values.help || command === "help") {
  console.log(USAGE);
  process.exit(0);
}
const commands = {
  doctor: () => doctor(),
  launch: () => launch(values),
  drive: () => drive(values),
  screenshot: () => screenshot(values),
  cleanup: () => cleanup(),
};
if (!command) fail(`no command given. Run one of: ${Object.keys(commands).join(", ")} (or --help).`);
if (!(command in commands)) fail(`unknown command "${command}". Run one of: ${Object.keys(commands).join(", ")} (or --help).`);
try {
  process.exitCode = await commands[command]();
} catch (error) {
  if (error.usage) fail(error.message);
  console.error(`verify-aperture ${command}: ${error.message}`);
  process.exitCode = 1;
}
