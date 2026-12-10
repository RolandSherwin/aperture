// Runs every command given as an argument at once and exits non-zero if any fails.
import { spawn } from "node:child_process";

const results = await Promise.all(
  process.argv.slice(2).map(
    (command) =>
      new Promise((resolve) => {
        const child = spawn(command, { shell: true, stdio: ["ignore", "pipe", "pipe"] });
        let output = "";
        child.stdout.on("data", (chunk) => (output += chunk));
        child.stderr.on("data", (chunk) => (output += chunk));
        child.on("close", (code) => resolve({ command, code, output }));
      }),
  ),
);
for (const { command, code, output } of results) {
  if (code !== 0) console.error(`\n✗ ${command}\n${output}`);
  else process.stdout.write(`✓ ${command}\n`);
}
process.exit(results.every(({ code }) => code === 0) ? 0 : 1);
