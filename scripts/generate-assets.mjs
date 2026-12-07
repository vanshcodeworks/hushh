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

const dark = [14, 16, 21, 255];
const lime = [200, 244, 119, 255];
const cream = [245, 245, 240, 255];
const transparent = [0, 0, 0, 0];

function mark(x, y, w, h, color, bg) {
  const cx = w / 2;
  const cy = h / 2;
  const u = w * 0.34; // half-width of the H
  const v = h * 0.30; // half-height of the H
  const t = Math.max(2, w * 0.085); // stroke
  const inLeft = x >= cx - u && x <= cx - u + t;
  const inRight = x >= cx + u - t && x <= cx + u;
  const inCross = y >= cy - t / 2 && y <= cy + t / 2 && x >= cx - u && x <= cx + u;
  const inside = (inLeft || inRight) && Math.abs(y - cy) <= v;
  return inside || inCross ? color : bg;
}

function makeIcon(size, bg, fg) {
  return png(size, size, (x, y, w, h) => mark(x, y, w, h, fg, bg));
}

function makeSplash(w, h) {
  return png(w, h, (x, y) => {
    const size = Math.min(w, h) * 0.28;
    const ox = (w - size) / 2;
    const oy = (h - size) / 2;
    if (x >= ox && x < ox + size && y >= oy && y < oy + size) {
      return mark(x - ox, y - oy, size, size, lime, dark);
    }
    return dark;
  });
}

function makeNotification(size) {
  return png(size, size, (x, y, w, h) => mark(x, y, w, h, cream, transparent));
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon.png': makeIcon(1024, dark, lime),
  'adaptive-icon.png': makeIcon(1024, dark, lime),
  'splash.png': makeSplash(1280, 1280),
  'favicon.png': makeIcon(48, dark, lime),
  'notification-icon.png': makeNotification(96),
};
for (const [name, data] of Object.entries(files)) {
  const target = join(OUT, name);
  writeFileSync(target, data);
  console.log(`generated ${name} (${data.length} bytes)`);
}
