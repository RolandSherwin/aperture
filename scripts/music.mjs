// Music: four short beds for a composition, synthesised here from sines, plucked strings and noise, so there
// is nothing to license. Each runs the composition's length and lands its last chord where the word appears
// (the ending's first shot plus WORD_AFTER); the three with a tempo count whole beats up to that moment.
//   node scripts/music.mjs launch a     warm slow pulse: soft chords on every beat
//   node scripts/music.mjs launch b     sparse plucked motif with an echo
//   node scripts/music.mjs launch c     soft lo-fi beat: kick, rim, hats, electric-piano chords
//   node scripts/music.mjs launch d     airy pad that opens as the iris stops down
// writes build/<composition>-music-<letter>.wav (48 kHz, 16 bit, stereo). Mix it under scripts/pulse.mjs's
// track and set the level with ffmpeg:
//   ffmpeg -i <cut>.mp4 -i build/launch-pulse.wav -i build/launch-music-a.wav -filter_complex \
//     "[1:a]volume=0.5[p];[2:a][p]amix=inputs=2:normalize=0,loudnorm=I=-14:TP=-2:LRA=11,aresample=48000,alimiter=limit=0.75:level=disabled" -map 0:v -c:v copy -c:a aac -b:a 192k out.mp4
import { readFileSync, writeFileSync } from "node:fs";

const RATE = 48000;
const WORD_AFTER = 2.9;
const IRIS_AFTER = 1.65;

