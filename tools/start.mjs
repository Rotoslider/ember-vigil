#!/usr/bin/env node
/**
 * Start EMBER VIGIL.
 *
 *   npm start               game server; hosts the build in dist/ (Vite dev instead if there is no build)
 *   npm start -- --dev      game server + Vite dev with hot reload
 *
 * EV_PORT and the other EV_* variables are described in server/README.md. Ctrl-C stops everything.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hasBuild = existsSync(path.join(root, 'dist', 'index.html'));
const dev = process.argv.includes('--dev') || !hasBuild;
const VITE_PORT = 5173;

let vite = null;
let stopping = false;

// tsx runs as a loader inside this one child, so signalling the child reaches the server itself.
const server = spawn(process.execPath, ['--import', 'tsx', path.join(root, 'server', 'index.ts')], {
  cwd: root,
  stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
});
const serverExit = new Promise((resolve) => server.once('exit', (code) => resolve(code ?? 1)));

async function stop(code) {
  if (stopping) return;
  stopping = true;
  if (server.exitCode === null && server.signalCode === null) server.kill('SIGTERM');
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
        server: { port: VITE_PORT, proxy: { '/api': { target: msg.url, changeOrigin: false } } },
      });
      await vite.listen();
      if (stopping) return void vite.close();
      url = vite.resolvedUrls?.local[0] ?? `http://127.0.0.1:${VITE_PORT}/`;
      if (!process.argv.includes('--dev')) console.log('[start] no build in dist/, using Vite dev. For the fast version: npm run build && npm start');
    }
    console.log(`\n  EMBER VIGIL is ready:  ${url}\n`);
  } catch (err) {
    console.error('[start] could not start Vite:', err);
    await stop(1);
  }
});
