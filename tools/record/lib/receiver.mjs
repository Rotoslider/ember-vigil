/** Takes frames and sound from the page over a local port, puts them in order and hands them to ffmpeg. */
import { spawn } from 'node:child_process';
import { closeSync, existsSync, openSync, read, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { promisify } from 'node:util';
import { once } from 'node:events';
import { FPS, RATE, writeWav } from './util.mjs';

const readAt = promisify(read);
const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
/** Intermediates. `high`: constant quality 6, visually the same and small enough for long takes; `lossless`: every bit. */
export const KEEP = {
  high: ['-c:v', 'hevc_nvenc', '-preset', 'p4', '-rc', 'constqp', '-qp', '6', '-bf', '0', '-g', '60'],
  lossless: ['-c:v', 'hevc_nvenc', '-preset', 'p4', '-tune', 'lossless', '-g', '60'],
  /** RGB as drawn (canvas grabs): no colour conversion before the final encode. */
  rgb: ['-c:v', 'libx264rgb', '-preset', 'ultrafast', '-qp', '0', '-g', '60'],
};

class Take {
  constructor(file, { W, H, keep, rgba }) {
    this.wants = 0;
    this.bytes = rgba ? W * H * 4 : (W * H * 3) / 2;
    this.error = null;
    this.queued = 0;
    this.waiting = new Map();
    this.written = 0;
    this.repeats = [];
    /** Frame-exact: pictures that are, byte for byte, the one before. */
    this.same = [];
    this.before = null;
    this.audio = [];
    this.err = '';
    const input = rgba ? ['-pix_fmt', 'rgba'] : ['-pix_fmt', 'yuv420p', ...TAGS];
    this.ff = spawn('ffmpeg', ['-hide_banner', '-v', 'error', '-y', '-f', 'rawvideo', '-s', `${W}x${H}`, '-framerate', String(FPS), ...input, '-i', '-',
      ...(rgba ? ['-vf', 'vflip,format=bgr0'] : []), ...(rgba ? KEEP.rgb : KEEP[keep]), ...(rgba ? [] : TAGS), '-fps_mode', 'passthrough', file], { stdio: ['pipe', 'inherit', 'pipe'] });
    this.ff.stderr.on('data', (d) => { this.err += d; });
    this.ff.stdin.on('error', () => undefined);
    this.closed = once(this.ff, 'close');
    this.chain = Promise.resolve();
  }
  put(buf) {
    // One after the other, and no faster than ffmpeg takes them.
    this.queued++;
    return (this.chain = this.chain.then(async () => {
      this.queued--;
      if (this.ff.exitCode !== null) throw new Error(`ffmpeg stopped: ${this.err}`);
      this.written++;
      if (!this.ff.stdin.write(buf)) await Promise.race([once(this.ff.stdin, 'drain'), this.closed]);
    }));
  }
  /** Frame-exact: every index exactly once, in any order. */
  async frame(i, buf) {
    if (i < this.wants || this.waiting.has(i)) return; // asked again after a lost answer
    this.waiting.set(i, buf);
    let last = this.chain;
    while (this.waiting.has(this.wants)) { last = this.put(this.compare(this.wants, this.waiting.get(this.wants))); this.waiting.delete(this.wants++); }
    await last;
  }
  compare(i, buf) { if (this.before?.equals(buf)) this.same.push(i); return (this.before = buf); }
  /** Live: `t` is the time the browser gave this frame. Frames go where they belong on a 60 Hz grid; holes show the frame before. */
  async live(c, t, buf) {
    if (c < this.wants || this.waiting.has(c)) return;
    this.waiting.set(c, [t, buf]);
    let last = this.chain;
    while (this.waiting.has(this.wants)) { const [at, b] = this.waiting.get(this.wants); this.waiting.delete(this.wants++); last = this.place(at, b); }
    await last;
  }
  place(t, buf) {
    if (this.t0 === undefined) { this.t0 = t; this.slot = -1; this.times = []; this.late = 0; }
    this.times.push(t);
    const slot = Math.round(((t - this.t0) * FPS) / 1000);
    if (slot <= this.slot) { this.late++; this.last = buf; return this.chain; }
    for (let s = this.slot + 1; s < slot; s++) { this.repeats.push(s); void this.put(this.last); }
    this.slot = slot;
    this.last = buf;
    return this.put(buf);
  }
  async close() {
    await this.chain;
    if (this.error) throw this.error;
    if (this.waiting.size) throw new Error(`frame ${this.wants} is missing (${this.waiting.size} later ones arrived)`);
    await this.chain;
    this.ff.stdin.end();
    const [code] = await this.closed;
    if (code !== 0) throw new Error(`ffmpeg failed: ${this.err.trim().split('\n').slice(-4).join(' ')}`);
  }
  /** The sound from sample `from` on, `samples` long, as a WAV file. */
  wav(file, from, samples, rate = RATE) {
    const out = new Float32Array(samples * 2);
    let last = 0;
    for (const { at, data } of this.audio) {
      const start = at - from, n = data.length / 2;
      const a = Math.max(0, -start), b = Math.min(n, samples - start);
      if (b > a) { out.set(data.subarray(a * 2, b * 2), (start + a) * 2); last = Math.max(last, start + b); }
    }
    writeWav(file, out, rate);
    let peak = 0;
    for (const v of out) peak = Math.max(peak, Math.abs(v));
    return { peak, missing: Math.max(0, samples - last) };
  }
}

/** Finds the file behind the ring of slots the page writes into (its size is all we know). */
function findRing(profile, size) {
  const top = path.join(profile, 'Default', 'File System');
  if (!existsSync(top)) return null;
  for (const f of readdirSync(top, { recursive: true, withFileTypes: true })) {
    const file = path.join(f.parentPath, f.name);
    if (f.isFile() && statSync(file).size === size) return openSync(file, 'r');
  }
  return null;
}

export async function createReceiver({ profile, W, H, slots = 12 }) {
  let take = null, ring = null;
  const bytes = W * H * 4;
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const done = (status, text = '') => { res.writeHead(status, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' }); res.end(text); };
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Private-Network': 'true' }); res.end(); return; }
    const size = Number(req.headers['content-length'] ?? 0);
    const body = Buffer.allocUnsafeSlow(size); // a buffer of its own, aligned for floats
    let n = 0;
    req.on('data', (d) => { d.copy(body, n); n += d.length; });
    req.on('end', async () => {
      try {
        if (n !== size) throw new Error(`${n} of ${size} bytes`);
        const q = (k) => Number(u.searchParams.get(k));
        if (u.pathname === '/frame') {
          if (!take) return done(200); // after the end of the clip
          ring ??= findRing(profile, bytes * slots);
          if (ring === null) throw new Error('the frames of the page were not found');
          const size = take.bytes, pic = Buffer.allocUnsafeSlow(size);
          let got = 0;
          while (got < size) { const { bytesRead } = await readAt(ring, pic, got, size - got, q('slot') * bytes + got); if (!bytesRead) throw new Error('a frame was cut short'); got += bytesRead; }
          const t = take, later = u.searchParams.has('live') ? t.live(q('c'), q('t'), pic) : t.frame(q('i'), pic);
          later.catch((e) => { t.error ??= e; });
          // The slot is free as soon as it has been read, unless ffmpeg is far behind: memory is not endless either.
          while (t.queued * size > 1.5e9 && !t.error) await new Promise((r) => setTimeout(r, 5));
          return done(t.error ? 500 : 200);
        }
        if (take && u.pathname === '/audio') take.audio.push({ at: q('at'), data: new Float32Array(body.buffer, body.byteOffset, size / 4) });
        done(200);
      } catch (e) { console.error(`[record] ${u.pathname}: ${e.message}`); done(500, e.message); }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${server.address().port}`,
    begin(file, o) { return (take = new Take(file, o)); },
    end() { const t = take; take = null; return t; },
    close: () => new Promise((r) => { if (ring !== null) closeSync(ring); server.close(r); server.closeAllConnections(); }),
  };
}
