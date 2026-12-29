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

function renderIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const radius = size * CORNER;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.min(x, size - 1 - x);
      const dy = Math.min(y, size - 1 - y);
      const inTile =
        dx < radius && dy < radius
          ? (radius - dx) ** 2 + (radius - dy) ** 2 <= radius ** 2
          : true;
      if (!inTile) continue;
      const u = (x + 0.5) / size;
      const v = (y + 0.5) / size;
      const inBar = v >= BAR_Y0 && v <= BAR_Y1 && BARS.some((bar) => u >= bar.x0 && u <= bar.x1);
      const [r, g, b] = inBar ? FG : BG;
      const i = (y * size + x) * 4;
      rgba[i] = r;
      rgba[i + 1] = g;
      rgba[i + 2] = b;
      rgba[i + 3] = 255;
    }
  }
  return encodePng(size, size, rgba);
}

const outDir = path.resolve('public/icon');
await mkdir(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  await writeFile(path.join(outDir, `${size}.png`), renderIcon(size));
  console.log(`wrote public/icon/${size}.png`);
}
