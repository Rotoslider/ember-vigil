/** From clips to one picture: every piece of the timeline as an ffmpeg graph, cut on whole frames. */
import path from 'node:path';
import { existsSync } from 'node:fs';
import { cardClip } from './cards.mjs';
import { FPS, VIDEOS, probe, readJson } from './util.mjs';

export const TAGS = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];
const DRAFT = ['-c:v', 'hevc_nvenc', '-preset', 'p4', '-tune', 'lossless', '-g', '60', ...TAGS];

/** A clip by name (from videos/clips or the folders of the edit) or by path, with its sidecar. */
export async function openClip(src, dirs) {
  const tries = path.extname(src) ? [path.resolve(src), ...dirs.map((d) => path.join(d, src))] : dirs.map((d) => path.join(d, `${src}.mkv`));
  const file = tries.find((f) => existsSync(f));
  if (!file) throw new Error(`no clip called ${src} in ${dirs.map((d) => path.relative(path.dirname(VIDEOS), d)).join(', ')}`);
  const side = readJson(file.replace(/\.\w+$/, '.json'), {});
  const p = await probe(file), [a, b] = p.video.avg_frame_rate.split('/').map(Number);
  if (Math.abs(a / b - FPS) > 0.05) throw new Error(`${src} has ${(a / b).toFixed(2)} pictures a second, not ${FPS}`);
  const wav = file.replace(/\.\w+$/, '.wav');
  return { file, marks: side.marks ?? {}, W: p.width, H: p.height, seconds: side.seconds ?? p.duration, sound: existsSync(wav) ? wav : p.audio ? file : null, rgb: !/^yuv/.test(p.video.pix_fmt) };
}

/** A value that eases from key to key, as an ffmpeg expression of time `T`. */
function keyed(keys, name, fallback, T) {
  const ks = keys.map((k) => [k.t ?? 0, k[name] ?? fallback]);
  let e = String(ks.at(-1)[1]);
  for (let i = ks.length - 2; i >= 0; i--) {
    const [t0, v0] = ks[i], [t1, v1] = ks[i + 1];
    const u = `clip((${T}-${t0})/${Math.max(1e-6, t1 - t0)},0,1)`;
    e = `if(lt(${T},${t1}),${v0}+(${v1 - v0})*(${u}*${u}*(3-2*${u})),${e})`;
  }
  return e;
}

/**
 * The window that `crop` names, in pixels of the picture: { w, h, x, y }. Never of another shape than W x H, so nothing is stretched:
 * with `w` and `h` given, the short side of the window grows until it fits. Insets keep their window and shrink their box instead (insetBox).
 */
function cutOut(c, [iw, ih], [W, H]) {
  const ar = W / H, big = iw / ih > ar ? [ih * ar, ih] : [iw, iw / ar];
  let w = c.w ? c.w * iw : c.h ? c.h * ih * ar : big[0] / (c.zoom ?? 1), h = c.h ? c.h * ih : w / ar;
  if (w / h > ar) h = w / ar; else w = h * ar;
  if (w > iw * 1.01 || h > ih * 1.01) throw new Error(`the cut-out ${JSON.stringify(c)} cannot be brought to the shape ${W}x${H} inside a picture of ${iw}x${ih}: make it smaller, or show it as an inset`);
  w = Math.min(iw, Math.round(w)); h = Math.min(ih, Math.round(h));
  const at = (mid, whole, part) => Math.round(Math.min(whole - part, Math.max(0, mid * whole - part / 2)));
  return { w, h, x: at(c.x ?? 0.5, iw, w), y: at(c.y ?? 0.5, ih, h) };
}

/** Where an inset goes, in whole even pixels: [x, y, w, h]. A cut-out with `w` and `h` is shown whole, so its box shrinks around the middle to its shape. */
export function insetBox(l, [iw, ih], [W, H], rim) {
  const even = (v) => Math.round(v / 2) * 2;
  let [x, y, w, h] = l.box.map((q, i) => q * (i % 2 ? H : W));
  const c = Array.isArray(l.crop) ? l.crop[0] : l.crop;
  if (c?.w && c?.h) {
    const ar = (c.w * iw) / (c.h * ih), room = [w - 2 * rim, h - 2 * rim];
    const nw = Math.min(room[0], room[1] * ar) + 2 * rim, nh = Math.min(room[1], room[0] / ar) + 2 * rim;
    x += (w - nw) / 2; y += (h - nh) / 2; w = nw; h = nh;
  }
  return [x, y, w, h].map(even);
}

