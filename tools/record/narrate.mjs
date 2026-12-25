#!/usr/bin/env node
/**
 * Turns a script into spoken lines, through the game server's voice service.
 *
 *   node tools/record/narrate.mjs <script.json> [--url http://127.0.0.1:8811] [--jobs 1]
 *
 * The script: { "lines": [{ "id": "intro", "speaker": "vesta", "text": "…", "cue": "calm" }, …] }, or just the list.
 * speaker is vesta, rook, atlas, cantor or system. Writes videos/narration/<script>/<id>.wav (silence at the ends cut off, 48 kHz) and
 * lines.json with the measured length of each. A line that has not changed is not asked for again. Without --url the
 * recorder starts a game server of its own.
 */
import { createHash } from 'node:crypto';
import { existsSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { startGame } from './lib/stage.mjs';
import { RATE, VIDEOS, args, ensure, readJson, readSound, shown, writeJson, writeWav } from './lib/util.mjs';

const o = args(process.argv.slice(2));
if (!o._[0]) { console.error('usage: node tools/record/narrate.mjs <script.json> [--url http://127.0.0.1:8811]'); process.exit(2); }
const script = readJson(path.resolve(o._[0]));
if (!script) throw new Error(`no such file: ${o._[0]}`);
const lines = script.lines ?? script;
const name = path.basename(o._[0]).replace(/\.\w+$/, '');
const dir = ensure(path.join(VIDEOS, 'narration', name));
const listFile = path.join(dir, 'lines.json');
const known = readJson(listFile, { lines: [] }).lines;
const ids = new Set();
for (const l of lines) {
  if (!/^[\w-]+$/.test(l.id ?? '')) throw new Error(`a line needs an id of letters, digits and dashes: ${JSON.stringify(l)}`);
  if (ids.has(l.id)) throw new Error(`two lines are called ${l.id}`);
  ids.add(l.id);
}
const keyOf = (l) => createHash('sha1').update([l.speaker ?? 'vesta', l.cue ?? '', l.text].join('|')).digest('hex').slice(0, 16);
const todo = lines.filter((l) => !existsSync(path.join(dir, `${l.id}.wav`)) || known.find((k) => k.id === l.id)?.key !== keyOf(l));

/** Cut silence off the ends, leave a little air, and take out clicks at the cuts. */
function trim(s) {
  const n = s.length / 2, loud = (i) => Math.abs(s[i * 2]) > 0.004 || Math.abs(s[i * 2 + 1]) > 0.004;
  let a = 0, b = n - 1;
  while (a < n && !loud(a)) a++;
  while (b > a && !loud(b)) b--;
  if (a >= b) throw new Error('the voice service sent silence');
  a = Math.max(0, a - 0.03 * RATE); b = Math.min(n, b + 0.12 * RATE);
  const out = s.slice(Math.floor(a) * 2, Math.floor(b) * 2), f = 0.008 * RATE, m = out.length / 2;
  for (let i = 0; i < f; i++) for (const c of [0, 1]) { out[i * 2 + c] *= i / f; out[(m - 1 - i) * 2 + c] *= i / f; }
  return out;
}

const server = todo.length && !o.url ? await startGame({ ai: 'voices', build: false, fresh: false }) : null;
const base = o.url ?? server?.url;
const done = new Map(known.map((k) => [k.id, k]));
let bad = 0;
try {
  const queue = [...todo];
  await Promise.all(Array.from({ length: Number(o.jobs ?? 1) }, async () => {
    for (let l; (l = queue.shift());) {
      const speaker = l.speaker ?? 'vesta', raw = path.join(dir, `.${l.id}.raw`);
      try {
        const r = await fetch(new URL('/api/tts', base), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: l.text, speaker, ...(l.cue ? { cue: l.cue } : {}) }) });
        if (!r.ok) throw new Error(`the server answered ${r.status}`); // its words may name the owner's machines
        writeFileSync(raw, Buffer.from(await r.arrayBuffer()));
        const s = trim(await readSound(raw));
        writeWav(path.join(dir, `${l.id}.wav`), s);
        done.set(l.id, { id: l.id, key: keyOf(l), speaker, text: l.text, ...(l.cue ? { cue: l.cue } : {}), file: `${l.id}.wav`, seconds: Math.round((s.length / 2 / RATE) * 1000) / 1000 });
        console.log(`  ${l.id}: ${(s.length / 2 / RATE).toFixed(2)} s`);
      } catch (e) { bad++; console.error(`  ${l.id}: ${e.message}`); } finally { if (existsSync(raw)) unlinkSync(raw); }
    }
  }));
} finally { await server?.close(); }
const list = lines.map((l) => done.get(l.id)).filter(Boolean);
writeJson(listFile, { script: name, seconds: Math.round(list.reduce((n, l) => n + l.seconds, 0) * 100) / 100, lines: list });
console.log(`${list.length} of ${lines.length} lines, ${todo.length - bad} new → ${shown(dir)}`);
process.exit(bad ? 1 : 0);
