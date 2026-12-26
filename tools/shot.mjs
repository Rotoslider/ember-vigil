#!/usr/bin/env node
/**
 * Screenshot a page of the game with real GPU rendering (headless Chrome on the local GPU; Edge where there is no Chrome).
 *
 *   node tools/shot.mjs <path-or-url> <out.png> [options]
 *
 *   <path-or-url>   e.g. "/dev/viewer.html?model=tower_sentry_mk1" (served by the Vite dev server) or a full URL
 *   --size 1920x1080      viewport (default 1920x1080)
 *   --wait 1500           extra ms to wait after window.__ready (default 800)
 *   --timeout 30000       ms to wait for window.__ready (default 30000; continues anyway and warns)
 *   --eval "js"           run JS in the page after ready (may be async; awaited) — repeatable
 *   --shots 3 --interval 1000   take N screenshots (out-1.png, out-2.png, …) spaced by interval ms
 *   --port 5173           dev server port to use/start (default 5173)
 *   --quiet               don't print console messages
 *
 * Uses a running Vite dev server on the port if there is one, otherwise starts a temporary one.
 * Prints page errors / console errors so you can catch runtime failures. Exit code 1 on page crash.
 */
import { createServer } from 'vite';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { launchBrowser } from './browser.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
if (args.length < 2) {
  console.error('usage: node tools/shot.mjs <path-or-url> <out.png> [--size WxH] [--wait ms] [--eval js] [--shots n --interval ms]');
  process.exit(2);
}
const target = args[0];
const out = args[1];
const opt = { size: '1920x1080', wait: 800, timeout: 30000, evals: [], shots: 1, interval: 1000, port: 5173, quiet: false, backend: process.env.SHOT_BACKEND || 'gl' };
for (let i = 2; i < args.length; i++) {
  const a = args[i];
  if (a === '--size') opt.size = args[++i];
  else if (a === '--wait') opt.wait = Number(args[++i]);
  else if (a === '--timeout') opt.timeout = Number(args[++i]);
  else if (a === '--eval') opt.evals.push(args[++i]);
  else if (a === '--shots') opt.shots = Number(args[++i]);
  else if (a === '--interval') opt.interval = Number(args[++i]);
  else if (a === '--port') opt.port = Number(args[++i]);
  else if (a === '--quiet') opt.quiet = true;
  else if (a === '--backend') opt.backend = args[++i];
}
const [w, h] = opt.size.split('x').map(Number);

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1' });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.setTimeout(800, () => { s.destroy(); resolve(false); });
  });
}

let server = null;
let base = '';
if (!/^https?:/.test(target)) {
  if (await portOpen(opt.port)) {
    base = `http://127.0.0.1:${opt.port}`;
  } else {
    server = await createServer({ root, logLevel: 'error', server: { port: opt.port + 100 + Math.floor(Math.random() * 800), strictPort: false, host: '127.0.0.1' } });
    await server.listen();
    base = `http://127.0.0.1:${server.config.server.port}`;
    const addr = server.httpServer?.address();
    if (addr && typeof addr === 'object') base = `http://127.0.0.1:${addr.port}`;
  }
}
const url = /^https?:/.test(target) ? target : base + (target.startsWith('/') ? target : '/' + target);

const browser = await launchBrowser({
  headless: true,
  args: [
    '--ignore-gpu-blocklist', '--enable-gpu',
    ...(opt.backend === 'vulkan' ? ['--use-angle=vulkan', '--enable-features=Vulkan'] : opt.backend === 'egl' ? ['--use-gl=angle', '--use-angle=gl-egl'] : []),
    '--autoplay-policy=no-user-gesture-required', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
  ],
});
let crashed = false;
let errors = 0;
try {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  // A DHCP renewal or interface change on the host makes Chrome abort every in-flight request
  // (ERR_NETWORK_CHANGED), even to localhost; the page then never finishes loading. Reload when that happens.
  let netChanged = 0;
  page.on('console', (m) => {
    const t = m.type();
    const text = m.text();
    if (text.includes('ERR_NETWORK_CHANGED')) { if (netChanged++ === 0) console.log('[warn] the network changed while loading'); return; }
    if (t === 'error') errors++;
    if (!opt.quiet && (t === 'error' || t === 'warning')) console.log(`[console.${t}] ${text.slice(0, 600)}`);
  });
  page.on('pageerror', (e) => { errors++; console.log(`[pageerror] ${String(e.stack || e).slice(0, 1200)}`); });
  page.on('crash', () => { crashed = true; console.log('[crash] page crashed'); });
  for (let attempt = 0; ; attempt++) {
    netChanged = 0;
    if (attempt === 0) await page.goto(url, { waitUntil: 'load', timeout: 60000 }).catch((e) => { if (!String(e).includes('ERR_NETWORK_CHANGED')) throw e; netChanged++; });
    else { console.log(`[warn] reloading (attempt ${attempt + 1})`); await page.reload({ waitUntil: 'load', timeout: 60000 }).catch(() => { netChanged++; }); }
    let ready = false;
    const deadline = Date.now() + opt.timeout;
    while (Date.now() < deadline && !(netChanged && attempt < 3)) {
      ready = await page.evaluate(() => window.__ready === true).catch(() => false);
      if (ready) break;
      await page.waitForTimeout(250);
    }
    if (ready) break;
    if (netChanged && attempt < 3) { await page.waitForTimeout(1500); continue; }
    console.log(`[warn] window.__ready not set after ${opt.timeout} ms — capturing anyway`);
    break;
  }
  for (const js of opt.evals) {
    try {
      const r = await page.evaluate(`(async () => { ${js} })()`);
      if (r !== undefined && !opt.quiet) console.log('[eval]', JSON.stringify(r)?.slice(0, 2000));
    } catch (e) { errors++; console.log(`[eval error] ${String(e).slice(0, 600)}`); }
  }
  await page.waitForTimeout(opt.wait);
  for (let i = 0; i < opt.shots; i++) {
    const file = opt.shots === 1 ? out : out.replace(/(\.\w+)$/, `-${i + 1}$1`);
    await page.screenshot({ path: file, type: file.endsWith('.jpg') ? 'jpeg' : 'png' });
    console.log(`saved ${file}`);
    if (i < opt.shots - 1) await page.waitForTimeout(opt.interval);
  }
} finally {
  await browser.close();
  if (server) await server.close();
}
console.log(errors ? `done with ${errors} error(s)` : 'done, no errors');
process.exit(crashed ? 1 : 0);
