#!/usr/bin/env node
/**
 * Start EMBER VIGIL.
 *
 *   npm start          game server; hosts the build in dist/ (Vite dev instead if there is no build)
 *   npm start dev      game server + Vite dev with hot reload
 *   npm start 8900     on another port than 8787 (or EV_PORT)
 *
 * Plain words, so that the same line works in bash, the Command Prompt and PowerShell: see start-args.mjs. EV_PORT and the other
 * EV_* variables are described in server/README.md. Ctrl-C stops everything.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readArgs } from './start-args.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasBuild = existsSync(path.join(root, 'dist', 'index.html'));
const asked = readArgs(process.argv.slice(2));
if (asked.error) {
  console.error(`[start] ${asked.error}`);
  process.exit(2);
}
const { port } = asked;
const dev = asked.dev || !hasBuild;
const VITE_PORT = 5173;

let vite = null;
let stopping = false;

// tsx runs as a loader inside this one child, so signalling the child reaches the server itself.
const server = spawn(process.execPath, ['--import', 'tsx', path.join(root, 'server', 'index.ts')], {
  cwd: root,
  env: { ...process.env, ...(port ? { EV_PORT: port } : {}) },
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
const serverExit = new Promise((resolve) => server.once('exit', (code) => resolve(code ?? 1)));

async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (server.exitCode === null && server.signalCode === null) {
    // On Windows one program cannot send another a signal: kill() there ends the server at once, before it has written what it
    // counted. It stops by itself when the channel to it closes (server/index.ts), so that is how it is asked there. At Ctrl-C the
    // server has heard it from the console as well and is stopping already; asking twice does no harm.
    if (process.platform !== 'win32') server.kill('SIGTERM');
    else if (server.connected) server.disconnect();
  }
  const force = setTimeout(() => server.kill('SIGKILL'), 3000);
  await Promise.all([serverExit, vite?.close()]);
  clearTimeout(force);
  process.exit(code);
}

process.on('SIGINT', () => void stop(0));
process.on('SIGTERM', () => void stop(0));
void serverExit.then((code) => {
  if (!stopping) console.error('[start] the game server stopped');
  return stop(code);
});

server.once('message', async (msg) => {
  try {
    let url = msg.url;
    if (dev) {
      const { createServer } = await import('vite');
      vite = await createServer({
        root,
        configFile: path.join(root, 'vite.config.ts'),
        clearScreen: false,
        // Its own dependency cache: two Vite servers sharing one invalidate each other's modules.
        cacheDir: path.join(root, 'node_modules', '.vite-start'),
        // The server may be on another port than the one in vite.config.ts.
        server: { port: VITE_PORT, proxy: { '/api': { target: msg.url, changeOrigin: false, xfwd: true } } },
      });
      await vite.listen();
      if (stopping) return void vite.close();
      url = vite.resolvedUrls?.local[0] ?? `http://127.0.0.1:${VITE_PORT}/`;
      if (!asked.dev) console.log('[start] no build in dist/, using Vite dev. For the fast version: npm run build, then npm start');
    }
    console.log(`\n  EMBER VIGIL is ready:  ${url}\n`);
  } catch (err) {
    console.error('[start] could not start Vite:', err);
    await stop(1);
  }
});
