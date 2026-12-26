#!/usr/bin/env node
/**
 * Cuts clips, cards, narration and music into a finished video.
 *
 *   node tools/record/edit.mjs <edit.mjs or .json> [--draft] [--gpu] [--out file.mp4] [--keep]
 *
 * --draft: fast encode at half size, to judge the cut.
 * --gpu: the last encode on the graphics card, faster (6.5 instead of 10.7 minutes for the test reel under load).
 * The format of an edit list is described in tools/record/README.md.
 * Writes the video, an .srt with the narration, and a .json with the timeline and the measurements.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { cardClip, closeCards } from './lib/cards.mjs';
import { loudness, stamps } from './lib/measure.mjs';
import { Graph, TAGS, draft, drawClip, openClip } from './lib/picture.mjs';
import { mixSound } from './lib/sound.mjs';
import { cues, srt } from './lib/srt.mjs';
import { FPS, VIDEOS, WORK, args, ensure, ffmpeg, probe, readJson, shown, sizeOf, writeJson } from './lib/util.mjs';

const o = args(process.argv.slice(2), ['draft', 'keep', 'gpu']);
if (!o._[0]) { console.error('usage: node tools/record/edit.mjs <edit.mjs|edit.json> [--draft] [--out file.mp4]'); process.exit(2); }
const listFile = path.resolve(o._[0]);
const list = listFile.endsWith('.json') ? readJson(listFile) : (await import(pathToFileURL(listFile).href)).default;
const name = list.name ?? path.basename(listFile).replace(/\.\w+$/, '');
const full = sizeOf(list.size ?? '2560x1440');
const size = o.draft ? full.map((v) => Math.round(v / 4) * 2) : full;
const dirs = [...(list.clipsIn ? [].concat(list.clipsIn).map((d) => path.resolve(d)) : []), path.join(VIDEOS, 'clips')];
const out = path.resolve(o.out ?? path.join(list.outIn ? path.resolve(list.outIn) : path.join(VIDEOS, 'finished'), `${name}${o.draft ? '-draft' : ''}.mp4`));
ensure(path.dirname(out));
const tmp = mkdtempSync(path.join(ensure(WORK), 'edit-'));
const said = (t) => console.log(`  ${t}`);

/** 3.5, 'mark', 'mark+1.5' on a clip. */
function onClip(v, clip, fallback) {
  if (v === undefined) return fallback;
  if (typeof v === 'number') return v;
  const m = /^(.*?)\s*([+-]\s*[\d.]+)?$/.exec(v), at = clip.marks[m[1]];
  if (at === undefined) throw new Error(`the clip has no mark "${m[1]}" (it has: ${Object.keys(clip.marks).join(', ') || 'none'})`);
  return at + Number((m[2] ?? '0').replace(/\s/g, ''));
}

