/**
 * Films scenes of the "settings" video on a game server of its own (port 8844), with a build and saves that no other production shares.
 *   node tools/record/scenes/settings/film.mjs <none|voices|full> <scene.mjs> [options of record.mjs]
 *   node tools/record/scenes/settings/film.mjs build            build the game once
 *   node tools/record/scenes/settings/film.mjs <ai> serve       only the server, until it is stopped
 *   node tools/record/scenes/settings/film.mjs <ai> run <program> [arguments…]   the server while a program runs; {url} in the arguments is its address
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { register } from 'tsx/esm/api';
import { ROOT, WORK } from '../../lib/util.mjs';

register();
const { buildGame, startServer } = await import('../../../e2e/harness.mjs');
const [ai, what, ...rest] = process.argv.slice(2);
const home = path.join(WORK, 'settings'), dist = path.join(home, 'dist');
if (ai === 'build' || !existsSync(path.join(dist, 'index.html'))) { mkdirSync(home, { recursive: true }); await buildGame(dist); }
if (ai === 'build') process.exit(0);
const port = Number(process.env.EV_PORT ?? 8844), dataDir = path.join(home, port === 8844 ? `data-${ai}` : `data-${ai}-${port}`), cache = path.join(dataDir, 'cache');
// Everything but the spoken lines goes: saves, services, and the count of what was sent.
for (const f of existsSync(dataDir) ? readdirSync(dataDir) : []) if (f !== 'cache' || ai === 'none') rmSync(path.join(dataDir, f), { recursive: true, force: true });
if (!existsSync(cache)) { if (ai !== 'none') cpSync(path.join(ROOT, 'data/cache'), cache, { recursive: true }); else mkdirSync(cache, { recursive: true }); }
const server = await startServer({ dist, dataDir, port, clone: ai === 'none', llm: ai === 'full', stt: ai === 'full', tts: ai !== 'none' });
if (what === 'serve') { console.log(server.url); process.on('SIGTERM', () => void server.close().then(() => process.exit(0))); await new Promise(() => undefined); }
const argv = what === 'run' ? rest : [process.execPath, 'tools/record/record.mjs', what, '--url', server.url, '--out', 'videos/raw/settings', ...rest];
const code = await new Promise((r) => spawn(argv[0], argv.slice(1).map((a) => a.replace('{url}', server.url)), { cwd: ROOT, stdio: 'inherit', env: { ...process.env, EV_SERVER: server.url } }).on('close', r));
await server.close();
process.exit(code ?? 1);
