import { readdirSync } from 'node:fs';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url)).replace(/\/$/, '');

/** `virtual:models`: the names of the models in public/models, so that the game never has to ask for one that is not there. */
function modelNames(): Plugin {
  const id = '\0virtual:models';
  return {
    name: 'model-names',
    resolveId: (source) => (source === 'virtual:models' ? id : null),
    load(source) {
      if (source !== id) return null;
      let files: string[] = [];
      try { files = readdirSync(`${root}/public/models`); } catch { /* no models yet: everything uses its stand-in */ }
      return `export default ${JSON.stringify(files.filter((f) => f.endsWith('.glb')).map((f) => f.slice(0, -4)).sort())};`;
    },
    configureServer({ watcher, moduleGraph }) {
      const forget = (file: string): void => {
        const m = file.endsWith('.glb') ? moduleGraph.getModuleById(id) : undefined;
        if (m) moduleGraph.invalidateModule(m);
      };
      watcher.on('add', forget).on('unlink', forget);
    },
  };
}

export default defineConfig({
  plugins: [preact(), modelNames()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
    // `data` is the game server's cache at the repository root; a bare '**/data/**' would also hide src/data from the watcher.
    watch: { ignored: ['**/.tools/**', `${root}/data/**`, '**/assets/previews/**', '**/assets/blender/**', '**/docs/**', '**/*.md'] },
    // EV_NO_HMR=1: files are still watched (a fresh page load gets current code) but open pages are never
    // reloaded under you. For automated captures while many files are being edited.
    ...(process.env.EV_NO_HMR ? { hmr: false } : {}),
  },
  optimizeDeps: { include: ['three', 'preact', 'preact/hooks', '@preact/signals'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: true },
});
