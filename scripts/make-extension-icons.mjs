// Pembuat ikon ekstensi Brave (16, 32, 48, 128 px) tanpa dependensi eksternal.
// Menggambar ulang desain yang sama dengan scripts/make-icon.mjs (kotak membulat
// #6C5CE7 + centang putih) langsung pada tiap ukuran agar tetap tajam di 16 px.
// Jalankan lewat `npm run icon:ext` atau `node scripts/make-extension-icons.mjs`.

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZES = [16, 32, 48, 128];
const ACCENT = [0x6c, 0x5c, 0xe7];
const WHITE = [0xff, 0xff, 0xff];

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

function encodePng(size, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y += 1) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lengthSquared));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

function insideRoundedRect(px, py, size) {
  const scale = size / 1024;
  const min = 64 * scale;
  const max = size - 64 * scale;
  const radius = 224 * scale;
  if (px < min || px > max || py < min || py > max) return false;
  const corners = [
    [min + radius, min + radius],
    [max - radius, min + radius],
    [min + radius, max - radius],
    [max - radius, max - radius],
  ];
  let inside = true;
  if (px < min + radius && py < min + radius) inside = Math.hypot(px - corners[0][0], py - corners[0][1]) <= radius;
  if (px > max - radius && py < min + radius) inside = Math.hypot(px - corners[1][0], py - corners[1][1]) <= radius;
  if (px < min + radius && py > max - radius) inside = Math.hypot(px - corners[2][0], py - corners[2][1]) <= radius;
  if (px > max - radius && py > max - radius) inside = Math.hypot(px - corners[3][0], py - corners[3][1]) <= radius;
  return inside;
}

function shadePoint(px, py, size) {
  const scale = size / 1024;
  const segments = [
    [300 * scale, 540 * scale, 460 * scale, 700 * scale],
    [460 * scale, 700 * scale, 740 * scale, 360 * scale],
  ];
  const stroke = Math.max(54 * scale, 1.5);
  let distance = Infinity;
  for (const [x1, y1, x2, y2] of segments) {
    distance = Math.min(distance, distanceToSegment(px, py, x1, y1, x2, y2));
  }
  const coverage = Math.max(0, Math.min(1, stroke / 2 + 0.5 - distance));
  return ACCENT.map((base, index) => base * (1 - coverage) + WHITE[index] * coverage);
}

function renderIcon(size) {
  const samples = size <= 32 ? 6 : 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let alpha = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const px = x + (sx + 0.5) / samples;
          const py = y + (sy + 0.5) / samples;
          if (!insideRoundedRect(px, py, size)) continue;
          const [cr, cg, cb] = shadePoint(px, py, size);
          r += cr;
          g += cg;
          b += cb;
          alpha += 1;
        }
      }
      const offset = (y * size + x) * 4;
      if (alpha > 0) {
        rgba[offset] = Math.round(r / alpha);
        rgba[offset + 1] = Math.round(g / alpha);
        rgba[offset + 2] = Math.round(b / alpha);
        rgba[offset + 3] = Math.round((alpha / (samples * samples)) * 255);
      }
    }
  }
  return encodePng(size, rgba);
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const outDir = join(here, '..', 'extension', 'public', 'icons');
  mkdirSync(outDir, { recursive: true });
  for (const size of SIZES) {
    const target = join(outDir, `icon-${size}.png`);
    const png = renderIcon(size);
    writeFileSync(target, png);
    console.log(`Ikon ${size}px ditulis ke ${target} (${png.length} byte)`);
  }
}

main();
