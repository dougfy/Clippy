// Turns short videos into transparent sprite-sheet animations for Nib.
// Usage: node scripts/build-animations.js [dir=Sources/animations] [--every 2] [--height 256]
//        [--fps N] [--max-frames 300] [--format webp|png] [--quality 80] [--silent idle] [--out animations.js] [--debug-dir DIR]
// Each video's file name is the animation name: "idle" loops continuously, "no_no_no" plays on hover and before
// Hide/Turn off, "click" plays when Nib is clicked. Audio is kept for every clip except those in --silent.
// Requires ffmpeg/ffprobe on PATH, and cwebp (brew install webp) for the default webp format.
// The video background must be plain white or plain neutral gray.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const {
  decodePng, encodePng, removeBackground, foregroundBox, unionBox, cropAndResize, flattenOnto,
} = require("./lib/image");

const WORK_HEIGHT = 768; // frames are cut out at this height, then reduced to --height
const VIDEO_EXT = /\.(mpg|mpeg|mp4|m4v|mov|webm|avi)$/i;
const MAX_SHEET_WIDTH = 4096; // frames wrap into rows beyond this

function parseArgs(argv) {
  const opts = {
    dir: path.join(__dirname, "..", "..", "Sources", "animations"),
    every: 2, height: 256, fps: null, maxFrames: 300, format: "webp", quality: 80, silent: "idle",
    out: path.join(__dirname, "..", "animations.js"), debugDir: null,
  };
  const flags = {
    "--every": "every", "--height": "height", "--fps": "fps", "--max-frames": "maxFrames",
    "--format": "format", "--quality": "quality", "--silent": "silent", "--out": "out", "--debug-dir": "debugDir",
  };
  for (let i = 0; i < argv.length; i++) {
    const key = flags[argv[i]];
    if (key) {
      const v = argv[++i];
      opts[key] = ["out", "debugDir", "format", "silent"].includes(key) ? v : Number(v);
    } else if (!argv[i].startsWith("--")) opts.dir = argv[i];
    else throw new Error(`Unknown option ${argv[i]}`);
  }
  if (!["webp", "png"].includes(opts.format)) throw new Error("--format must be webp or png");
  for (const k of ["every", "height", "maxFrames"]) {
    if (!Number.isInteger(opts[k]) || opts[k] < 1) throw new Error(`--${k} must be a positive integer`);
  }
  return opts;
}

function sourceFps(file) {
  const out = execFileSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", file],
    { encoding: "utf8" }
  ).trim();
  const [n, d = "1"] = out.split("/").map(Number);
  return n / d || 30;
}

function extractFrames(file, every, tmp) {
  // No shell is involved, so the filter's escaped commas go to ffmpeg as written.
  const vf = `select=not(mod(n\\,${every})),scale=-2:min(ih\\,${WORK_HEIGHT})`;
  execFileSync(
    "ffmpeg",
    ["-v", "error", "-y", "-i", file, "-vf", vf, "-fps_mode", "vfr", path.join(tmp, "%04d.png")],
    { stdio: ["ignore", "inherit", "inherit"] }
  );
  return fs.readdirSync(tmp).filter((f) => f.endsWith(".png")).sort().map((f) => path.join(tmp, f));
}

function extractAudio(file, tmp) {
  const streams = execFileSync(
    "ffprobe", ["-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0", file],
    { encoding: "utf8" }
  ).trim();
  if (!streams) return null;
  const out = path.join(tmp, "audio.mp3");
  execFileSync(
    "ffmpeg", ["-v", "error", "-y", "-i", file, "-vn", "-ac", "1", "-ar", "24000", "-c:a", "libmp3lame", "-b:a", "48k", out]
  );
  return { mime: "audio/mpeg", data: fs.readFileSync(out).toString("base64") };
}

