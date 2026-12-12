// Pulse: the launch cut's sound, made here from sine waves and nothing else. A dry low pulse lands on each
// cut of a composition (full on the cuts named in STRONG, soft on the rest) and one longer low note sits
// under the word at the end. It reads the cut times from the composition's own tags, so a re-timed cut
// needs only a re-run.
//   node scripts/pulse.mjs launch            writes build/launch-pulse.wav (48 kHz, 16 bit, stereo)
// Mux and set the level with ffmpeg (loudnorm to -14 LUFS, true peak under -1 dBFS):
//   ffmpeg -i build/video/launch.mp4 -i build/launch-pulse.wav -c:v copy \
//     -af loudnorm=I=-14:TP=-1.5:LRA=11 -c:a aac -b:a 192k -shortest build/final/aperture-launch.mp4
import { readFileSync, writeFileSync } from "node:fs";

const RATE = 48000;
/** The cuts a full pulse lands on: each beat's first shot, the two presses, and the queue's payoff. */
const STRONG = new Set(["h1", "r1", "h2", "qa", "qc", "k1", "e1", "v1", "z1"]);
/** The word fades in this long after the ending's first shot (T + 2.9 in the composition). */
const WORD_AFTER = 2.9;

const name = process.argv[2];
if (!name) {
  console.error("usage: node scripts/pulse.mjs <composition>");
  process.exit(1);
}
const html = readFileSync(`video/${name}/index.html`, "utf8");
const duration = Number(html.match(/data-composition-id="[^"]+"[^>]*data-duration="([^"]+)"/)[1]);
const cuts = [...html.matchAll(/<(?:video|img) id="(\w+)" class="plate[^>]*data-start="([^"]+)"/g)].map((m) => ({ id: m[1], at: Number(m[2]) }));
const samples = new Float64Array(Math.ceil(duration * RATE));

/** A sine that falls from `from` Hz to `to` Hz and dies away with time constant `decay`, added at `at` seconds. */
function strike(at, gain, { from, to, decay, attack = 0.003, length }) {
  const start = Math.round(at * RATE);
  let phase = 0;
  for (let i = 0; i < length * RATE && start + i < samples.length; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (to + (from - to) * Math.exp(-t / 0.03))) / RATE;
    samples[start + i] += gain * Math.min(1, t / attack) * Math.exp(-t / decay) * Math.sin(phase);
  }
}

for (const { id, at } of cuts) {
  if (at === 0) continue;
  strike(at, STRONG.has(id) ? 0.8 : 0.22, { from: 150, to: 72, decay: 0.05, length: 0.4 });
}
const ending = cuts.find((cut) => cut.id === "z1");
if (ending) {
  for (const [hz, gain] of [[55, 0.5], [110, 0.3], [165, 0.08]]) {
    strike(ending.at + WORD_AFTER, gain, { from: hz, to: hz, decay: 0.7, attack: 0.04, length: 2.6 });
  }
}

const pcm = Buffer.alloc(44 + samples.length * 4);
pcm.write("RIFF", 0);
pcm.writeUInt32LE(36 + samples.length * 4, 4);
pcm.write("WAVEfmt ", 8);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(2, 22);
pcm.writeUInt32LE(RATE, 24);
pcm.writeUInt32LE(RATE * 4, 28);
pcm.writeUInt16LE(4, 32);
pcm.writeUInt16LE(16, 34);
pcm.write("data", 36);
pcm.writeUInt32LE(samples.length * 4, 40);
samples.forEach((value, i) => {
  const s = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
  pcm.writeInt16LE(s, 44 + i * 4);
  pcm.writeInt16LE(s, 46 + i * 4);
});
const out = `build/${name}-pulse.wav`;
writeFileSync(out, pcm);
console.log(`${out} ${cuts.length - 1} pulses ${duration}s`);
