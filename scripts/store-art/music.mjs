// A quiet original bed for the app previews: warm chords and a soft plucked line.  node music.mjs <out.wav> <seconds>
import { writeFileSync } from 'node:fs';
const [out, seconds] = [process.argv[2], Number(process.argv[3])];
const RATE = 48000, total = Math.round(seconds * RATE), left = new Float32Array(total), right = new Float32Array(total);
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
const add = (start, length, midi, gain, pan, shape) => {
  const from = Math.round(start * RATE), n = Math.round(length * RATE), w = (2 * Math.PI * hz(midi)) / RATE;
  for (let i = 0; i < n && from + i < total; i++) { const v = gain * shape(i / RATE, w * i, length); left[from + i] += v * (1 - pan); right[from + i] += v * (1 + pan); }
};
const pad = (t, p, len) => Math.min(1, t / 1.3) * Math.min(1, (len - t) / 1.5) * (Math.sin(p) + 0.32 * Math.sin(2 * p + Math.sin(t * 1.7)) + 0.12 * Math.sin(3 * p));
const pluck = (t, p) => Math.min(1, t / 0.006) * Math.exp(-t * 3.1) * (Math.sin(p) + 0.42 * Math.exp(-t * 5) * Math.sin(2 * p) + 0.16 * Math.exp(-t * 9) * Math.sin(4 * p));
const CHORDS = [[41, 57, 60, 64, 67], [45, 55, 60, 64, 71], [38, 57, 60, 65, 69], [46, 57, 62, 65, 69]], bar = 3.2;
for (let b = 0; b * bar < seconds; b++) {
  const [bass, ...notes] = CHORDS[b % 4];
  add(b * bar, bar + 1.4, bass, 0.15, 0, pad);
  notes.forEach((note, i) => add(b * bar, bar + 1.4, note, 0.042, (i - 1.5) * 0.35, pad));
  if (b) [0, 2, 1, 3, 2, 3, 1, 2].forEach((k, i) => add(b * bar + (i * bar) / 8, 2.2, notes[k] + 12, 0.062 * (i % 4 ? 0.8 : 1), i % 2 ? 0.45 : -0.45, pluck));
}
const data = Buffer.alloc(44 + total * 4);
data.write('RIFF', 0); data.writeUInt32LE(36 + total * 4, 4); data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(2, 22);
data.writeUInt32LE(RATE, 24); data.writeUInt32LE(RATE * 4, 28); data.writeUInt16LE(4, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(total * 4, 40);
for (let i = 0; i < total; i++) { data.writeInt16LE(Math.tanh(left[i]) * 32000, 44 + i * 4); data.writeInt16LE(Math.tanh(right[i]) * 32000, 46 + i * 4); }
writeFileSync(out, data);
