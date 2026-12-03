import { defineConfig } from 'vite';
import { alphaTab } from '@coderline/alphatab-vite';

export default defineConfig({
  base: './',
  plugins: [alphaTab()],
  build: {
    outDir: 'dist',
    target: 'chrome120',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
