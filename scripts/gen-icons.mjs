// One-off generator for the bundled PNG toolbar/store icons (zero dependencies).
// Usage: node scripts/gen-icons.mjs
// Design: dark rounded tile with three white bars — mobile / tablet / desktop.

import { deflateSync } from 'node:zlib';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const out = Buffer.alloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Three breakpoints, left → right: mobile, tablet, desktop.
const BARS = [
  { x0: 0.21, x1: 0.29 },
  { x0: 0.37, x1: 0.51 },
  { x0: 0.59, x1: 0.79 },
];
const BAR_Y0 = 0.31;
const BAR_Y1 = 0.69;
const BG = [24, 24, 27]; // zinc-900
const FG = [250, 250, 250]; // zinc-50
const CORNER = 0.22;

const SAMPLES = 4; // per axis, for smooth corners

/** The tile fills the icon, except for a transparent margin and glow in the store size. */
function renderIcon(size, margin = 0) {
  const rgba = Buffer.alloc(size * size * 4);
  const tile = size - 2 * margin;
  const radius = tile * CORNER;
  /** Distance to the tile's rounded outline; negative inside. */
  const distance = (x, y) => {
    const dx = Math.abs(x - size / 2) - (tile / 2 - radius);
    const dy = Math.abs(y - size / 2) - (tile / 2 - radius);
    return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - radius;
  };
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let covered = 0;
      let barred = 0;
      for (let s = 0; s < SAMPLES ** 2; s++) {
        const px = x + ((s % SAMPLES) + 0.5) / SAMPLES;
        const py = y + (Math.floor(s / SAMPLES) + 0.5) / SAMPLES;
        if (distance(px, py) > 0) continue;
        covered++;
        const u = (px - margin) / tile;
        const v = (py - margin) / tile;
        if (v >= BAR_Y0 && v <= BAR_Y1 && BARS.some((bar) => u >= bar.x0 && u <= bar.x1)) barred++;
      }
      const tileAlpha = covered / SAMPLES ** 2;
      // A faint light glow keeps the dark tile visible on dark backgrounds.
      const away = Math.max(0, distance(x + 0.5, y + 0.5));
      const glow = margin > 0 ? 0.45 * Math.max(0, 1 - away / (margin / 3)) ** 2 : 0;
      const alpha = tileAlpha + glow * (1 - tileAlpha);
      const i = (y * size + x) * 4;
      for (let c = 0; c < 3; c++) {
        const tileColor = covered > 0 ? BG[c] + (FG[c] - BG[c]) * (barred / covered) : 0;
        rgba[i + c] = alpha > 0 ? Math.round((tileColor * tileAlpha + 255 * glow * (1 - tileAlpha)) / alpha) : 0;
      }
      rgba[i + 3] = Math.round(alpha * 255);
    }
  }
  return encodePng(size, size, rgba);
}

const outDir = path.resolve('public/icon');
await mkdir(outDir, { recursive: true });
// The Chrome Web Store wants 96px artwork in the 128px icon.
const STORE_MARGIN = 16;
for (const size of [16, 32, 48, 128]) {
  await writeFile(path.join(outDir, `${size}.png`), renderIcon(size, size === 128 ? STORE_MARGIN : 0));
  console.log(`wrote public/icon/${size}.png`);
}
