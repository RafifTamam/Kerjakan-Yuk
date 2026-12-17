// Skrip pembuat ikon aplikasi.
//
// Menghasilkan app-icon.png (1024x1024) tanpa dependensi eksternal: PNG ditulis
// manual memakai modul zlib bawaan Node (deflate + CRC32). Desain: kotak membulat
// berwarna aksen (#6C5CE7) dengan tanda centang putih sederhana.
//
// Jalankan lewat `npm run icon`, yang juga memanggil `tauri icon` untuk membuat
// seluruh varian ikon (.ico, ukuran PNG lain) yang dibutuhkan Tauri.

import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const SIZE = 1024;
const RADIUS = 224; // radius sudut kotak membulat
const ACCENT = [0x6c, 0x5c, 0xe7];
const WHITE = [0xff, 0xff, 0xff];

/** CRC32 sesuai spesifikasi PNG. */
function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

/** Jarak titik ke segmen garis. */
function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Apakah piksel berada di dalam kotak membulat. */
function insideRoundedRect(px, py) {
  const minX = 64;
  const maxX = SIZE - 64;
  const minY = 64;
  const maxY = SIZE - 64;
  if (px < minX || px > maxX || py < minY || py > maxY) return false;
  const corners = [
    [minX + RADIUS, minY + RADIUS],
    [maxX - RADIUS, minY + RADIUS],
    [minX + RADIUS, maxY - RADIUS],
    [maxX - RADIUS, maxY - RADIUS],
  ];
  let inside = true;
  if (px < minX + RADIUS && py < minY + RADIUS) inside = Math.hypot(px - corners[0][0], py - corners[0][1]) <= RADIUS;
  if (px > maxX - RADIUS && py < minY + RADIUS) inside = Math.hypot(px - corners[1][0], py - corners[1][1]) <= RADIUS;
  if (px < minX + RADIUS && py > maxY - RADIUS) inside = Math.hypot(px - corners[2][0], py - corners[2][1]) <= RADIUS;
  if (px > maxX - RADIUS && py > maxY - RADIUS) inside = Math.hypot(px - corners[3][0], py - corners[3][1]) <= RADIUS;
  return inside;
}

function buildPixels() {
  const raw = Buffer.alloc(SIZE * (SIZE * 4 + 1)); // 1 byte filter per baris
  // Telapak centang putih: dua segmen garis tebal.
  const segments = [
    [300, 540, 460, 700],
    [460, 700, 740, 360],
  ];
  const stroke = 54;
  for (let y = 0; y < SIZE; y += 1) {
    const rowStart = y * (SIZE * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < SIZE; x += 1) {
      const offset = rowStart + 1 + x * 4;
      const inside = insideRoundedRect(x, y);
      let distance = Infinity;
      for (const [x1, y1, x2, y2] of segments) {
        distance = Math.min(distance, distanceToSegment(x, y, x1, y1, x2, y2));
      }
      const checkCoverage = Math.max(0, Math.min(1, stroke / 2 + 0.5 - distance));
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      if (inside) {
        const accentMix = checkCoverage;
        r = Math.round(ACCENT[0] * (1 - accentMix) + WHITE[0] * accentMix);
        g = Math.round(ACCENT[1] * (1 - accentMix) + WHITE[1] * accentMix);
        b = Math.round(ACCENT[2] * (1 - accentMix) + WHITE[2] * accentMix);
        a = 255;
      }
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  return raw;
}

function main() {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // kedalaman bit
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const png = Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(buildPixels(), { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  const here = dirname(fileURLToPath(import.meta.url));
  const target = join(here, '..', 'app-icon.png');
  writeFileSync(target, png);
  console.log(`Ikon ditulis ke ${target} (${png.length} byte)`);
}

main();