try {
  // ───────────────────────────────────────────── the timeline, in whole pictures
  const clips = [];
  let at = 0;
  for (const [i, c] of list.clips.entries()) {
    const k = { ...c, id: c.id ?? c.src ?? `card${i}` };
    if (c.card) { k.o = { ...c }; for (const f of ['card', 'sec', 'id', 'into']) delete k.o[f]; k.frames = Math.round((c.sec ?? 4) * FPS); } else {
      k.clip = await openClip(c.src, dirs);
      const a = onClip(c.in, k.clip, k.clip.marks.in ?? 0), b = Math.min(onClip(c.out, k.clip, k.clip.marks.out ?? k.clip.seconds), k.clip.seconds);
      k.inSec = Math.round(a * FPS) / FPS;
      k.frames = Math.round(((b - k.inSec) * FPS) / (c.speed ?? 1));
      if (!(k.frames > 0)) throw new Error(`${k.id}: nothing between ${a} and ${b}`);
      for (const l of [...(c.layers ?? []), ...(c.split ? [c.split] : [])]) if (!l.src) throw new Error(`${k.id}: an inset or a comparison needs src`);
      if (c.layers) k.layers = await Promise.all(c.layers.map(async (l) => { const clip = await openClip(l.src, dirs); return { ...l, clip, inSec: l.in === 'same' ? k.inSec + (l.from ?? 0) * (c.speed ?? 1) : onClip(l.in, clip, 0) }; }));
      if (c.split) { const clip = await openClip(c.split.src, dirs); k.split = { ...c.split, clip, inSec: c.split.in === undefined ? k.inSec : onClip(c.split.in, clip, 0) }; }
    }
    k.over = c.into && i < list.clips.length - 1 ? Math.round((c.into.sec ?? 0.6) * FPS) : 0;
    k.start = at;
    at += k.frames - k.over;
    clips.push(k);
  }
  for (const [i, k] of clips.entries()) if ((clips[i - 1]?.over ?? 0) + k.over > k.frames) throw new Error(`${k.id} is shorter than its transitions`);
  const frames = at;
  const talk = [];
  /** Seconds, or 'clip', 'clip+1.5', 'clip:mark-0.2', 'line:id', 'line:id:end+0.4'. */
  function when(v) {
    if (typeof v === 'number') return v;
    const m = /^(.*?)\s*([+-]\s*[\d.]+)?$/.exec(v), plus = Number((m[2] ?? '0').replace(/\s/g, ''));
    const [a, b, c] = m[1].split(':');
    if (a === 'end') return frames / FPS + plus;
    if (a === 'line') { const l = talk.find((t) => t.id === b); if (!l) throw new Error(`no line ${b} before this`); return l.at + (c === 'end' ? l.dur : 0) + plus; }
    const k = clips.find((x) => x.id === a);
    if (!k) throw new Error(`no clip called ${a} (${clips.map((x) => x.id).join(', ')})`);
    if (b === 'end') return (k.start + k.frames) / FPS + plus;
    return k.start / FPS + (b ? (onClip(b, k.clip) - k.inSec) / (k.speed ?? 1) : 0) + plus;
  }
  const said0 = list.narration ? readJson(path.join(VIDEOS, 'narration', list.narration.script, 'lines.json')) : null;
  if (list.narration && !said0) throw new Error(`the narration ${list.narration.script} has not been spoken yet (tools/record/narrate.mjs)`);
  for (const n of list.narration?.lines ?? []) {
    const l = said0.lines.find((x) => x.id === n.id);
    if (!l) throw new Error(`the narration has no line ${n.id}`);
    const t = n.at === undefined ? (talk.length ? talk.at(-1).at + talk.at(-1).dur + (n.gap ?? 0.35) : 0) : when(n.at);
    const crowd = talk.find((x) => t < x.at + x.dur && t + l.seconds > x.at);
    if (crowd) said(`warning: the lines ${crowd.id} and ${n.id} overlap`);
    talk.push({ id: n.id, at: t, dur: l.seconds, gain: n.gain, turns: n.turns, text: l.text, speaker: l.speaker, file: path.join(VIDEOS, 'narration', list.narration.script, l.file) });
    if (t + l.seconds > frames / FPS) said(`warning: the line ${n.id} is cut off by the end of the video`);
  }
  const words = (list.captions ?? []).map(({ kind = 'caption', at: t, sec = 4, ...rest }) => ({ kind, at: Math.round(when(t) * FPS), sec, o: rest }));
  if (list.narration?.burn) for (const c of cues(talk)) words.push({ kind: 'caption', at: Math.round(c.from * FPS), sec: Math.max(0.9, c.to - c.from + 0.1), o: { text: c.text } });
  console.log(`${name}: ${(frames / FPS).toFixed(2)} s, ${size.join('x')}, ${clips.length} clips, ${words.length} captions, ${talk.length} lines`);

  // ───────────────────────────────────────────── the picture, piece by piece, without loss
  const pieces = [];
  const piece = async (g, v) => { const f = path.join(tmp, `${String(pieces.length).padStart(4, '0')}.mkv`); await ffmpeg(['-v', 'error', ...draft(g, v, f)]); pieces.push(f); };
  for (const [i, k] of clips.entries()) {
    const a = clips[i - 1]?.over ?? 0, b = k.frames - k.over;
    if (b > a) { const g = new Graph(); await piece(g, await drawClip(g, k, a, b, size)); }
    if (k.over) {
      const g = new Graph();
      const v1 = await drawClip(g, k, b, k.frames, size), v2 = await drawClip(g, clips[i + 1], 0, k.over, size);
      // the first picture of the pair is not quite the old clip any more, the last not quite the new one: no frame stands still
      await piece(g, g.add(`${g.add(v1, 'settb=AVTB')}${g.add(v2, 'settb=AVTB')}`, `xfade=transition=${k.into.type ?? 'fade'}:duration=${(k.over / FPS).toFixed(5)}:offset=0,trim=end_frame=${k.over},format=yuv420p`));
    }
    said(`${k.id} ${(k.start / FPS).toFixed(2)} s`);
  }
  const all = path.join(tmp, 'list.txt');
  writeFileSync(all, pieces.map((f) => `file '${f}'\n`).join(''));

  // ───────────────────────────────────────────── the sound
  const music = (list.music ?? []).map((m) => ({ ...m, at: when(m.at ?? 0) }));
  for (const m of music) { const c = await openClip(m.src, dirs).catch(() => null); m.file = c?.sound ?? path.resolve(m.src); if (m.until !== undefined) m.dur = when(m.until) - m.at; }
  const wav = path.join(tmp, 'sound.wav');
  const sound = await mixSound({ frames, clips, narration: talk, music, duck: { music: 13, game: 10, ...list.duck }, loudness: list.loudness ?? -14, peak: list.peak, fadeIn: list.fadeIn, fadeOut: list.fadeOutSound ?? list.fadeOut }, wav, tmp);
  said(`sound: ${sound.before.lufs} → ${sound.after.lufs} LUFS, true peak ${sound.after.truePeak} dBTP`);

  // ───────────────────────────────────────────── captions on top, and the encode for the upload
  const g = new Graph();
  const base = g.input('-f', 'concat', '-safe', '0', '-i', all);
  let v = g.add(`[${base}:v]`, `setpts=N/(${FPS}*TB)`);
  for (const w of words) v = g.card(v, await cardClip(w.kind, w.o, w.sec, size), w.at);
  v = g.add(v, `trim=end_frame=${frames}${list.fadeIn ? `,fade=in:st=0:d=${list.fadeIn}` : ''}${list.fadeOut ? `,fade=out:st=${(frames / FPS - list.fadeOut).toFixed(3)}:d=${list.fadeOut}` : ''},format=yuv420p`);
  const snd = g.input('-i', wav);
  const gpu = o.gpu ? ['-c:v', 'h264_nvenc', '-preset', 'p7', '-tune', 'hq', '-rc', 'vbr', '-cq', String((list.crf ?? 17) + 3), '-b:v', '0', '-maxrate', '120M', '-bufsize', '120M', '-spatial-aq', 1, '-temporal-aq', 1, '-rc-lookahead', 32, '-forced-idr', 1, '-strict_gop', 1] : null;
  const x264 = o.draft ? ['-preset', 'veryfast', '-crf', '23'] : ['-preset', 'slow', '-crf', String(list.crf ?? 17)];
  await ffmpeg(['-v', 'error', ...g.args(v), '-map', `${snd}:a`, '-r', FPS, ...(gpu ?? ['-c:v', 'libx264', ...x264, '-keyint_min', FPS / 2, '-sc_threshold', 0, '-x264-params', 'open-gop=0:colorprim=bt709:transfer=bt709:colormatrix=bt709:range=tv']),
    '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-g', FPS / 2, '-bf', 2, ...TAGS, '-c:a', 'aac', '-aac_pns', 0, '-b:a', '384k', '-ar', 48000, '-ac', 2, '-movflags', '+faststart', '-t', (frames / FPS).toFixed(5),
    '-map_metadata', -1, '-metadata', `title=${list.title ?? name}`, out]);

  if (talk.length) writeFileSync(out.replace(/\.mp4$/, '.srt'), srt(talk));
  const p = await probe(out), loud = await loudness(out), st = await stamps(out);
  const report = {
    file: path.basename(out), size: size.join('x'), seconds: frames / FPS, frames: st.frames, wantedFrames: frames, frameMs: [st.minMs, st.maxMs], videoMbit: Number(p.video.bit_rate) / 1e6, audioKbit: Number(p.audio.bit_rate) / 1e3,
    profile: p.video.profile, pixels: p.video.pix_fmt, colour: [p.video.color_space, p.video.color_primaries, p.video.color_transfer, p.video.color_range], loudness: loud,
    clips: clips.map((k) => ({ id: k.id, at: k.start / FPS, seconds: k.frames / FPS })), narration: talk.map(({ id, at: t, dur }) => ({ id, at: t, seconds: dur })),
  };
  writeJson(out.replace(/\.mp4$/, '.json'), report);
  said(`${shown(out)}: ${st.frames} frames, ${report.videoMbit.toFixed(1)} Mbit/s, ${loud.lufs} LUFS, true peak ${loud.truePeak} dBTP`);
  if (st.frames !== frames) throw new Error(`${st.frames} frames came out, ${frames} were wanted`);
  if (!sound.silent && (loud.truePeak > -1 || Math.abs(loud.lufs - (list.loudness ?? -14)) > 1)) said('warning: the loudness missed its mark');
} finally {
  await closeCards();
  if (!o.keep) rmSync(tmp, { recursive: true, force: true });
}
