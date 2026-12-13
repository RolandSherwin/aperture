#!/usr/bin/env node
// Foley: the launch cut's only sound, four tiny mechanical clicks made here from filtered noise and
// damped sines, so there is nothing to license and every render hears the same samples. Each lands on
// a moment the plates show (a selection, the Lens opening, a press, the iris shutting); the cut places
// them with <audio data-start> and keeps real silence between them.
//   node scripts/foley.mjs     writes build/audio/{tick,detent,press,shutter}.wav (48 kHz, 16 bit, stereo)
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const RATE = 48000;
const root = fileURLToPath(new URL("../", import.meta.url));
const out = join(root, "build", "audio");

let seed = 11;
const noise = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;

/** A sound `seconds` long, from `at(t)`, normalised so its peak sits at `peakDb` dBFS. */
function render(seconds, at, peakDb) {
  const samples = Float64Array.from({ length: Math.round(seconds * RATE) }, (_, i) => at(i / RATE));
  const peak = samples.reduce((m, v) => Math.max(m, Math.abs(v)), 0) || 1;
  const gain = 10 ** (peakDb / 20) / peak;
  // a 0.3 ms rise keeps the transient; a 4 ms fall lets the tail die out without a step
  const rise = Math.round(0.0003 * RATE), fall = Math.round(0.004 * RATE);
  return samples.map((v, i) => v * gain * Math.min(1, (i + 1) / rise, (samples.length - 1 - i) / fall));
}

/** Noise through a one-pole high-pass: a dry, bright transient with the body taken out. */
function clickNoise(cutoff) {
  const a = Math.exp((-2 * Math.PI * cutoff) / RATE);
  let x0 = 0, y = 0;
  return () => { const x = noise(); y = a * (y + x - x0); x0 = x; return y; };
}

const ring = (t, hz, decay) => Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / decay);

function sounds() {
  const tickN = clickNoise(3500);
  const detentN = clickNoise(2200);
  const pressN = clickNoise(1800);
  const shutterN = clickNoise(2600);
  return {
    // a selection settling: the faintest dry tick
    tick: render(0.05, (t) => tickN() * Math.exp(-t / 0.0025) + 0.3 * ring(t, 5200, 0.004), -20),
    // the Lens opening: a detent click over a soft low-passed thud
    detent: render(0.12, (t) => detentN() * Math.exp(-t / 0.003) + 0.55 * ring(t, 2900, 0.006) + 0.5 * ring(t, 140, 0.03), -16),
    // a key pressed: a short, slightly duller click
    press: render(0.08, (t) => pressN() * Math.exp(-t / 0.0035) + 0.4 * ring(t, 1900, 0.007), -17),
    // the iris shutting: two leaf clicks 28 ms apart and a breath of air between them
    shutter: render(0.2, (t) => {
      const leaf = (u) => (u < 0 ? 0 : Math.exp(-u / 0.003) + 0.4 * ring(u, 3400, 0.008) / 1);
      const air = 0.06 * Math.exp(-(((t - 0.03) / 0.03) ** 2));
      return shutterN() * (leaf(t) + 0.8 * leaf(t - 0.028) + air) + 0.35 * ring(t, 180, 0.04);
    }, -14),
  };
}

function wav(samples) {
  const data = Buffer.alloc(samples.length * 4);
  samples.forEach((v, i) => {
    const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767)));
    data.writeInt16LE(s, i * 4);
    data.writeInt16LE(s, i * 4 + 2);
  });
  const head = Buffer.alloc(44);
  head.write("RIFF", 0); head.writeUInt32LE(36 + data.length, 4); head.write("WAVE", 8);
  head.write("fmt ", 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
  head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
  head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

mkdirSync(out, { recursive: true });
for (const [name, samples] of Object.entries(sounds())) {
  writeFileSync(join(out, `${name}.wav`), wav(samples));
  console.log(join(out, `${name}.wav`));
}
