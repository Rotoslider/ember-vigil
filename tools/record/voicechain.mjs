#!/usr/bin/env node
/**
 * Sends spoken lines through the game's own voice chain, so that a narrator sounds as in the game: the station's minds over comms, the Cantor many-voiced.
 *
 *   node tools/record/voicechain.mjs <script> --url http://127.0.0.1:5173
 *
 * <script> is the name of a folder in videos/narration (made by narrate.mjs). --url: a Vite dev server of the project (the chain lives on /dev/audio.html,
 * which is not part of a build). Writes videos/narration/<script>-comms/ with the same lines; `seconds` stays the length of the speech, the files are longer
 * by the ring of the room (0.8 s, the Cantor 4.5 s). Use it in an edit as narration: { script: '<script>-comms', … }.
 */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RATE, VIDEOS, args, ensure, readJson, shown, writeJson, writeWav } from './lib/util.mjs';

const o = args(process.argv.slice(2));
if (!o._[0] || !o.url) { console.error('usage: node tools/record/voicechain.mjs <script> --url http://127.0.0.1:5173'); process.exit(2); }
const from = path.join(VIDEOS, 'narration', o._[0]), to = ensure(`${from}-comms`);
const list = readJson(path.join(from, 'lines.json'));
if (!list) throw new Error(`nothing spoken yet in ${shown(from)}`);
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const page = await browser.newPage();
  await page.goto(new URL('/dev/audio.html', o.url).href);
  await page.waitForFunction(() => window.__dev?.audio?.renderVoiceOffline);
  for (const l of list.lines) {
    const out = await page.evaluate(async ([b64, speaker]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const { channels: [a, b], sampleRate } = await window.__dev.audio.renderVoiceOffline(bytes.buffer, speaker);
      const both = new Float32Array(a.length * 2);
      for (let i = 0; i < a.length; i++) { both[i * 2] = a[i]; both[i * 2 + 1] = b[i]; }
      const raw = new Uint8Array(both.buffer);
      let s = '';
      for (let i = 0; i < raw.length; i += 32768) s += String.fromCharCode(...raw.subarray(i, i + 32768));
      return { sampleRate, data: btoa(s) };
    }, [readFileSync(path.join(from, l.file)).toString('base64'), l.speaker]);
    if (out.sampleRate !== RATE) throw new Error(`the chain gave ${out.sampleRate} samples a second`);
    const raw = Buffer.from(out.data, 'base64'), copy = new ArrayBuffer(raw.length);
    Buffer.from(copy).set(raw);
    writeWav(path.join(to, l.file), new Float32Array(copy));
    console.log(`  ${l.id}: ${l.seconds.toFixed(2)} s, with its room ${(raw.length / 8 / RATE).toFixed(2)} s`);
  }
} finally { await browser.close(); }
writeJson(path.join(to, 'lines.json'), { ...list, script: `${list.script}-comms` });
console.log(`${list.lines.length} lines → ${shown(to)}`);
