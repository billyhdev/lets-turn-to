import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Two renderer pages: the operator (control) window and the projector overlay.
export default defineConfig({
  root: resolve(__dirname, 'ui'),
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: true },
  build: {
    outDir: resolve(__dirname, 'dist'),
    emptyOutDir: true,
    rollupOptions: {
      input: {
        operator: resolve(__dirname, 'ui/operator/index.html'),
        output: resolve(__dirname, 'ui/output/index.html'),
      },
    },
  },
});