const [name, which] = process.argv.slice(2);
if (!name || !["a", "b", "c", "d"].includes(which)) {
  console.error("usage: node scripts/music.mjs <composition> a|b|c|d");
  process.exit(1);
}
const html = readFileSync(`video/${name}/index.html`, "utf8");
const duration = Number(html.match(/data-composition-id="[^"]+"[^>]*data-duration="([^"]+)"/)[1]);
const ending = Number(html.match(/id="z1" class="plate[^>]*data-start="([^"]+)"/)[1]);
const word = ending + WORD_AFTER;
const iris = ending + IRIS_AFTER;

const length = Math.ceil(duration * RATE);
const left = new Float64Array(length);
const right = new Float64Array(length);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
let seed = 7;
const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32) * 2 - 1;

function put(i, value, pan = 0) {
  if (i < 0 || i >= length) return;
  left[i] += value * Math.min(1, 1 - pan);
  right[i] += value * Math.min(1, 1 + pan);
}

/** A note of summed sine partials: `attack` up, an optional exponential `decay`, `release` down at the end. */
function tone(at, midi, long, gain, { attack = 0.01, decay, release = 0.05, partials = [1], pan = 0, detune = 0 } = {}) {
  const start = Math.round(at * RATE);
  const f = hz(midi) * (1 + detune);
  for (let i = 0; i < long * RATE; i++) {
    const t = i / RATE;
    const envelope = Math.min(1, t / attack) * (decay ? Math.exp(-t / decay) : 1) * Math.min(1, (long - t) / release);
    let value = 0;
    partials.forEach((level, k) => { value += level * Math.sin(2 * Math.PI * f * (k + 1) * t); });
    put(start + i, gain * envelope * value, pan);
  }
}

/** A plucked string (Karplus-Strong): a burst of noise fed round a delay line that averages itself away. */
function pluck(at, midi, gain, pan = 0, long = 2.4) {
  const start = Math.round(at * RATE);
  const line = Float64Array.from({ length: Math.round(RATE / hz(midi)) }, random);
  for (let k = 1; k < line.length; k++) line[k] = 0.5 * (line[k] + line[k - 1]);
  let last = 0;
  for (let i = 0; i < long * RATE; i++) {
    const k = i % line.length;
    const value = line[k];
    line[k] = 0.4985 * (value + last);
    last = value;
    put(start + i, gain * value * Math.min(1, (long - i / RATE) / 0.2), pan);
  }
}

function kick(at, gain) {
  const start = Math.round(at * RATE);
  let phase = 0;
  for (let i = 0; i < 0.35 * RATE; i++) {
    const t = i / RATE;
    phase += (2 * Math.PI * (46 + 70 * Math.exp(-t / 0.035))) / RATE;
    put(start + i, gain * Math.min(1, t / 0.002) * Math.exp(-t / 0.11) * Math.sin(phase));
  }
}

/** Filtered noise: `bright` 0 is a dull thud, 1 a hiss. */
function noise(at, gain, decay, bright, pan = 0) {
  const start = Math.round(at * RATE);
  let low = 0;
  for (let i = 0; i < decay * 6 * RATE; i++) {
    const white = random();
    low += 0.25 * (white - low);
    put(start + i, gain * Math.exp(-i / RATE / decay) * (bright * (white - low) + (1 - bright) * low), pan);
  }
}

/** A one-pole low-pass over the whole track. */
function soften(cutoff) {
  const k = 1 - Math.exp((-2 * Math.PI * cutoff) / RATE);
  for (const channel of [left, right]) {
    let y = 0;
    for (let i = 0; i < length; i++) channel[i] = y += k * (channel[i] - y);
  }
}

/** A feedback echo that crosses from one side to the other. */
function echo(time, feedback, level) {
  const d = Math.round(time * RATE);
  for (let i = d; i < length; i++) {
    left[i] += level * right[i - d] * feedback;
    right[i] += level * left[i - d];
  }
}

const KEYS = [1, 0.3, 0.1];
if (which === "a") {
  const beat = word / 24;
  const chords = [[50, 57, 61, 66], [47, 54, 57, 62], [43, 50, 54, 59], [45, 52, 57, 61]];
  for (let n = 0; n < 24; n++) {
    const chord = chords[Math.floor(n / 4) % 4];
    chord.forEach((note, k) => tone(n * beat, note, beat * 1.3, n % 4 === 0 ? 0.13 : 0.09, { attack: 0.02, decay: 0.32, partials: KEYS, pan: (k - 1.5) * 0.25 }));
    if (n % 4 === 0) tone(n * beat, chord[0] - 12, beat * 3, 0.3, { attack: 0.03, decay: 1.1 });
  }
  chords[0].forEach((note, k) => tone(word, note, duration - word, 0.14, { attack: 0.03, decay: 0.9, partials: KEYS, pan: (k - 1.5) * 0.25 }));
  tone(word, 38, duration - word, 0.32, { attack: 0.03, decay: 1.0 });
  soften(2600);
} else if (which === "b") {
  const beat = word / 20;
  const bars = [
    [[0, 64], [1, 71], [1.5, 69], [3, 67]],
    [[0, 62], [1, 69], [1.5, 67], [3, 71]],
    [[0, 60], [1, 67], [1.5, 71], [2.5, 74]],
    [[0, 59], [1, 66], [1.5, 69], [3, 71]],
    [[0, 64], [1, 71], [1.5, 69], [2.5, 76]],
  ];
  bars.forEach((bar, b) => {
    pluck((b * 4) * beat, bar[0][1] - 24, 0.5, 0);
    bar.forEach(([at, note], k) => pluck((b * 4 + at) * beat, note, 0.36, k % 2 ? 0.3 : -0.3));
  });
  [40, 52, 59, 64, 67].forEach((note, k) => pluck(word + k * 0.03, note, 0.4, (k - 2) * 0.2, duration - word));
  echo(beat * 0.75, 0.4, 0.38);
  soften(5200);
} else if (which === "c") {
  const beat = word / 28;
  const swing = 0.1 * beat;
  const chords = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];
  for (let bar = 0; bar < 7; bar++) {
    const at = (n) => (bar * 4 + n) * beat;
    const chord = chords[bar % 4];
    for (const [n, gain] of [[0, 0.11], [2.5, 0.08]]) {
      chord.forEach((note, k) => tone(at(n) + (n % 1 ? swing : 0), note, beat * 2, gain, { attack: 0.008, decay: 0.5, partials: KEYS, pan: (k - 1.5) * 0.3 }));
      tone(at(n) + (n % 1 ? swing : 0), chord[0] - 12, beat * 1.4, gain * 2.4, { attack: 0.01, decay: 0.45 });
    }
    kick(at(0), 0.55);
    kick(at(2.5) + swing, 0.4);
    for (const n of [1, 3]) {
      noise(at(n), 0.2, 0.05, 0.55, 0.1);
      tone(at(n), 57, 0.12, 0.07, { attack: 0.002, decay: 0.03 });
    }
    for (let n = 0; n < 4; n += 0.5) noise(at(n) + (n % 1 ? swing : 0), n % 1 ? 0.05 : 0.03, 0.018, 1, -0.3);
  }
  chords[0].forEach((note, k) => tone(word, note, duration - word, 0.12, { attack: 0.01, decay: 0.8, partials: KEYS, pan: (k - 1.5) * 0.3 }));
  tone(word, 41, duration - word, 0.28, { attack: 0.02, decay: 0.9 });
  soften(3400);
} else {
  const voice = (at, long, notes, gain, attack) => notes.forEach((note, k) => {
    for (const detune of [-0.003, 0, 0.003]) tone(at, note, long, gain, { attack, release: Math.min(2.5, long / 2), partials: [1, 0.18], pan: (k % 2 ? 0.4 : -0.4) + detune * 60, detune });
  });
  const turns = [0, iris * 0.36, iris * 0.7, iris];
  voice(turns[0], turns[1] + 2, [48, 55, 62, 64, 67], 0.035, 3);
  voice(turns[1] - 1, turns[2] - turns[1] + 3, [45, 52, 59, 60, 64], 0.035, 2.5);
  voice(turns[2] - 1, turns[3] - turns[2] + 3, [41, 48, 55, 57, 64], 0.035, 2.5);
  voice(iris - 1, duration - iris + 1, [48, 55, 62, 64, 67], 0.04, 2);
  voice(iris, duration - iris, [72, 79, 86], 0.022, word - iris);
  tone(iris, 36, duration - iris, 0.2, { attack: word - iris, release: 1.2 });
  soften(4200);
}

let peak = 0;
const fade = 0.5 * RATE;
for (let i = 0; i < length; i++) {
  const gain = Math.min(1, (length - i) / fade);
  left[i] *= gain;
  right[i] *= gain;
  peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
}
const pcm = Buffer.alloc(44 + length * 4);
pcm.write("RIFF", 0);
pcm.writeUInt32LE(36 + length * 4, 4);
pcm.write("WAVEfmt ", 8);
pcm.writeUInt32LE(16, 16);
pcm.writeUInt16LE(1, 20);
pcm.writeUInt16LE(2, 22);
pcm.writeUInt32LE(RATE, 24);
pcm.writeUInt32LE(RATE * 4, 28);
pcm.writeUInt16LE(4, 32);
pcm.writeUInt16LE(16, 34);
pcm.write("data", 36);
pcm.writeUInt32LE(length * 4, 40);
for (let i = 0; i < length; i++) {
  pcm.writeInt16LE(Math.round((left[i] / peak) * 0.5 * 32767), 44 + i * 4);
  pcm.writeInt16LE(Math.round((right[i] / peak) * 0.5 * 32767), 46 + i * 4);
}
const out = `build/${name}-music-${which}.wav`;
writeFileSync(out, pcm);
console.log(`${out} ${duration}s, word at ${word.toFixed(2)}s`);
