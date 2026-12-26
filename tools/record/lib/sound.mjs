/** The sound of an edit, mixed sample by sample. */
import path from 'node:path';
import { loudness } from './measure.mjs';
import { FPS, RATE, ffmpeg, readSound, writeWav } from './util.mjs';

export const db = (v) => 10 ** (v / 20);
const S = RATE / FPS; // samples per picture

/** Add stereo samples to a track with a gain, fades in seconds, from sample `at`. */
function lay(track, data, at, gain, fadeIn = 0.008, fadeOut = 0.008, power = false) {
  const n = data.length / 2, a = fadeIn * RATE, b = fadeOut * RATE;
  const shape = power ? (x) => Math.sin((x * Math.PI) / 2) : (x) => x;
  for (let i = Math.max(0, -at); i < n && at + i < track.length / 2; i++) {
    const g = gain * (i < a ? shape(i / a) : 1) * (n - i < b ? shape((n - i) / b) : 1);
    track[(at + i) * 2] += data[i * 2] * g;
    track[(at + i) * 2 + 1] += data[i * 2 + 1] * g;
  }
}

/** Turns a track down while somebody speaks: down a little before the first word, up again slowly after the last. */
function duck(track, spans, depthDb, { attack = 0.3, release = 0.8, hold = 0.35 } = {}) {
  if (!spans.length || !depthDb) return;
  const merged = [];
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = merged.at(-1);
    if (last && a - attack < last[1] + hold + release * 0.6) last[1] = Math.max(last[1], b); else merged.push([a, b]);
  }
  const low = db(-Math.abs(depthDb)), ease = (x) => x * x * (3 - 2 * x), n = track.length / 2;
  for (const [a, b] of merged) {
    const t0 = a - attack, t1 = b + hold + release;
    for (let i = Math.max(0, Math.floor(t0 * RATE)); i < Math.min(n, t1 * RATE); i++) {
      const t = i / RATE;
      const k = t < a ? ease((t - t0) / attack) : t > b + hold ? 1 - ease((t - b - hold) / release) : 1;
      const g = low ** k;
      track[i * 2] *= g;
      track[i * 2 + 1] *= g;
    }
  }
}

/** Timeline → a mixed WAV at the wanted loudness. Returns what was measured. */
export async function mixSound(tl, file, tmp) {
  const total = Math.round(tl.frames * S);
  const bus = () => new Float32Array(total * 2);
  const game = bus(), music = bus(), voice = bus();
  for (const [i, k] of tl.clips.entries()) {
    if (!k.clip?.sound || k.gain === -Infinity || k.mute) continue;
    const sp = k.speed ?? 1;
    const data = await readSound(k.clip.sound, { from: k.inSec, dur: (k.frames / FPS) * sp, tempo: sp });
    const before = tl.clips[i - 1]?.over ?? 0, after = k.over ?? 0;
    lay(game, data.subarray(0, Math.round(k.frames * S) * 2), Math.round(k.start * S), db(k.gain ?? 0), before ? before / FPS : k.fadeIn ?? 0.012, after ? after / FPS : k.fadeOut ?? 0.012, true);
  }
  const spans = [];
  for (const l of tl.narration) {
    const own = await loudness(l.file); // every line as loud as the others, whoever speaks
    const level = Number.isFinite(own.lufs) && own.lufs > -60 ? -17 - own.lufs : 0;
    lay(voice, await readSound(l.file), Math.round(l.at * RATE), db(level + (l.gain ?? 0)));
    spans.push([l.at, l.at + l.dur]);
  }
  for (const m of tl.music) {
    const one = await readSound(m.file, { from: m.from ?? 0 });
    const want = Math.round(Math.min(m.dur ?? Infinity, tl.frames / FPS - m.at) * RATE);
    let bed = one;
    if (want * 2 > one.length && m.loop !== false) { // once more from the start, faded into itself
      const x = Math.min(2 * RATE, Math.floor(one.length / 8)), step = one.length / 2 - x;
      bed = new Float32Array(want * 2);
      for (let at = 0; at < want; at += step) lay(bed, one, at, 1, at ? x / RATE : 0, at + step < want ? x / RATE : 0, true);
    }
    lay(music, bed.subarray(0, want * 2), Math.round(m.at * RATE), db(m.gain ?? -9), m.fadeIn ?? 1, m.fadeOut ?? 2.5, true);
  }
  duck(music, spans, tl.duck.music);
  duck(game, spans, tl.duck.game);
  const mix = bus();
  for (let i = 0; i < mix.length; i++) mix[i] = game[i] + music[i] + voice[i];
  // the whole mix comes and goes with the picture: silent on the last sample, not cut off there
  const swell = (sec, from) => { const n = Math.min(total, Math.round((sec ?? 0) * RATE)); for (let i = 0; i < n; i++) { const g = Math.sin((i / n) * (Math.PI / 2)) ** 2, k = from ? total - 1 - i : i; mix[k * 2] *= g; mix[k * 2 + 1] *= g; } };
  swell(tl.fadeIn, false);
  swell(tl.fadeOut, true);
  const raw = path.join(tmp, 'mix.wav');
  writeWav(raw, mix);

  const before = await loudness(raw);
  if (!Number.isFinite(before.lufs) || before.lufs < -65) { writeWav(file, mix); return { before, after: before, gain: 0, silent: true }; }
  // One gain for the whole piece, then a limiter that looks between the samples; a second round corrects what the limiter took away.
  const peak = tl.peak ?? -1.5; // before AAC, which adds up to 1.3 dB of its own
  let gain = tl.loudness - before.lufs, after, limit = peak - 0.3;
  for (let round = 0; round < 5; round++) {
    await ffmpeg(['-v', 'error', '-i', raw, '-af', `volume=${gain.toFixed(3)}dB:precision=float,aresample=192000:resampler=soxr,alimiter=limit=${db(limit).toFixed(5)}:attack=4:release=60:level=0:latency=1,aresample=48000:resampler=soxr`, '-c:a', 'pcm_f32le', file]);
    after = await loudness(file);
    const miss = tl.loudness - after.lufs, over = after.truePeak - peak;
    if (Math.abs(miss) <= 0.15 && over <= 0) break;
    gain += miss;
    if (over > 0) limit -= over;
  }
  return { before, after, gain };
}
