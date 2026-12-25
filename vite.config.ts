/// <reference types="vitest/config" />
import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url)).replace(/[\\/]+$/, '');
/** The game server's saves and caches. Compared as text: in a pattern, a folder called "game (1)" would mean something else. */
const dataDir = `${root.replaceAll('\\', '/')}/data`;
const inData = (file: string): boolean => `${file.replaceAll('\\', '/')}/`.startsWith(`${dataDir}/`);

/** The names of the models in public/models. */
function modelNames(): string[] {
  try {
    return readdirSync(`${root}/public/models`).filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).sort();
  } catch {
    return []; // no models yet: everything uses its stand-in
  }
}

export default defineConfig(({ command }) => ({
  plugins: [preact()],
  // A build knows which models there are and never asks for others; the dev server lets the game look, because models still arrive.
  define: command === 'build' ? { __MODELS__: JSON.stringify(modelNames()) } : {},
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
    // xfwd: the game server must know for whom is asked when this server is opened to the network (server/services.ts, isAtTheMachine).
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false, xfwd: true } },
    // Pages of other programs on this computer have no business here; without this, Vite lets every localhost page read everything.
    cors: false,
    // Nobody may show the game inside another page (server/static.ts does the same for the build).
    headers: { 'Content-Security-Policy': "frame-ancestors 'self'", 'X-Frame-Options': 'SAMEORIGIN' },
    fs: {
      // Only what pages are made of. Saves, saved API keys and the owner's addresses (data/, config/, or wherever EV_DATA_DIR points) are the
      // game server's business. Never name the project folder in a pattern of `deny`: brackets in it, or a Windows path, and it matches nothing.
      allow: ['index.html', 'src', 'dev', 'public', 'node_modules', 'server/presets.ts'],
      // The first four are Vite's defaults; the others hold if somebody allows more above.
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', 'services.json', 'services.json.*', 'services.v*.json', 'ai.local.json'],
    },
    // `data` is the game server's cache at the repository root; a bare '**/data/**' would also hide src/data from the watcher.
    watch: { ignored: ['**/.tools/**', inData, '**/assets/previews/**', '**/assets/blender/**', '**/docs/**', '**/*.md'] },
    // EV_NO_HMR=1: files are still watched (a fresh page load gets current code) but open pages are never
    // reloaded under you. For automated captures while many files are being edited.
    ...(process.env.EV_NO_HMR ? { hmr: false } : {}),
  },
  optimizeDeps: { include: ['three', 'preact', 'preact/hooks', '@preact/signals'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: true },
  // For `npm test`. Limits are there to end a test that hangs, not to measure: a slow computer, or a busy one, needs many times longer than
  // a fast idle one. What is about speed is asserted with EV_PERF=1 only (docs/QA.md).
  test: { testTimeout: 180_000, hookTimeout: 180_000 },
}));
