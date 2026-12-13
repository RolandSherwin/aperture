#!/usr/bin/env node
// Builds T3 Code's own web app with Aperture inside it, as a folder for View → Use Custom Frontend….
// It fetches T3 Code at the pinned tag, applies Aperture's small patch, copies Aperture's bundle and
// glue file in, and runs T3 Code's own build. No T3 Code source lives in this repository.
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const adapter = join(root, "adapters/t3-custom-frontend");
const pin = JSON.parse(readFileSync(join(adapter, "t3/pin.json"), "utf8"));
const USAGE = "usage: node scripts/build-t3.mjs [--checkout <folder>]\n" +
  `  Builds T3 Code ${pin.tag} with Aperture into build/t3-frontend. The T3 Code checkout is kept in\n` +
  "  --checkout (default build/t3code, about 2.5 GB with its dependencies) and reused by later builds.";

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log(USAGE);
  process.exit(0);
}
const unknown = args.find((arg, index) => arg.startsWith("-") ? arg !== "--checkout" : args[index - 1] !== "--checkout");
if (unknown) {
  console.error(`build-t3: unknown argument ${unknown}\n${USAGE}`);
  process.exit(2);
}
const checkout = resolve(args.includes("--checkout") ? args[args.indexOf("--checkout") + 1] ?? "" : join(root, "build/t3code"));
const run = (command, argv, cwd, env = {}) => execFileSync(command, argv, { cwd, stdio: "inherit", env: { ...process.env, ...env } });
const git = (...argv) => execFileSync("git", argv, { cwd: checkout, encoding: "utf8" }).trim();

// The build stamp: this checkout's commit, marked when tracked files differ from it. The bundle carries it,
// and the overlay shows it in its settings and at the top of a copied trail.
const own = (...argv) => execFileSync("git", argv, { cwd: root, encoding: "utf8" }).trim();
const stamp = own("rev-parse", "--short=12", "HEAD") + (own("status", "--porcelain", "--untracked-files=no") ? "+changes" : "");

console.log(`\n[1/4] Aperture's bundle, build ${stamp}`);
run("npx", ["vite", "build", "--config", join(adapter, "vite.config.ts")], root, { APERTURE_BUILD: stamp });

console.log(`\n[2/4] T3 Code ${pin.tag} in ${checkout}`);
if (!existsSync(join(checkout, ".git"))) {
  mkdirSync(checkout, { recursive: true });
  run("git", ["clone", "--quiet", "--depth", "1", "--branch", pin.tag, pin.repository, checkout], root);
}
if (git("rev-parse", "HEAD") !== pin.commit) {
  console.error(`build-t3: ${checkout} is at ${git("rev-parse", "HEAD")}, not ${pin.tag} (${pin.commit}).\n` +
    "  Remove that folder and run this again, or point --checkout at an empty one.");
  process.exit(1);
}
// A rebuild starts from the tagged files, so the patch always applies to what it was written against.
git("checkout", pin.commit, "--", ...pin.patched);
git("apply", join(adapter, "t3", pin.patch));
const target = join(checkout, "apps/web/src/aperture");
rmSync(target, { recursive: true, force: true });
mkdirSync(target, { recursive: true });
cpSync(join(adapter, "t3/ApertureTimeline.tsx"), join(target, "ApertureTimeline.tsx"));
cpSync(join(root, "build/t3-bundle"), join(target, "bundle"), { recursive: true });

console.log(`\n[3/4] T3 Code's dependencies`);
const pnpm = JSON.parse(readFileSync(join(checkout, "package.json"), "utf8")).packageManager;
run("npx", ["-y", pnpm, "install", "--frozen-lockfile", "--filter", "@t3tools/web...", "--filter", "t3..."], checkout, {
  npm_config_manage_package_manager_versions: "false",
});

console.log(`\n[4/4] T3 Code's web app`);
run(join(checkout, "apps/web/node_modules/.bin/vp"), ["build"], join(checkout, "apps/web"), { T3CODE_WEB_SOURCEMAP: "0" });
const out = join(root, "build/t3-frontend");
rmSync(out, { recursive: true, force: true });
cpSync(join(checkout, "apps/web/dist"), out, { recursive: true });
cpSync(join(checkout, "LICENSE"), join(out, "LICENSE.t3code"));
console.log(`\nBuilt ${out} (Aperture build ${stamp})\nIn T3 Code choose View → Use Custom Frontend…, pick that folder, then Trust and Use.`);
