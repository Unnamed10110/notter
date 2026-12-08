import { defineConfig } from 'vite';
import { resolve } from 'node:path';

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: {
    outDir: 'dist-web',
    emptyOutDir: true,
    target: 'chrome110',
    cssCodeSplit: true,
    reportCompressedSize: true,
    rollupOptions: {
      input: {
        note: resolve(__dirname, 'note.html'),
        manager: resolve(__dirname, 'manager.html'),
      },
    },
  },
});
