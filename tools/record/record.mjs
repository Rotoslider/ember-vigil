#!/usr/bin/env node
/**
 * Films the game from a scene script, headless.
 *
 *   npm run record -- tools/record/scenes/battle.mjs [options]
 *
 *   --size 2560x1440     picture (default: what the scene says, else 2560x1440)
 *   --mode exact|live    time by hand, perfect pacing (default), or real time as it happens
 *   --out videos/clips   folder for the clips (one .mkv, .wav and .json each)
 *   --quality high|lossless
 *   --ai none|voices|full   which AI services the game may use (default: what the scene says, else voices)
 *   --seed 1             dice of the page (exact mode): the same seed gives nearly the same take
 *   --url http://…       film a game that runs already instead of building and serving one
 *   --no-build           use the last build of the recorder again
 *   --port 8811          port of the recorder's game server (or EV_PORT; EV_DATA_DIR for its saves)
 *   --set name=value     handed to the scene as options.set.name (repeat with commas)
 */
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createScene } from './lib/scene.mjs';
import { openStage, startGame } from './lib/stage.mjs';
import { VIDEOS, args, shown, sizeOf } from './lib/util.mjs';

const o = args(process.argv.slice(2), ['no-build', 'verbose']);
if (!o._.length) { console.error('usage: npm run record -- <scene.mjs> [--size WxH] [--mode exact|live] [--out dir]   (see tools/record/README.md)'); process.exit(2); }

let failed = false;
for (const file of o._) {
  const mod = await import(pathToFileURL(path.resolve(file)).href);
  const opt = mod.options ?? {};
  const name = opt.name ?? path.basename(file).replace(/\.\w+$/, '');
  const size = sizeOf(o.size ?? opt.size ?? '2560x1440'), mode = o.mode ?? opt.mode ?? 'exact';
  if (!['exact', 'live'].includes(mode)) throw new Error(`--mode is exact or live, not ${mode}`);
  const dir = path.resolve(o.out ?? path.join(VIDEOS, 'clips'));
  const server = o.url ? null : await startGame({ ai: o.ai ?? opt.ai ?? 'voices', build: !o['no-build'], ...(o.port ? { port: Number(o.port) } : {}) });
  console.log(`${name}: ${size.join('x')}, ${mode}`);
  let stage = null, scene = null;
  try {
    stage = await openStage({ base: o.url ?? server.url, size, mode, seed: Number(o.seed ?? opt.seed ?? 1), maxMinutes: opt.maxMinutes, realLatency: opt.realLatency, initScripts: opt.initScripts, verbose: o.verbose });
    scene = createScene(stage, { name, dir, keep: o.quality ?? opt.quality ?? 'high' });
    scene.set = Object.fromEntries((o.set ?? '').split(',').filter(Boolean).map((kv) => kv.split('=')));
    await mod.default(scene);
    await scene.finish();
    if (stage.problems.length) console.log(`  the page complained ${stage.problems.length} times, first: ${stage.problems[0]}`);
  } catch (e) {
    failed = true;
    console.error(`  ${name} failed at ${scene?.time.toFixed(2) ?? 0} s: ${e.stack ?? e}`);
    const shot = path.join(dir, `${name}-failed.png`);
    if (await stage?.page.screenshot({ path: shot, timeout: 30_000 }).then(() => true, () => false)) console.error(`  picture at that moment: ${shown(shot)}`);
  } finally {
    await stage?.close();
    await server?.close();
  }
}
process.exit(failed ? 1 : 0);
