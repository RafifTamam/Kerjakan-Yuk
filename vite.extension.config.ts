import { defineConfig } from 'vite';

// Konfigurasi Vite khusus ekstensi Brave (Manifest V3).
// Hasil build ke dist-ext/ siap di-Load unpacked lewat brave://extensions.
// Konfigurasi desktop di vite.config.ts sengaja tidak diubah.
export default defineConfig({
  root: 'extension',
  publicDir: 'public',
  build: {
    outDir: '../dist-ext',
    emptyOutDir: true,
    target: 'chrome116',
    sourcemap: false,
    // Chromium 116+ mendukung modulepreload native; polyfill Vite memakai fetch
    // sehingga tidak perlu dibawa ke ekstensi dengan CSP connect-src 'none'.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        popup: 'popup.html',
        sidepanel: 'sidepanel.html',
        background: 'src/background.ts',
      },
      output: {
        entryFileNames: (chunk) =>
          chunk.name === 'background' ? 'background.js' : 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash][extname]',
      },
    },
  },
});
