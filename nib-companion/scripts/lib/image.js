// Dependency-free PNG decode/encode and white-background cutout helpers for the asset scripts.
const zlib = require("zlib");

const BG_MIN = 235; // channel value at or above which a border-connected pixel is background
const HALO_MIN = 205; // light edge pixels next to background that are also removed
const GRAY_SPREAD = 14; // max channel difference for a pixel to count as neutral gray
const GRAY_RANGE = 38; // max brightness distance from the border's median gray
const GRAY_GAP_RANGE = 26; // stricter distance for enclosed gaps, so shaded parts of the figure are kept
const GAP_MIN_Y = 0.6; // enclosed gaps are only cleared below this fraction of the frame height (the legs)

function decodePng(buf) {
  let pos = 8;
  let w, h, colorType;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString("latin1", pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === "IHDR") {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      if (data[8] !== 8 || data[12] !== 0) throw new Error("Only 8-bit non-interlaced PNG supported");
      colorType = data[9];
    } else if (type === "IDAT") idat.push(data);
    pos += 12 + len;
  }
  if (colorType !== 2 && colorType !== 6) throw new Error("Only RGB/RGBA PNG supported");
  const bpp = colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const b = y > 0 ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y > 0 ? px[(y - 1) * stride + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = px[i * bpp];
    rgba[i * 4 + 1] = px[i * bpp + 1];
    rgba[i * 4 + 2] = px[i * bpp + 2];
    rgba[i * 4 + 3] = bpp === 4 ? px[i * 4 + 3] : 255;
  }
  return { w, h, rgba };
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function encodePng(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Returns a mask (1 = background): backdrop-colored pixels connected to the border, plus a thin halo.
// A white backdrop is cut by brightness; a neutral gray one by closeness to the border's median gray.
function removeBackground({ w, h, rgba }) {
  const lum = (i) => (rgba[i * 4] + rgba[i * 4 + 1] + rgba[i * 4 + 2]) / 3;
  const minCh = (i) => Math.min(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  const spread = (i) =>
    Math.max(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]) - minCh(i);

  const border = [];
  for (let x = 0; x < w; x++) border.push(lum(x), lum((h - 1) * w + x));
  for (let y = 0; y < h; y++) border.push(lum(y * w), lum(y * w + w - 1));
  border.sort((a, b) => a - b);
  const median = border[border.length >> 1];

  const white = median >= BG_MIN;
  const isBg = white
    ? (i) => minCh(i) >= BG_MIN
    : (i) => spread(i) <= GRAY_SPREAD && Math.abs(lum(i) - median) <= GRAY_RANGE;
  const isHalo = white
    ? (i) => minCh(i) >= HALO_MIN
    : (i) => spread(i) <= GRAY_SPREAD * 1.5 && Math.abs(lum(i) - median) <= GRAY_RANGE * 1.3;

  const bg = new Uint8Array(w * h);
  const stack = [];
  const push = (x, y) => {
    const i = y * w + x;
    if (!bg[i] && isBg(i)) {
      bg[i] = 1;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y++) { push(0, y); push(w - 1, y); }
  while (stack.length) {
    const i = stack.pop();
    const x = i % w, y = (i / w) | 0;
    if (x > 0) push(x - 1, y);
    if (x < w - 1) push(x + 1, y);
    if (y > 0) push(x, y - 1);
    if (y < h - 1) push(x, y + 1);
  }

  // Gray backdrops: also clear enclosed gaps (e.g. between closed legs) that tightly match the backdrop.
  if (!white) {
    const tight = (i) => !bg[i] && spread(i) <= GRAY_SPREAD && Math.abs(lum(i) - median) <= GRAY_GAP_RANGE;
    const seen = new Uint8Array(w * h);
    const minGap = Math.max(60, w * h * 0.0002);
    for (let s = 0; s < w * h; s++) {
      if (seen[s] || !tight(s)) continue;
      const comp = [s];
      seen[s] = 1;
      for (let k = 0; k < comp.length; k++) {
        const i = comp[k];
        const x = i % w, y = (i / w) | 0;
        for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const n = ny * w + nx;
          if (!seen[n] && tight(n)) {
            seen[n] = 1;
            comp.push(n);
          }
        }
      }
      if (comp.length >= minGap && comp.reduce((sum, i) => sum + ((i / w) | 0), 0) / comp.length >= h * GAP_MIN_Y) {
        for (const i of comp) bg[i] = 1;
      }
    }
  }

  for (let pass = 0; pass < 2; pass++) {
    const next = Uint8Array.from(bg);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (bg[i] || !isHalo(i)) continue;
        if (bg[i - 1] || bg[i + 1] || bg[i - w] || bg[i + w]) next[i] = 1;
      }
    }
    bg.set(next);
  }
  return bg;
}

// Bounding box of non-background pixels, or null if everything is background.
function foregroundBox(bg, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (bg[y * w + x]) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return x1 < 0 ? null : { x0, y0, x1, y1 };
}

const unionBox = (a, b) =>
  !a ? b : !b ? a : {
    x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0),
    x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1),
  };

// Area-average downscale of `box` to outW x outH with transparent background.
function cropAndResize({ w, h, rgba }, bg, box, outW, outH) {
  const sx = (box.x1 - box.x0 + 1) / outW;
  const sy = (box.y1 - box.y0 + 1) / outH;
  const out = Buffer.alloc(outW * outH * 4);
  for (let oy = 0; oy < outH; oy++) {
    const ya = box.y0 + oy * sy, yb = box.y0 + (oy + 1) * sy;
    for (let ox = 0; ox < outW; ox++) {
      const xa = box.x0 + ox * sx, xb = box.x0 + (ox + 1) * sx;
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = Math.floor(ya); y < Math.min(Math.ceil(yb), h); y++) {
        for (let x = Math.floor(xa); x < Math.min(Math.ceil(xb), w); x++) {
          const i = y * w + x;
          n++;
          if (bg[i]) continue;
          r += rgba[i * 4]; g += rgba[i * 4 + 1]; b += rgba[i * 4 + 2]; a++;
        }
      }
      const o = (oy * outW + ox) * 4;
      if (a) {
        out[o] = Math.round(r / a);
        out[o + 1] = Math.round(g / a);
        out[o + 2] = Math.round(b / a);
        out[o + 3] = Math.round((a / n) * 255);
      }
    }
  }
  return out;
}

// Flattens RGBA onto a solid hex color (e.g. "ff00ff") so leftover background is easy to spot.
function flattenOnto(rgba, hex) {
  const [pr, pg, pb] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const out = Buffer.from(rgba);
  for (let o = 0; o < out.length; o += 4) {
    const al = out[o + 3] / 255;
    out[o] = Math.round(out[o] * al + pr * (1 - al));
    out[o + 1] = Math.round(out[o + 1] * al + pg * (1 - al));
    out[o + 2] = Math.round(out[o + 2] * al + pb * (1 - al));
    out[o + 3] = 255;
  }
  return out;
}

module.exports = {
  decodePng, encodePng, removeBackground, foregroundBox, unionBox, cropAndResize, flattenOnto,
};
