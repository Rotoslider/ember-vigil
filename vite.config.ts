import { defineConfig } from 'vite';
import preact from '@preact/preset-vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  plugins: [preact()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    strictPort: false,
    host: '127.0.0.1',
    proxy: { '/api': { target: 'http://127.0.0.1:8787', changeOrigin: false } },
    watch: { ignored: ['**/.tools/**', '**/data/**', '**/assets/previews/**', '**/assets/blender/**', '**/docs/**', '**/*.md'] },
    // EV_NO_HMR=1: files are still watched (a fresh page load gets current code) but open pages are never
    // reloaded under you. For automated captures while many files are being edited.
    ...(process.env.EV_NO_HMR ? { hmr: false } : {}),
  },
  optimizeDeps: { include: ['three', 'preact', 'preact/hooks', '@preact/signals'] },
  build: { target: 'es2022', chunkSizeWarningLimit: 4000, sourcemap: true },
});
