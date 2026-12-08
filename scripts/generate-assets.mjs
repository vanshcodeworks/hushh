// Generates the HUSHH brand assets deterministically (no external tools).
// Run: node scripts/generate-assets.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const OUT = join(process.cwd(), 'apps', 'mobile', 'assets');
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(width, height, pixel) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y, width, height);
      const o = row + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const dark = [10, 12, 14, 255];
const lime = [200, 244, 119, 255];
const teal = [45, 212, 191, 255];
const cream = [245, 245, 240, 255];
const transparent = [0, 0, 0, 0];

function lerp(a, b, t) {
  return Math.round(a + (b - a) * t);
}

/** Gradient lime (top-left) to teal (bottom-right). */
function gradientColor(x, y, w, h) {
  const t = Math.min(1, Math.max(0, (x / w + y / h) / 2));
  return [lerp(lime[0], teal[0], t), lerp(lime[1], teal[1], t), lerp(lime[2], teal[2], t), 255];
}

/**
 * The mark: five rounded voice-wave bars whose heights trace a lowercase "h"
 * (tall stem, short-medium stub, dip, tall medium arch, short end). Bars are
 * pill-capped and graded lime to teal. Safe-zone scaled so adaptive-icon
 * cropping never clips the mark.
 */
function mark(x, y, w, h, color, bg) {
  const s = Math.min(w, h);
  const inset = s * 0.22; // keep inside the adaptive safe zone
  const markW = s - inset * 2;
  const base = h * 0.72;
  const barW = markW * 0.115;
  const gap = (markW - barW * 5) / 4;
  const heights = [1.0, 0.42, 0.0, 0.72, 0.48]; // tall stem, stub, gap (h counter), arch, leg
  const markH = s * 0.56;
  const top = base - markH;
  const lx = x - inset;
  const ly = y - top;
  if (lx < 0 || ly < 0) return bg;
  const idx = Math.floor(lx / (barW + gap));
  if (idx < 0 || idx > 4) return bg;
  const bx = lx - idx * (barW + gap);
  if (bx < 0 || bx > barW) return bg;
  const bh = markH * heights[idx];
  if (ly < markH - bh) return bg;
  // pill caps
  const capR = barW / 2;
  const topY = markH - bh;
  const bottomY = markH;
  if (ly < topY + capR) {
    const dx = bx - capR;
    const dy = ly - (topY + capR);
    if (dx * dx + dy * dy > capR * capR) return bg;
  }
  if (ly > bottomY - capR) {
    const dx = bx - capR;
    const dy = ly - (bottomY - capR);
    if (dx * dx + dy * dy > capR * capR) return bg;
  }
  return color === 'gradient' ? gradientColor(x, y, w, h) : color;
}

function makeIcon(size, bg, fg) {
  return png(size, size, (x, y, w, h) => mark(x, y, w, h, fg, bg));
}

function makeSplash(w, h) {
  return png(w, h, (x, y) => {
    const size = Math.min(w, h) * 0.34;
    const ox = (w - size) / 2;
    const oy = (h - size) / 2;
    if (x >= ox && x < ox + size && y >= oy && y < oy + size) {
      return mark(x - ox, y - oy, size, size, 'gradient', dark);
    }
    return dark;
  });
}

function makeNotification(size) {
  return png(size, size, (x, y, w, h) => mark(x, y, w, h, cream, transparent));
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon.png': makeIcon(1024, dark, 'gradient'),
  'adaptive-icon.png': makeIcon(1024, dark, 'gradient'),
  'splash.png': makeSplash(1280, 1280),
  'favicon.png': makeIcon(48, dark, 'gradient'),
  'notification-icon.png': makeNotification(96),
};
for (const [name, data] of Object.entries(files)) {
  const target = join(OUT, name);
  writeFileSync(target, data);
  console.log(`generated ${name} (${data.length} bytes)`);
}
