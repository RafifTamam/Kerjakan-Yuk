import { defineConfig } from 'vite';

// Konfigurasi Vite untuk Kerjakan Yuk.
// Port tetap 1420 agar cocok dengan devUrl pada src-tauri/tauri.conf.json.
export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
  build: {
    // WebView2 di Windows 11 mendukung ES2022.
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
  },
});
