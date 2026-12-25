#!/usr/bin/env node
/**
 * Measures a video.
 *   node tools/record/measure.mjs pacing <file> [--from s --dur s --crop w:h:x:y]   repeated pictures, longest run, time stamps
 *   node tools/record/measure.mjs sync <file> [sound file]                          sound against picture, on a clip of scenes/sync.mjs
 *   node tools/record/measure.mjs loudness <file>                                   LUFS and true peak
 */
import { existsSync } from 'node:fs';
import { loudness, pacing, stamps, sync } from './lib/measure.mjs';
import { args } from './lib/util.mjs';

const o = args(process.argv.slice(2));
const [what, file, second] = o._;
if (!file) { console.error('usage: measure.mjs pacing|sync|loudness <file>'); process.exit(2); }
const beside = file.replace(/\.mkv$/, '.wav');
const n = (v) => (v === undefined ? undefined : Number(v));
const r = what === 'pacing' ? { ...(await pacing(file, { from: n(o.from), dur: n(o.dur), crop: o.crop })), stamps: await stamps(file) }
  : what === 'sync' ? await sync(file, second ?? (beside !== file && existsSync(beside) ? beside : file))
    : what === 'loudness' ? await loudness(file) : null;
if (!r) { console.error(`cannot measure "${what}"`); process.exit(2); }
console.log(JSON.stringify(r, null, 2));
