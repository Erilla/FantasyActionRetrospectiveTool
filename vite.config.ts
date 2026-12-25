import { defineConfig } from 'vite';

export default defineConfig({
  root: 'client',
  build: {
    outDir: '../dist', emptyOutDir: true,
    // A cursor put inside the stylesheet would be refused: the page takes pictures only from its own server.
    assetsInlineLimit: (file) => file.endsWith('.png') ? false : undefined,
  },
  server: { proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } } },
});
