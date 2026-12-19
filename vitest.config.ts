import { defineConfig } from 'vitest/config';

// Unit test berjalan di lingkungan Node karena seluruh modul yang diuji bersifat murni
// (tanpa DOM). Modul UI tidak diuji di sini; pengujian native dilakukan secara manual.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'extension/**/*.test.ts'],
  },
});