/**
 * Cut a window out of a picture of iw x ih and fill W x H. crop: { x, y, zoom } with x, y the middle (0…1); zoom 1 is the largest
 * window of the right shape; or { x, y, w, h } as shares of the picture. A list of such keys with t (seconds of the clip) moves the window, finer than a pixel.
 */
export function frameTo(crop, fit, [iw, ih], [W, H], offset) {
  const ar = W / H;
  const big = iw / ih > ar ? [ih * ar, ih] : [iw, iw / ar];
  const scale = `scale=${W}:${H}:flags=lanczos+accurate_rnd+full_chroma_int`;
  if (Array.isArray(crop) && crop.length > 1) {
    if (crop.some((k) => k.w || k.h)) throw new Error('a moving crop takes x, y and zoom, not w and h');
    const T = `(on/${FPS}+${offset.toFixed(5)})`;
    const zoom = `(${keyed(crop, 'zoom', 1, T)})`, x = `(${keyed(crop, 'x', 0.5, T)})`, y = `(${keyed(crop, 'y', 0.5, T)})`;
    const w = `(${big[0]}/${zoom})`, h = `(${big[1]}/${zoom})`;
    const left = `clip(${x}*${iw}-${w}/2,0,${iw}-${w})`, top = `clip(${y}*${ih}-${h}/2,0,${ih}-${h})`;
    return `format=yuv444p,perspective=x0='${left}':y0='${top}':x1='${left}+${w}':y1='${top}':x2='${left}':y2='${top}+${h}':x3='${left}+${w}':y3='${top}+${h}':interpolation=cubic:sense=source:eval=frame,${scale}`;
  }
  const c = Array.isArray(crop) ? crop[0] : crop;
  if (!c && fit === 'contain') return `scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=0x030509`;
  if (!c && fit === 'blur') return `split[a][b];[a]format=yuv444p,scale=${W}:${H}:force_original_aspect_ratio=increase:flags=bilinear,crop=${W}:${H},scale=${Math.round(W / 16) * 2}:${Math.round(H / 16) * 2}:flags=area,gblur=sigma=${Math.round(W / 260)}:steps=4,scale=${W}:${H}:flags=bicubic,eq=brightness=-0.1:saturation=0.9[bg];[b]scale=${W}:${H}:force_original_aspect_ratio=decrease:force_divisible_by=2:flags=lanczos[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  if (!c && Math.abs(iw / ih - ar) < 0.002) return iw === W && ih === H ? 'null' : scale;
  const o = cutOut(c ?? {}, [iw, ih], [W, H]);
  return `format=yuv444p,crop=${o.w}:${o.h}:${o.x}:${o.y}:exact=1,${scale}`;
}

/** Collects the inputs and the filter chains of one ffmpeg call. */
export class Graph {
  inputs = [];
  chains = [];
  n = 0;
  input(...argv) { this.inputs.push(...argv); return this.count = (this.count ?? -1) + 1; }
  label() { return `v${this.n++}`; }
  add(from, filter) { const out = this.label(); this.chains.push(`${from}${filter}[${out}]`); return `[${out}]`; }

  /** Frames a…b of one source at its speed, filled into W x H. */
  source(c, s, a, b, [W, H]) {
    const sp = s.speed ?? 1, n = b - a;
    const from = (s.inSec ?? 0) + (a * sp) / FPS;
    // Decoded by the processor: the graphics card's decoder once gave 36 green pictures after a jump, without an error (NOTES.md). EV_HWACCEL=auto is quicker.
    const i = this.input('-hwaccel', process.env.EV_HWACCEL ?? 'none', '-ss', Math.max(0, from - 0.004).toFixed(4), '-t', ((n * sp) / FPS + 0.3).toFixed(4), '-i', c.file);
    const steady = [`setpts=N/(${FPS}*TB)`];
    if (sp !== 1) {
      if (s.blend !== false && sp >= 3 && Number.isInteger(sp)) steady.push(`tmix=frames=${sp}`); // a fast-forward that smears instead of flickering
      steady.push(`setpts=PTS/${sp}`, `fps=${FPS}:start_time=0`);
    }
    if (c.rgb) steady.push('scale=out_color_matrix=bt709:out_range=tv,format=yuv444p');
    return this.add(`[${i}:v]`, `${steady.join(',')},tpad=stop_mode=clone:stop=30,trim=end_frame=${n},setpts=N/(${FPS}*TB),${frameTo(s.crop, s.fit, [c.W, c.H], [W, H], a / FPS)},setsar=1,format=yuv420p`);
  }
  /** Lay a transparent film on top, from frame `at` on. */
  card(under, file, at) {
    const i = this.input('-i', file);
    const top = this.add(`[${i}:v]`, `scale=out_color_matrix=bt709:out_range=tv,format=yuva444p,setpts=PTS-STARTPTS+${(at / FPS).toFixed(6)}/TB`);
    return this.add(`${under}${top}`, 'overlay=0:0:eof_action=pass:format=yuv420');
  }
  args(out) { return [...this.inputs, '-filter_complex', this.chains.join(';'), '-map', out]; }
}

/** Frames a…b of clip `k` of the timeline with everything that belongs to it: insets, comparison, card. */
export async function drawClip(g, k, a, b, size) {
  const [W, H] = size;
  let v;
  if (k.card) {
    const film = await cardClip(k.card, { ...k.o, solid: k.o.solid ?? true }, k.frames / FPS, size);
    const i = g.input('-f', 'lavfi', '-i', `color=c=0x030509:s=${W}x${H}:r=${FPS}:d=${(k.frames / FPS).toFixed(5)}`);
    const base = g.add(`[${i}:v]`, 'format=yuv420p');
    v = g.card(base, film, 0);
    return a === 0 && b === k.frames ? v : g.add(v, `trim=start_frame=${a}:end_frame=${b},setpts=PTS-STARTPTS`);
  }
  v = g.source(k.clip, k, a, b, size);
  if (k.split) {
    const at = k.split.at ?? 0.5, x = Math.round((W * at) / 2) * 2, line = Math.max(2, Math.round(H / 360) * 2);
    const right = g.source(k.split.clip, { ...k.split, crop: k.split.crop ?? k.crop, fit: k.split.fit ?? k.fit, speed: k.split.speed ?? k.speed }, a, b, size);
    const cut = g.add(right, `crop=${W - x}:${H}:${x}:0`);
    v = g.add(`${v}${cut}`, `overlay=${x}:0:format=yuv420,drawbox=x=${x - line / 2}:y=0:w=${line}:h=ih:color=0xffb43c:t=fill`);
  }
  for (const l of k.layers ?? []) {
    // box: left, top, width, height as shares of the picture
    const from = Math.round((l.from ?? 0) * FPS), to = Math.min(k.frames, l.to === undefined ? k.frames : Math.round(l.to * FPS));
    const f0 = Math.max(a, from), f1 = Math.min(b, to);
    if (f1 <= f0) continue;
    const rim = l.border === false ? 0 : Math.max(2, Math.round(Math.min(W, H) / 540) * 2);
    const [x, y, w, h] = insetBox(l, [l.clip.W, l.clip.H], size, rim);
    const pic = g.source(l.clip, l, f0 - from, f1 - from, [w - 2 * rim, h - 2 * rim]);
    const fade = l.fade ?? 0.25; // 0: there from its first picture to its last, for insets that stand beside the clip and not on it
    const lit = g.add(pic, `pad=${w}:${h}:${rim}:${rim}:color=0x52dcff,format=yuva420p${fade && f0 === from ? `,fade=in:st=0:d=${fade}:alpha=1` : ''}${fade && f1 === to ? `,fade=out:st=${((f1 - f0) / FPS - fade).toFixed(3)}:d=${fade}:alpha=1` : ''},setpts=PTS+${((f0 - a) / FPS).toFixed(6)}/TB`);
    v = g.add(`${v}${lit}`, `overlay=${x}:${y}:eof_action=pass:format=yuv420`);
  }
  return v;
}
export const draft = (g, out, file) => [...g.args(out), '-an', '-r', String(FPS), ...DRAFT, file];