const opts = parseArgs(process.argv.slice(2));
const videos = fs.existsSync(opts.dir) ? fs.readdirSync(opts.dir).filter((f) => VIDEO_EXT.test(f)).sort() : [];
if (!videos.length) {
  console.error(`No videos found in ${opts.dir}. Put files like idle.mpg and click.mpg there.`);
  process.exit(1);
}

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "nib-anim-"));
try {
  // Pass 1: extract every Nth frame and cut out the background.
  const clips = [];
  let box = null;
  let size = null;
  for (const file of videos) {
    const name = path.basename(file, path.extname(file)).toLowerCase();
    const tmp = path.join(tmpRoot, name);
    fs.mkdirSync(tmp);
    const srcFps = sourceFps(path.join(opts.dir, file));
    const frames = extractFrames(path.join(opts.dir, file), opts.every, tmp).map((p) => {
      const img = decodePng(fs.readFileSync(p));
      if (size && (img.w !== size.w || img.h !== size.h)) {
        throw new Error(`${file}: frame size ${img.w}x${img.h} differs from other clips; use the same resolution.`);
      }
      size = { w: img.w, h: img.h };
      const bg = removeBackground(img);
      const fb = foregroundBox(bg, img.w, img.h);
      box = unionBox(box, fb);
      return { img, bg };
    });
    if (frames.length > opts.maxFrames) {
      throw new Error(`${file}: ${frames.length} frames exceeds --max-frames ${opts.maxFrames}; raise --every.`);
    }
    // Default keeps the clip's real duration: fewer frames, proportionally slower playback.
    const fps = opts.fps ?? Math.min(30, Math.max(1, srcFps / opts.every));
    const silent = opts.silent.split(",").map((s) => s.trim().toLowerCase());
    const audio = silent.includes(name) ? null : extractAudio(path.join(opts.dir, file), tmp);
    clips.push({ name, frames, fps, audio });
    console.log(`${file}: ${frames.length} frames (every ${opts.every}), ${fps.toFixed(1)} fps`);
  }
  if (!box) throw new Error("No foreground found; is the video background pure white?");

  // All frames of all animations share one crop box so Nib doesn't jump between them.
  // Frames come from different videos at the same WORK_HEIGHT, so the box is in the same units.
  const outH = opts.height;
  const outW = Math.max(1, Math.round(((box.x1 - box.x0 + 1) * outH) / (box.y1 - box.y0 + 1)));

  const result = {};
  for (const { name, frames, fps, audio } of clips) {
    const cols = Math.min(frames.length, Math.max(1, Math.floor(MAX_SHEET_WIDTH / outW)));
    const rows = Math.ceil(frames.length / cols);
    const sheetW = outW * cols;
    const sheetH = outH * rows;
    const sheet = Buffer.alloc(sheetW * sheetH * 4);
    frames.forEach(({ img, bg }, n) => {
      const px = cropAndResize(img, bg, box, outW, outH);
      const col = n % cols;
      const row = Math.floor(n / cols);
      for (let y = 0; y < outH; y++) {
        px.copy(sheet, ((row * outH + y) * sheetW + col * outW) * 4, y * outW * 4, (y + 1) * outW * 4);
      }
    });

    let data = encodePng(sheetW, sheetH, sheet);
    let mime = "image/png";
    if (opts.format === "webp") {
      const pngPath = path.join(tmpRoot, `${name}-sheet.png`);
      const webpPath = path.join(tmpRoot, `${name}-sheet.webp`);
      fs.writeFileSync(pngPath, data);
      execFileSync("cwebp", ["-quiet", "-m", "6", "-q", String(opts.quality), "-alpha_q", String(opts.quality), pngPath, "-o", webpPath]);
      data = fs.readFileSync(webpPath);
      mime = "image/webp";
    }
    result[name] = {
      frames: frames.length, cols, fps: Number(fps.toFixed(2)), width: outW, height: outH,
      mime, data: data.toString("base64"), ...(audio && { audio }),
    };
    if (opts.debugDir) {
      fs.mkdirSync(opts.debugDir, { recursive: true });
      fs.writeFileSync(path.join(opts.debugDir, `${name}.png`), encodePng(sheetW, sheetH, flattenOnto(sheet, "ff00ff")));
    }
    console.log(`  ${name}: ${frames.length} frames in ${cols}x${rows} grid, sheet ${sheetW}x${sheetH}, ${data.length} bytes ${opts.format}${audio ? `, audio ${audio.data.length} base64 chars` : ", silent"}`);
  }

  fs.writeFileSync(opts.out, `globalThis.__nibAnimations = ${JSON.stringify(result)};\n`);
  console.log(`Wrote ${opts.out}`);
} finally {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
}
