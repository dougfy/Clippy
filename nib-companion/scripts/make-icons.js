// Generates icons/icon{16,32,48,128}.png with Node built-ins only: node scripts/make-icons.js
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const SIZES = [16, 32, 48, 128];
const SS = 4; // supersampling per axis

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const BODY = hex("#2bb5a0");
const OUTLINE = hex("#1f8f7f");
const BELLY = hex("#7fe0d0");
const WHITE = [255, 255, 255];
const PUPIL = hex("#1d2b3a");
const ORANGE = hex("#ffb84d");

const inEllipse = (x, y, cx, cy, rx, ry) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
const inSeg = (x, y, x1, y1, x2, y2, w) =>
  Math.abs(x - x1) <= w && y >= Math.min(y1, y2) && y <= Math.max(y1, y2) && x1 === x2;

// Coordinates are in the 64x64 viewBox used by the content script mascot.
function colorAt(x, y) {
  if (inEllipse(x, y, 32, 7, 4, 4)) return ORANGE;
  if (inSeg(x, y, 32, 8, 32, 17, 1.25)) return OUTLINE;
  if (inEllipse(x, y, 25, 35, 2.4, 2.4) || inEllipse(x, y, 39, 35, 2.4, 2.4)) return PUPIL;
  if (inEllipse(x, y, 24, 34, 5, 5) || inEllipse(x, y, 40, 34, 5, 5)) return WHITE;
  if (inEllipse(x, y, 32, 42, 12, 9)) return BELLY;
  if (inEllipse(x, y, 32, 36, 21, 19)) return BODY;
  if (inEllipse(x, y, 32, 36, 23, 21)) return OUTLINE;
  if (inEllipse(x, y, 24, 56, 5, 3) || inEllipse(x, y, 40, 56, 5, 3)) return OUTLINE;
  return null;
}

function render(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let py = 0; py < size; py++) {
    raw[py * (size * 4 + 1)] = 0;
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const c = colorAt(((px + (sx + 0.5) / SS) / size) * 64, ((py + (sy + 0.5) / SS) / size) * 64);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a++; }
        }
      }
      const o = py * (size * 4 + 1) + 1 + px * 4;
      if (a) {
        raw[o] = Math.round(r / a);
        raw[o + 1] = Math.round(g / a);
        raw[o + 2] = Math.round(b / a);
        raw[o + 3] = Math.round((a / (SS * SS)) * 255);
      }
    }
  }
  return raw;
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(render(size))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const outDir = path.join(__dirname, "..", "icons");
fs.mkdirSync(outDir, { recursive: true });
for (const size of SIZES) {
  fs.writeFileSync(path.join(outDir, `icon${size}.png`), png(size));
  console.log(`icons/icon${size}.png`);
}
