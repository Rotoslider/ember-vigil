import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');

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
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
    // The dev server serves the repository root. Saves, saved API keys (data/services.json) and the owner's
    // addresses (config/ai.local.json) are the game server's business and never a web page's. The first four are Vite's defaults.
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', `${root}/data/**`, `${root}/config/**`] },
    // `data` is the game server's cache at the repository root; a bare '**/data/**' would also hide src/data from the watcher.
    watch: { ignored: ['**/.tools/**', `${root}/data/**`, '**/assets/previews/**', '**/assets/blender/**', '**/docs/**', '**/*.md'] },
    // EV_NO_HMR=1: files are still watched (a fresh page load gets current code) but open pages are never
    // reloaded under you. For automated captures while many files are being edited.
    ...(process.env.EV_NO_HMR ? { hmr: false } : {}),
  },
  optimizeDeps: { include: ['three', 'preact', 'preact/hooks', '@preact/signals'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: true },
}));
