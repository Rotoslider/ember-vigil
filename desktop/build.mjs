#!/usr/bin/env node
/**
 * Make the desktop app of EMBER VIGIL for the system this runs on.
 *
 *   npm run app            an AppImage on Linux, a DMG for each kind of Mac on macOS, a one-click installer on Windows: in desktop/out
 *   npm run app smoke      the same, and then the package is started without a window, up to the title screen (Linux)
 *   npm run app bundle     only the app's one JavaScript file in desktop/build/app, no package
 *
 * The tools (Electron, electron-builder, esbuild) have a package.json of their own in this folder and are installed at the first run:
 * playing from a clone needs none of them, and `npm install` there stays as small as it was.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const appDir = path.join(here, 'build', 'app');

const WORDS = ['smoke', 'bundle'];
const words = process.argv.slice(2).map((w) => w.replace(/^--/, ''));
const unknown = words.find((w) => !WORDS.includes(w));
if (unknown) {
  console.error(`[app] "${unknown}" is not known here. The words are: ${WORDS.join(', ')}`);
  process.exit(2);
}

function run(what, command, args, cwd) {
  console.log(`\n[app] ${what}`);
  // npm is a .cmd file on Windows, which only a shell starts.
  const done = spawnSync(command, args, { cwd, stdio: 'inherit', shell: command === 'npm' && process.platform === 'win32' });
  if (done.status !== 0) {
    console.error(`[app] stopped: ${what} did not work`);
    process.exit(done.status ?? 1);
  }
}
const mtime = (file) => (existsSync(file) ? statSync(file).mtimeMs : 0);

if (mtime(path.join(here, 'node_modules', '.package-lock.json')) < mtime(path.join(here, 'package-lock.json'))) {
  run('installing the tools that make the app (once)', 'npm', ['ci', '--no-audit', '--no-fund'], here);
}
if (!words.includes('bundle')) run('building the game', 'npm', ['run', 'build'], root);

console.log('\n[app] bundling the app and the game server into one file');
const { build } = await import('esbuild');
rmSync(appDir, { recursive: true, force: true });
mkdirSync(appDir, { recursive: true });
await build({
  entryPoints: [path.join(here, 'main.ts')],
  outfile: path.join(appDir, 'main.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['electron'],
  legalComments: 'none',
  logLevel: 'warning',
});
// The package.json of the app itself. It has no dependencies, so the package holds no node_modules.
const game = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
writeFileSync(
  path.join(appDir, 'package.json'),
  `${JSON.stringify({ name: game.name, productName: 'EMBER VIGIL', version: game.version, description: 'A 3D core-defense tower defense game', license: game.license, author: 'Ember Vigil contributors', homepage: 'https://github.com/Rotoslider/ember-vigil', private: true, type: 'module', main: 'main.mjs', desktopName: 'ember-vigil.desktop' }, null, 2)}\n`,
);
run('checking the types of the app', 'npm', ['exec', '--', 'tsc', '--noEmit', '-p', path.join(here, 'tsconfig.json')], root);
if (words.includes('bundle')) process.exit(0);

const system = { linux: '--linux', darwin: '--mac', win32: '--win' }[process.platform];
if (!system) {
  console.error(`[app] there is no package for ${process.platform}`);
  process.exit(2);
}
rmSync(path.join(here, 'out'), { recursive: true, force: true });
run('packaging', process.execPath, [path.join(here, 'node_modules', 'electron-builder', 'cli.js'), system, '--projectDir', here, '--publish', 'never'], here);

if (words.includes('smoke')) run('starting the package without a window', process.execPath, [path.join(here, 'smoke.mjs')], root);
