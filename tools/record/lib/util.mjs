import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(HERE, '../..');
export const VIDEOS = path.join(ROOT, 'videos');
/** Builds, saves of the recorder's own game server, rendered cards: may be deleted at any time. */
export const WORK = path.join(VIDEOS, '.work');
export const FPS = 60;
export const RATE = 48000;

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const ensure = (dir) => { mkdirSync(dir, { recursive: true }); return dir; };
export const readJson = (file, fallback) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fallback);
export const writeJson = (file, v) => writeFileSync(file, `${JSON.stringify(v, null, 2)}\n`);
export const shown = (file) => path.relative(ROOT, file) || '.';
export const sizeOf = (text) => { const m = /^(\d+)x(\d+)$/.exec(text); if (!m || m[1] % 2 || m[2] % 2) throw new Error(`a size looks like 2560x1440, with even numbers: ${text}`); return [Number(m[1]), Number(m[2])]; };

/** `--name value`, `--flag`, and what is left over. */
export function args(argv, flags = []) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { o._.push(a); continue; }
    const [k, v] = a.slice(2).split('=');
    o[k] = v ?? (flags.includes(k) ? true : argv[++i]);
  }
  return o;
}

/** Run a program to its end. Resolves with what it printed; rejects with the last lines when it fails. */
export function run(cmd, argv, { input, binary = false, onErr } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, argv, { stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
    const out = [];
    let err = '';
    p.stdout.on('data', (d) => out.push(d));
    p.stderr.on('data', (d) => { err += d; if (err.length > 4e6) err = err.slice(-2e6); onErr?.(String(d)); });
    p.on('error', reject);
    p.on('close', (code) => {
      const all = Buffer.concat(out);
      if (code === 0) resolve({ out: binary ? all : all.toString(), err });
      else reject(new Error(`${cmd} failed (${code}):\n${err.trim().split('\n').slice(-12).join('\n')}`));
    });
    if (input) { p.stdin.on('error', () => undefined); p.stdin.end(input); }
  });
}
export const ffmpeg = (argv, o) => run('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...argv.map(String)], o);
export async function probe(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video'), a = j.streams.find((s) => s.codec_type === 'audio');
  return { json: j, video: v, audio: a, width: v?.width, height: v?.height, duration: Number(j.format.duration) };
}

// ─────────────────────────────────────────────── sound as samples (32-bit float, stereo, 48 kHz)
/** WAV file from interleaved stereo floats. */
export function writeWav(file, data, rate = RATE, channels = 2) {
  const h = Buffer.alloc(44);
  const bytes = data.length * 4;
  h.write('RIFF', 0); h.writeUInt32LE(36 + bytes, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(3, 20); h.writeUInt16LE(channels, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * channels * 4, 28); h.writeUInt16LE(channels * 4, 32); h.writeUInt16LE(32, 34); h.write('data', 36); h.writeUInt32LE(bytes, 40);
  writeFileSync(file, Buffer.concat([h, Buffer.from(data.buffer, data.byteOffset, bytes)]));
}
/** Any sound file as interleaved stereo floats at 48 kHz; `tempo` changes the speed and keeps the pitch. */
export async function readSound(file, { from = 0, dur, tempo = 1 } = {}) {
  const chain = [];
  for (let t = tempo; Math.abs(t - 1) > 1e-6;) { const k = Math.min(2, Math.max(0.5, t)); chain.push(`atempo=${k}`); t /= k; }
  const { out } = await run('ffmpeg', ['-v', 'error', '-nostdin', ...(from ? ['-ss', String(from)] : []), ...(dur !== undefined ? ['-t', String(dur)] : []), '-i', file, ...(chain.length ? ['-af', chain.join(',')] : []), '-ac', '2', '-ar', String(RATE), '-f', 'f32le', '-'], { binary: true });
  const copy = new ArrayBuffer(out.length - (out.length % 8));
  Buffer.from(copy).set(out.subarray(0, copy.byteLength));
  return new Float32Array(copy);
}
