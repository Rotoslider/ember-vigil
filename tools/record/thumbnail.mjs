#!/usr/bin/env node
/**
 * A 1280x720 thumbnail from a moment of a clip, with a title in the lettering of the game.
 *
 *   node tools/record/thumbnail.mjs <clip or video> <out.jpg> --at 3.2 --title "Hold the *Hearth*" [--sub "…"]
 *       [--logo] [--y 0.52] [--scale 1.75] [--tone amber] [--crop x,y,zoom] [--bare] [--size 1280x720]
 *
 * Words between *stars* get the colour. --logo: the logotype instead of a title.
 */
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { cardStill, closeCards } from './lib/cards.mjs';
import { Graph, openClip } from './lib/picture.mjs';
import { FPS, VIDEOS, WORK, args, ensure, ffmpeg, shown, sizeOf } from './lib/util.mjs';

const o = args(process.argv.slice(2), ['logo', 'bare']);
const [src, dest] = o._;
if (!dest) { console.error('usage: node tools/record/thumbnail.mjs <clip> <out.jpg> --at 3.2 --title "…"'); process.exit(2); }
const size = sizeOf(o.size ?? '1280x720');
const tmp = mkdtempSync(path.join(ensure(WORK), 'thumb-'));
try {
  const clip = await openClip(src, [path.join(VIDEOS, 'clips')]);
  const [x, y, zoom] = (o.crop ?? '0.5,0.5,1').split(',').map(Number);
  const g = new Graph(), frame = path.join(tmp, 'frame.png'), at = Math.round(Number(o.at ?? clip.seconds / 2) * FPS) / FPS;
  const v = g.add(g.source(clip, { inSec: at, crop: { x, y, zoom } }, 0, 1, size), 'eq=contrast=1.06:saturation=1.12,unsharp=5:5:0.5,scale=in_color_matrix=bt709:in_range=tv,format=rgb24');
  await ffmpeg(['-v', 'error', ...g.args(v), '-frames:v', 1, frame]);
  ensure(path.dirname(path.resolve(dest)));
  // Seen the size of a stamp: large letters with a dark rim, the picture left bright.
  const [kind, words] = o.bare ? ['caption', { text: '', size: 0.0001 }] : o.logo ? ['title', { logo: 58, sub: o.sub ?? o.title, scrim: 0.45 }]
    : ['punch', { text: o.title, sub: o.sub ?? o.kicker, tone: o.tone ?? 'amber', size: Number(o.scale ?? 1.75), y: Number(o.y ?? 0.52) }];
  let q = 93;
  do { await cardStill(kind, words, size, path.resolve(dest), { background: frame, quality: q }); q -= 6; } while (statSync(dest).size > 2e6 && q > 50); // video sites take 2 MB
  console.log(`${shown(path.resolve(dest))}: ${(statSync(dest).size / 1024).toFixed(0)} KB`);
} finally { await closeCards(); rmSync(tmp, { recursive: true, force: true }); }
