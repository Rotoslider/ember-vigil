/** Measuring finished pictures and sound: pacing, sync, loudness. */
import { ffmpeg, probe, readSound, run } from './util.mjs';

/** How many pictures repeat the one before (nothing on them moved), and how long the longest run is. Meaningful where the picture always moves. */
export async function pacing(file, { from, dur, crop, noise = 0 } = {}) {
  const cut = [...(from !== undefined ? ['-ss', from] : []), ...(dur !== undefined ? ['-t', dur] : [])];
  const area = crop ? `crop=${crop},` : '';
  // Difference of each picture to the one before; zero = a repeated frame.
  const { out } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-hwaccel', 'auto', ...cut.map(String), '-i', file, '-vf', `${area}scale=640:-2:flags=area,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`, '-f', 'null', '-']);
  const diffs = [...out.matchAll(/YAVG=([\d.]+)/g)].map((m) => Number(m[1]));
  const same = diffs.map((d) => d <= noise);
  let runLen = 0, longest = 0;
  for (const x of same) { runLen = x ? runLen + 1 : 0; longest = Math.max(longest, runLen); }
  const { err } = await ffmpeg(['-hwaccel', 'auto', ...cut, '-i', file, '-vf', `${area}mpdecimate=hi=64*12:lo=64*5:frac=0.33`, '-an', '-f', 'null', '-']);
  const kept = Number([...err.matchAll(/frame=\s*(\d+)/g)].at(-1)?.[1] ?? 0);
  return { frames: diffs.length + 1, repeated: same.filter(Boolean).length, longestRun: longest, mpdecimateDropped: diffs.length + 1 - kept };
}

/** Time stamps of the file itself: is the frame rate constant? */
export async function stamps(file) {
  const { out } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', file]);
  const t = out.trim().split('\n').map(parseFloat).filter(Number.isFinite).sort((a, b) => a - b);
  const d = t.slice(1).map((v, i) => (v - t[i]) * 1000);
  return { frames: t.length, minMs: Math.min(...d), maxMs: Math.max(...d) };
}

/** The sync card: sound minus picture in milliseconds, for every flash. Positive = the sound is late. */
export async function sync(video, audio = video) {
  const { video: v } = await probe(video);
  const [a, b] = v.avg_frame_rate.split('/').map(Number), fps = a / b;
  const { out } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-i', video, '-vf', 'crop=iw*0.3:ih*0.4:iw*0.03:ih*0.05,scale=1:1:flags=area,format=gray', '-f', 'rawvideo', '-'], { binary: true });
  const flashes = [];
  for (let i = 1; i < out.length; i++) if (out[i] > 128 && out[i - 1] <= 128) flashes.push(i / fps);
  const s = await readSound(audio);
  const beeps = [];
  for (let i = 0, quiet = 1e9; i < s.length / 2; i++) { if (Math.abs(s[i * 2]) > 0.02) { if (quiet > 4800) beeps.push(i / 48000); quiet = 0; } else quiet++; }
  const ms = flashes.map((f) => { const n = beeps.reduce((x, y) => (Math.abs(y - f) < Math.abs(x - f) ? y : x), Infinity); return (n - f) * 1000; }).filter((d) => Math.abs(d) < 400);
  const mean = ms.reduce((x, y) => x + y, 0) / ms.length;
  return { flashes: flashes.length, beeps: beeps.length, medianMs: [...ms].sort((x, y) => x - y)[ms.length >> 1], meanMs: mean, minMs: Math.min(...ms), maxMs: Math.max(...ms) };
}

export async function loudness(file) {
  const { err } = await ffmpeg(['-i', file, '-vn', '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-']);
  const n = (re) => Number(err.slice(err.lastIndexOf('Summary:')).match(re)?.[1]);
  return { lufs: n(/I:\s+(-?[\d.]+) LUFS/), range: n(/LRA:\s+(-?[\d.]+) LU/), truePeak: n(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}
