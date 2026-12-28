#!/usr/bin/env node
/**
 * Start the packaged Linux app as a player would, but without a window, and see that it reaches the title screen.
 *
 *   npm run app:smoke                    the AppImage in desktop/out
 *   npm run app:smoke path/to/AppImage   another one
 *
 * No window appears: Chromium draws into memory (its "headless" display), and the display of this desktop is taken out of what the
 * app is told. The app gets a scratch folder for everything it keeps (EV_APP_DIR), so the player's own saves are never read or
 * written. Looked at from outside, through the debugging port that every Chromium has: nothing in the app knows of this test.
 *
 * It checks that the page is the game's own on 127.0.0.1, that the title screen comes after the click on the boot screen, that the
 * data folder is in the scratch folder, and that closing the window ends the app and stops the server. Exit code 1 when one fails.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { connect } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'out');
const asked = process.argv[2];
const image = asked ? path.resolve(asked) : (existsSync(out) ? readdirSync(out) : []).filter((f) => f.endsWith('.AppImage')).map((f) => path.join(out, f)).sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0];
if (process.platform !== 'linux') {
  console.error('[smoke] this starts the Linux package; on this system there is none to start');
  process.exit(2);
}
if (!image || !existsSync(image)) {
  console.error('[smoke] no AppImage found. Make one first: npm run app');
  process.exit(2);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), 'ember-vigil-app-'));
const env = { ...process.env, EV_APP_DIR: scratch };
for (const name of ['DISPLAY', 'WAYLAND_DISPLAY', 'EV_DATA_DIR', 'EV_CREW_FILE']) delete env[name];

const began = Date.now();
const say = (text) => console.log(`[smoke] ${((Date.now() - began) / 1000).toFixed(0).padStart(3)} s  ${text}`);
say(`${path.basename(image)}, its folder: ${scratch}`);
// Its own process group, so that everything it started can be ended if a check fails.
const app = spawn(image, ['--ozone-platform=headless', '--remote-debugging-port=0', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'], { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
const exited = new Promise((resolve) => app.once('exit', (code, signal) => resolve(code ?? signal)));
app.once('error', (err) => {
  log += `${err}\n`;
});
for (const stream of [app.stdout, app.stderr]) stream.on('data', (chunk) => (log += chunk));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, test, timeoutMs = 120_000) {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const value = await test().catch(() => undefined);
    if (value) return value;
    if (app.exitCode !== null) throw new Error(`the app ended before ${what}`);
    if (Date.now() > end) throw new Error(`waited ${timeoutMs / 1000} s for ${what}`);
    await sleep(250);
  }
}
const answers = (port) =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => { socket.destroy(); resolve(true); });
    socket.once('error', () => resolve(false));
  });

let failed = '';
let browser;
try {
  const debug = await until('its debugging port', async () => /DevTools listening on (ws:\/\/\S+)/.exec(log)?.[1], 60_000);
  browser = await chromium.connectOverCDP(debug);
  const page = await until('its window', async () => browser.contexts().flatMap((c) => c.pages()).find((p) => p.url().startsWith('http')));
  const address = new URL(page.url());
  if (address.hostname !== '127.0.0.1') throw new Error(`the page is at ${address.origin}, not on 127.0.0.1`);
  say(`the window shows ${address.origin}`);

  // Without a screen the window is one pixel wide: give the page a size, as a screen would.
  await page.setViewportSize({ width: 960, height: 540 });
  await until('the game to be ready', () => page.evaluate(() => window.__app !== undefined && window.__ready === true), 300_000); // drawn by the processor, where there is no screen
  say('the game is ready');
  const graphics = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    return gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : 'no WebGL';
  });
  say(`drawn by: ${graphics}`);
  await page.mouse.click(480, 270); // the boot screen goes on at any click
  await until('the title screen', () => page.evaluate(() => window.__app.state.screen.peek() === 'title'));
  say('the title screen is reached');

  if (!existsSync(path.join(scratch, 'data'))) throw new Error(`the server's data is not in ${scratch}`);
  if (!existsSync(path.join(scratch, 'config', 'crew.example.json'))) throw new Error('the example crew file was not put into the config folder');

  // Closing the window is how a player ends the game.
  await page.evaluate(() => window.close()).catch(() => undefined);
  const code = await Promise.race([exited, sleep(15_000).then(() => 'still running')]);
  if (code !== 0) throw new Error(`after the window closed the app ended with: ${code}`);
  if (await answers(Number(address.port))) throw new Error(`the game server still answers on port ${address.port}`);
  say('the window closed, the app ended and the server stopped');
} catch (err) {
  failed = String(err?.message ?? err);
} finally {
  await browser?.close().catch(() => undefined);
  if (app.exitCode === null && app.signalCode === null) {
    try {
      process.kill(-app.pid, 'SIGTERM');
    } catch {
      /* gone already */
    }
    await Promise.race([exited, sleep(5000)]);
  }
}

if (failed) {
  console.error(`[smoke] FAILED: ${failed}\n[smoke] what the app said:\n${log.trim() || '(nothing)'}\n[smoke] its folder is kept: ${scratch}`);
  process.exit(1);
}
rmSync(scratch, { recursive: true, force: true });
say('passed');
