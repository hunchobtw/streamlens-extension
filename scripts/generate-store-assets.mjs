#!/usr/bin/env node
/**
 * Generate the 5 store-ready visual assets for StreamLens (Firefox AMO, Microsoft Edge Add-ons, Chrome Web Store):
 *   1. store-assets/screenshot-1-hls-inspector.png   (1280x800, 24-bit RGB PNG, no alpha)
 *   2. store-assets/screenshot-2-codecs-bitrate.png  (1280x800, 24-bit RGB PNG, no alpha)
 *   3. store-assets/screenshot-3-qr-handoff.png      (1280x800, 24-bit RGB PNG, no alpha)
 *   4. store-assets/promo-tile-440x280.png           (440x280,  24-bit RGB PNG, no alpha)
 *   5. store-assets/edge-logo-300x300.png            (300x300,  32-bit RGBA PNG, native supersampled)
 *
 * Uses zero paid tools and zero npm dependencies:
 * - Native Python 3 math renderer (matching icons/icon-*.png) for 300x300 Edge Store logo
 * - Local Google Chrome headless for pixel-exact OLED UI rendering
 * - Real local ISO/IEC 18004 SVG QR code from ../src/qrcode.mjs
 * - Lossless RGBA -> 24-bit RGB PNG encoder (Chrome Web Store requirement: no alpha on screenshots/promo tile)
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { renderQRCodeSVG } from '../src/qrcode.mjs';

const execFileAsync = promisify(execFile);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'store-assets');
const CHROME_BIN = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// --- Lossless PNG RGBA -> 24-bit RGB (no alpha) converter ---
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([typeBuf, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function convertPngToRgb24(pngBuf, bg = [4, 6, 12]) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!pngBuf.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG signature');
  }
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatChunks = [];

  let offset = 8;
  while (offset < pngBuf.length) {
    const length = pngBuf.readUInt32BE(offset);
    const type = pngBuf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuf.subarray(offset + 8, offset + 8 + length);
    offset += 12 + length;

    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) {
    throw new Error(`Unsupported PNG format: bitDepth=${bitDepth}, colorType=${colorType}`);
  }
  if (colorType === 2) {
    return pngBuf; // Already 24-bit RGB without alpha
  }

  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const bpp = 4;
  const stride = width * bpp;
  const recon = Buffer.alloc(height * stride);

  let inPos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[inPos++];
    const rowStart = y * stride;
    for (let x = 0; x < stride; x++) {
      const xByte = raw[inPos++];
      const a = x >= bpp ? recon[rowStart + x - bpp] : 0;
      const b = y > 0 ? recon[rowStart - stride + x] : 0;
      const c = x >= bpp && y > 0 ? recon[rowStart - stride + x - bpp] : 0;
      let val;
      if (filter === 0) val = xByte;
      else if (filter === 1) val = (xByte + a) & 0xff;
      else if (filter === 2) val = (xByte + b) & 0xff;
      else if (filter === 3) val = (xByte + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (xByte + paethPredictor(a, b, c)) & 0xff;
      else throw new Error(`Unsupported PNG filter: ${filter}`);
      recon[rowStart + x] = val;
    }
  }

  // Flatten RGBA onto solid dark OLED background -> 24-bit RGB (colorType=2)
  const rgbRows = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) {
    const dstRow = y * (1 + width * 3);
    rgbRows[dstRow] = 0; // Filter None
    const srcRow = y * stride;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + 1 + x * 3;
      const a = recon[s + 3] / 255;
      rgbRows[d] = Math.round(recon[s] * a + bg[0] * (1 - a));
      rgbRows[d + 1] = Math.round(recon[s + 1] * a + bg[1] * (1 - a));
      rgbRows[d + 2] = Math.round(recon[s + 2] * a + bg[2] * (1 - a));
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (no alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(rgbRows, { level: 9 });
  return Buffer.concat([sig, makeChunk('IHDR', ihdr), makeChunk('IDAT', compressed), makeChunk('IEND', Buffer.alloc(0))]);
}

async function generateEdgeLogo300() {
  const outPath = path.join(OUT_DIR, 'edge-logo-300x300.png');
  const pyCode = `
import math, struct, zlib

def clamp(v, lo=0.0, hi=1.0):
    return lo if v < lo else (hi if v > hi else v)

def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0))
    return t * t * (3.0 - 2.0 * t)

def sample_pixel(u, v):
    ax, ay = abs(u), abs(v)
    n = 4.6
    sq_dist = (ax ** n + ay ** n) ** (1.0 / n)
    alpha = 1.0 - smoothstep(0.925, 0.955, sq_dist)
    if alpha <= 0.001:
        return (0.0, 0.0, 0.0, 0.0)

    r = 10.0 + 14.0 * clamp(1.0 - (v + 1.0) * 0.5)
    g = 13.0 + 18.0 * clamp(1.0 - (v + 1.0) * 0.5)
    b = 20.0 + 36.0 * clamp(1.0 - math.hypot(u + 0.25, v + 0.35) * 0.65)

    rim = smoothstep(0.84, 0.90, sq_dist) * (1.0 - smoothstep(0.90, 0.95, sq_dist))
    r += rim * 52.0
    g += rim * 82.0
    b += rim * 124.0

    dist = math.hypot(u, v)
    outer_ring = 1.0 - smoothstep(0.052, 0.072, abs(dist - 0.54))
    inner_ring = 1.0 - smoothstep(0.036, 0.054, abs(dist - 0.31))
    core = 1.0 - smoothstep(0.125, 0.155, dist)

    # Subtle ambient glow around rings
    glow = math.exp(-((dist - 0.54) ** 2) / 0.018) * 0.22
    r += glow * 14.0
    g += glow * 130.0
    b += glow * 255.0

    angle = math.atan2(v, u)
    sheen = 0.55 + 0.45 * math.cos(angle + 0.85)

    if outer_ring > 0.0:
        or_r = 18.0 + 64.0 * sheen
        or_g = 148.0 + 76.0 * sheen
        or_b = 255.0
        r = r * (1.0 - outer_ring) + or_r * outer_ring
        g = g * (1.0 - outer_ring) + or_g * outer_ring
        b = b * (1.0 - outer_ring) + or_b * outer_ring

    if inner_ring > 0.0:
        t = inner_ring * 0.85
        r = r * (1.0 - t) + 115.0 * t
        g = g * (1.0 - t) + 218.0 * t
        b = b * (1.0 - t) + 255.0 * t

    if core > 0.0:
        r = r * (1.0 - core) + 238.0 * core
        g = g * (1.0 - core) + 249.0 * core
        b = b * (1.0 - core) + 255.0 * core

    return (clamp(r / 255.0), clamp(g / 255.0), clamp(b / 255.0), alpha)

size = 300
samples = 3
inv_s2 = 1.0 / (samples * samples)
out = bytearray(size * size * 4)
for y in range(size):
    for x in range(size):
        sr = sg = sb = sa = 0.0
        for sy in range(samples):
            for sx in range(samples):
                px = (x + (sx + 0.5) / samples) / size * 2.0 - 1.0
                py = (y + (sy + 0.5) / samples) / size * 2.0 - 1.0
                cr, cg, cb, ca = sample_pixel(px, py)
                sr += cr * ca
                sg += cg * ca
                sb += cb * ca
                sa += ca
        sa *= inv_s2
        if sa > 0.0001:
            sr = clamp(sr * inv_s2 / sa)
            sg = clamp(sg * inv_s2 / sa)
            sb = clamp(sb * inv_s2 / sa)
        idx = (y * size + x) * 4
        out[idx] = int(round(sr * 255))
        out[idx + 1] = int(round(sg * 255))
        out[idx + 2] = int(round(sb * 255))
        out[idx + 3] = int(round(sa * 255))

def chunk(t, d):
    c = t + d
    return struct.pack(">I", len(d)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

raw = bytearray()
stride = size * 4
for y in range(size):
    raw.append(0)
    raw.extend(out[y * stride : (y + 1) * stride])

ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
png = b"\\x89PNG\\r\\n\\x1a\\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")
with open(${JSON.stringify(outPath)}, "wb") as f:
    f.write(png)
`;
  await execFileAsync('python3', ['-c', pyCode]);
  return outPath;
}

const SHARED_CSS = `
:root {
  --bg: #03050a;
  --surface: #0d1017;
  --surface-2: #151922;
  --border: rgba(255, 255, 255, 0.095);
  --border-strong: rgba(255, 255, 255, 0.17);
  --text: #f5f7fa;
  --text-secondary: #9aa3b2;
  --text-muted: #6c7484;
  --accent: #0a84ff;
  --accent-soft: rgba(10, 132, 255, 0.16);
  --cyan: #64d2ff;
  --green: #30d158;
  --green-soft: rgba(48, 209, 88, 0.15);
  --amber: #ffd60a;
  --amber-soft: rgba(255, 214, 10, 0.14);
  --purple: #bf5af2;
  --purple-soft: rgba(191, 90, 242, 0.16);
  --font-sans: -apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Segoe UI", sans-serif;
  --font-mono: "SF Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body {
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg);
  color: var(--text);
  font-family: var(--font-sans);
  -webkit-font-smoothing: antialiased;
}
.canvas-1280 {
  position: relative;
  width: 1280px;
  height: 800px;
  padding: 52px 62px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 50px;
  background:
    radial-gradient(640px 480px at 78% 18%, rgba(10, 132, 255, 0.22), transparent 68%),
    radial-gradient(520px 420px at 16% 88%, rgba(100, 210, 255, 0.11), transparent 70%),
    linear-gradient(145deg, #03050a 0%, #070b14 55%, #04070e 100%);
}
.canvas-1280::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255,255,255,0.026) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.026) 1px, transparent 1px);
  background-size: 48px 48px;
  mask-image: radial-gradient(ellipse 80% 80% at 50% 50%, black 20%, transparent 90%);
  pointer-events: none;
}
.left-col {
  position: relative;
  z-index: 2;
  width: 472px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 22px;
}
.eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  align-self: flex-start;
  padding: 6px 13px 6px 8px;
  border-radius: 999px;
  background: rgba(10, 132, 255, 0.13);
  border: 1px solid rgba(100, 210, 255, 0.28);
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 650;
  letter-spacing: 0.06em;
  color: var(--cyan);
}
.eyebrow img {
  width: 20px;
  height: 20px;
  border-radius: 5px;
}
.headline {
  font-size: 44px;
  font-weight: 760;
  line-height: 1.07;
  letter-spacing: -0.032em;
  color: #ffffff;
}
.headline .hl {
  background: linear-gradient(95deg, #64d2ff 0%, #3b9eff 55%, #8ec5ff 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
}
.lead {
  font-size: 16.5px;
  line-height: 1.5;
  color: var(--text-secondary);
  font-weight: 420;
}
.feature-stack {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-top: 4px;
}
.feature-item {
  display: flex;
  align-items: flex-start;
  gap: 13px;
  padding: 13px 15px;
  border-radius: 14px;
  background: rgba(15, 19, 28, 0.78);
  border: 1px solid rgba(255, 255, 255, 0.085);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
}
.feat-dot {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 14px;
  font-weight: 700;
  background: var(--accent-soft);
  border: 1px solid rgba(10, 132, 255, 0.34);
  color: var(--cyan);
}
.feat-dot.green {
  background: var(--green-soft);
  border-color: rgba(48, 209, 88, 0.36);
  color: var(--green);
}
.feat-dot.purple {
  background: var(--purple-soft);
  border-color: rgba(191, 90, 242, 0.36);
  color: #da9eff;
}
.feat-title {
  font-size: 14px;
  font-weight: 650;
  color: #ffffff;
  margin-bottom: 2px;
}
.feat-desc {
  font-size: 12.5px;
  color: var(--text-secondary);
  line-height: 1.38;
}
.trust-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 4px;
}
.trust-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.045);
  border: 1px solid rgba(255, 255, 255, 0.08);
  font-size: 11.5px;
  font-weight: 600;
  color: #c5ccd9;
}
.trust-chip .dot-g {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: var(--green);
  box-shadow: 0 0 8px rgba(48, 209, 88, 0.8);
}

/* Shared Extension Popup Chrome (Faithful to popup.css) */
.right-stage {
  position: relative;
  z-index: 2;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}
.popup-shell {
  width: 480px;
  border-radius: 18px;
  overflow: hidden;
  background: radial-gradient(120% 55% at 50% 0%, rgba(10, 132, 255, 0.13), transparent 65%), #05060a;
  border: 1px solid rgba(255, 255, 255, 0.15);
  box-shadow:
    0 34px 90px rgba(0, 0, 0, 0.78),
    0 0 0 1px rgba(10, 132, 255, 0.16),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
}
.popup-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px 12px;
  border-bottom: 1px solid var(--border);
  background: rgba(13, 16, 23, 0.82);
}
.popup-brand {
  display: flex;
  align-items: center;
  gap: 11px;
}
.popup-brand img {
  width: 28px;
  height: 28px;
  border-radius: 7px;
}
.popup-brand h2 {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: -0.015em;
  color: #ffffff;
}
.popup-brand span {
  display: block;
  font-size: 11px;
  color: var(--text-secondary);
}
.popup-count {
  min-width: 24px;
  height: 24px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--cyan);
  font-size: 11.5px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.badge {
  display: inline-flex;
  align-items: center;
  height: 21px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 650;
  letter-spacing: 0.01em;
  background: var(--surface-2);
  color: var(--text-secondary);
}
.badge-accent { background: var(--accent-soft); color: var(--cyan); }
.badge-green { background: var(--green-soft); color: var(--green); }
.badge-purple { background: var(--purple-soft); color: #da9eff; }
.badge-muted { color: #8c94a3; }
`;

function buildScreenshot1Html(iconDataUri) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
${SHARED_CSS}
.browser-frame {
  width: 636px;
  height: 676px;
  border-radius: 18px;
  background: #080b12;
  border: 1px solid rgba(255, 255, 255, 0.13);
  box-shadow: 0 36px 90px rgba(0, 0, 0, 0.72);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  position: relative;
}
.browser-chrome {
  height: 46px;
  padding: 0 14px;
  background: #10141e;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  gap: 12px;
}
.lights { display: flex; gap: 7px; }
.light { width: 11px; height: 11px; border-radius: 50%; }
.l-r { background: #ff5f57; }
.l-y { background: #febc2e; }
.l-g { background: #28c840; }
.url-pill {
  flex: 1;
  height: 28px;
  border-radius: 8px;
  background: #080b12;
  border: 1px solid rgba(255, 255, 255, 0.08);
  display: flex;
  align-items: center;
  padding: 0 12px;
  gap: 7px;
  font-size: 11.5px;
  color: #aeb6c4;
  font-family: var(--font-mono);
}
.lock { color: var(--green); font-size: 11px; }
.ext-btn {
  position: relative;
  width: 32px;
  height: 32px;
  border-radius: 8px;
  background: rgba(10, 132, 255, 0.22);
  border: 1px solid rgba(100, 210, 255, 0.55);
  box-shadow: 0 0 18px rgba(10, 132, 255, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
}
.ext-btn img { width: 21px; height: 21px; border-radius: 5px; }
.ext-badge {
  position: absolute;
  right: -4px;
  bottom: -4px;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 999px;
  background: #0a84ff;
  color: #fff;
  font-size: 10px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
  border: 1.5px solid #10141e;
}
.browser-body {
  position: relative;
  flex: 1;
  padding: 20px;
  background:
    radial-gradient(circle at 20% 25%, rgba(10, 132, 255, 0.09), transparent 55%),
    #05070d;
}
.bg-player-mock {
  width: 100%;
  height: 100%;
  border-radius: 12px;
  border: 1px solid rgba(255, 255, 255, 0.06);
  background: #090c14;
  padding: 18px;
  opacity: 0.42;
}
.bg-player-bar {
  height: 12px;
  width: 190px;
  border-radius: 6px;
  background: rgba(255, 255, 255, 0.14);
  margin-bottom: 14px;
}
.bg-video-rect {
  width: 100%;
  height: 210px;
  border-radius: 10px;
  background: linear-gradient(135deg, #101a2e, #0a101d);
  border: 1px solid rgba(100, 210, 255, 0.14);
}
.popup-floating {
  position: absolute;
  top: 12px;
  right: 16px;
  width: 472px;
}
.manual-bar {
  display: flex;
  gap: 8px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--border);
}
.manual-input {
  flex: 1;
  height: 33px;
  border-radius: 9px;
  border: 1px solid var(--border);
  background: var(--surface);
  color: var(--text-muted);
  font-size: 12px;
  display: flex;
  align-items: center;
  padding: 0 11px;
}
.inspect-btn {
  height: 33px;
  padding: 0 14px;
  border-radius: 9px;
  background: var(--accent);
  color: #fff;
  font-size: 12px;
  font-weight: 650;
  display: flex;
  align-items: center;
}
.cards-wrap {
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.stream-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 13px;
  padding: 11px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.stream-card.active {
  border-color: rgba(10, 132, 255, 0.45);
  box-shadow: 0 0 0 1px rgba(10, 132, 255, 0.16);
}
.card-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.card-badges { display: flex; gap: 6px; }
.card-time { font-size: 10.5px; color: var(--text-muted); font-family: var(--font-mono); }
.card-url {
  font-family: var(--font-mono);
  font-size: 11px;
  color: #e6ebf5;
  line-height: 1.38;
  word-break: break-all;
}
.card-actions {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.act {
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: #e5e9f2;
  font-size: 11px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
}
.act.primary {
  background: var(--accent-soft);
  border-color: rgba(10, 132, 255, 0.42);
  color: var(--cyan);
}
.popup-footer {
  padding: 10px 14px;
  border-top: 1px solid var(--border);
  font-size: 10.5px;
  color: var(--text-secondary);
  text-align: center;
  background: rgba(13, 16, 23, 0.65);
}
.popup-footer strong { color: var(--cyan); font-weight: 600; }
</style>
</head>
<body>
  <div class="canvas-1280">
    <div class="left-col">
      <div class="eyebrow"><img src="${iconDataUri}" alt="" /> STREAMLENS · MANIFEST V3</div>
      <h1 class="headline">Inspect <span class="hl">HLS, M3U8 &amp; DASH</span> streams in real time.</h1>
      <p class="lead">Passive browser manifest detection with instant ABR ladders, codec decoding, and CORS header checks — zero DevTools hunting.</p>
      <div class="feature-stack">
        <div class="feature-item">
          <div class="feat-dot">01</div>
          <div>
            <div class="feat-title">Automatic Per-Tab Manifest Detection</div>
            <div class="feat-desc">Passively captures .m3u8, .m3u &amp; .mpd responses with a live toolbar badge counter.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feat-dot green">✓</div>
          <div>
            <div class="feat-title">Instant HTTP Status &amp; CORS Check</div>
            <div class="feat-desc">See Access-Control-Allow-Origin headers and live status codes before debugging players.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feat-dot purple">MIT</div>
          <div>
            <div class="feat-title">Strictly Read-Only &amp; Zero Telemetry</div>
            <div class="feat-desc">No video downloading, no segment saving, no accounts, and zero data collection.</div>
          </div>
        </div>
      </div>
      <div class="trust-row">
        <span class="trust-chip"><span class="dot-g"></span>Firefox · Edge · Chrome · Safari</span>
        <span class="trust-chip">Open Source MIT</span>
      </div>
    </div>

    <div class="right-stage">
      <div class="browser-frame">
        <div class="browser-chrome">
          <div class="lights"><span class="light l-r"></span><span class="light l-y"></span><span class="light l-g"></span></div>
          <div class="url-pill"><span class="lock">●</span> nativetv.app/tools/hls-stream-tester/</div>
          <div class="ext-btn">
            <img src="${iconDataUri}" alt="" />
            <span class="ext-badge">3</span>
          </div>
        </div>
        <div class="browser-body">
          <div class="bg-player-mock">
            <div class="bg-player-bar"></div>
            <div class="bg-video-rect"></div>
          </div>

          <div class="popup-shell popup-floating">
            <div class="popup-topbar">
              <div class="popup-brand">
                <img src="${iconDataUri}" alt="" />
                <div>
                  <h2>StreamLens</h2>
                  <span>HLS &amp; M3U8 Technical Inspector</span>
                </div>
              </div>
              <span class="popup-count">3</span>
            </div>

            <div class="manual-bar">
              <div class="manual-input">Paste any .m3u8, .m3u, or .mpd URL to inspect…</div>
              <div class="inspect-btn">Inspect</div>
            </div>

            <div class="cards-wrap">
              <div class="stream-card active">
                <div class="card-meta">
                  <div class="card-badges">
                    <span class="badge badge-accent">HLS .m3u8</span>
                    <span class="badge badge-green">CORS: *</span>
                    <span class="badge badge-muted">HTTP 200</span>
                  </div>
                  <span class="card-time">14:22:08</span>
                </div>
                <div class="card-url">https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8</div>
                <div class="card-actions">
                  <div class="act">Copy URL</div>
                  <div class="act primary">Inspect Manifest</div>
                  <div class="act">Web HLS Inspector</div>
                  <div class="act">Apple TV / Android QR</div>
                </div>
              </div>

              <div class="stream-card">
                <div class="card-meta">
                  <div class="card-badges">
                    <span class="badge badge-accent">HLS .m3u8</span>
                    <span class="badge badge-green">CORS: *</span>
                    <span class="badge badge-muted">HTTP 200</span>
                  </div>
                  <span class="card-time">14:22:04</span>
                </div>
                <div class="card-url">https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8</div>
                <div class="card-actions">
                  <div class="act">Copy URL</div>
                  <div class="act primary">Inspect Manifest</div>
                </div>
              </div>

              <div class="stream-card">
                <div class="card-meta">
                  <div class="card-badges">
                    <span class="badge badge-purple">DASH .mpd</span>
                    <span class="badge badge-green">CORS: Origin</span>
                    <span class="badge badge-muted">HTTP 200</span>
                  </div>
                  <span class="card-time">14:21:54</span>
                </div>
                <div class="card-url">https://dash.akamaized.net/akamai/bbb_30fps/bbb_30fps.mpd</div>
              </div>
            </div>

            <div class="popup-footer">
              Web HLS Inspector &middot; <strong>Native IPTV (Apple TV, iPhone, Mac &amp; Android / Google TV)</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot2Html(iconDataUri) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
${SHARED_CSS}
.left-col { width: 446px; }
.codec-grid-card {
  padding: 16px;
  border-radius: 15px;
  background: rgba(14, 18, 28, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.09);
  display: flex;
  flex-direction: column;
  gap: 11px;
}
.codec-card-title {
  font-size: 11px;
  font-family: var(--font-mono);
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--text-muted);
}
.codec-pill-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.c-pill {
  padding: 5px 10px;
  border-radius: 8px;
  font-family: var(--font-mono);
  font-size: 11.5px;
  font-weight: 650;
  background: #141a28;
  border: 1px solid rgba(100, 210, 255, 0.25);
  color: #e9f2ff;
}
.c-pill span { color: var(--cyan); margin-right: 4px; }
.c-pill.dv { border-color: rgba(191, 90, 242, 0.42); }
.c-pill.dv span { color: #da9eff; }
.c-pill.aud { border-color: rgba(48, 209, 88, 0.35); }
.c-pill.aud span { color: var(--green); }

.inspector-window {
  width: 654px;
  border-radius: 18px;
  overflow: hidden;
  background: radial-gradient(110% 50% at 50% 0%, rgba(10, 132, 255, 0.14), transparent 60%), #07090f;
  border: 1px solid rgba(10, 132, 255, 0.42);
  box-shadow: 0 36px 96px rgba(0, 0, 0, 0.8), 0 0 42px rgba(10, 132, 255, 0.14);
}
.ins-body {
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 13px;
}
.ins-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.ins-badges { display: flex; gap: 7px; }
.ins-url {
  font-family: var(--font-mono);
  font-size: 11px;
  color: var(--text-secondary);
  background: rgba(255, 255, 255, 0.03);
  border: 1px solid var(--border);
  border-radius: 9px;
  padding: 8px 10px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.metrics-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}
.metric-box {
  background: var(--surface-2);
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 9px 11px;
}
.metric-label {
  font-size: 10px;
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.06em;
  font-weight: 600;
}
.metric-val {
  margin-top: 3px;
  font-size: 14.5px;
  font-weight: 700;
  color: #ffffff;
  font-variant-numeric: tabular-nums;
}
.metric-val.cyan { color: var(--cyan); }
.tracks-row { display: flex; gap: 7px; flex-wrap: wrap; }
.table-label {
  font-size: 11.5px;
  font-weight: 650;
  color: #c7cedb;
  margin-bottom: 6px;
}
.abr-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.abr-table th, .abr-table td {
  text-align: left;
  padding: 7px 8px;
  border-bottom: 1px solid var(--border);
}
.abr-table th {
  font-size: 10px;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: var(--text-muted);
}
.abr-table tr.top-row td {
  background: rgba(10, 132, 255, 0.07);
}
.chip {
  display: inline-block;
  padding: 2px 6px;
  margin-right: 4px;
  border-radius: 5px;
  background: #171d2c;
  border: 1px solid rgba(255, 255, 255, 0.11);
  font-family: var(--font-mono);
  font-size: 10.5px;
  font-weight: 600;
  color: #e4ecfa;
}
.chip.dv { color: #e2b3ff; border-color: rgba(191, 90, 242, 0.36); background: rgba(191, 90, 242, 0.12); }
.chip.av1 { color: var(--cyan); border-color: rgba(100, 210, 255, 0.34); background: rgba(10, 132, 255, 0.12); }
.raw-box {
  background: #04060b;
  border: 1px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  line-height: 1.48;
  color: #9bb0cc;
}
.raw-box .tag { color: #64d2ff; }
.raw-box .val { color: #a7f3d0; }
</style>
</head>
<body>
  <div class="canvas-1280">
    <div class="left-col">
      <div class="eyebrow"><img src="${iconDataUri}" alt="" /> ABR LADDER &amp; CODECS</div>
      <h1 class="headline">Decode <span class="hl">4K HDR, AV1 &amp; bitrates</span> in one click.</h1>
      <p class="lead">Turn raw RFC 6381 codec strings and multi-variant playlists into an instant technical breakdown.</p>

      <div class="codec-grid-card">
        <div class="codec-card-title">Instant Codec &amp; Dynamic Range Recognition</div>
        <div class="codec-pill-row">
          <div class="c-pill dv"><span>DV</span>dvh1.05</div>
          <div class="c-pill"><span>HEVC</span>hvc1.2.4</div>
          <div class="c-pill"><span>AV1</span>av01.0.12M</div>
          <div class="c-pill"><span>H.264</span>avc1.640028</div>
          <div class="c-pill aud"><span>Atmos</span>ec-3</div>
          <div class="c-pill aud"><span>AAC</span>mp4a.40.2</div>
        </div>
      </div>

      <div class="feature-stack">
        <div class="feature-item">
          <div class="feat-dot">HDR</div>
          <div>
            <div class="feat-title">HDR10 PQ, HLG &amp; Dolby Vision Detection</div>
            <div class="feat-desc">Identifies VIDEO-RANGE, frame rates (23.976 / 50 / 59.94 fps), and audio channels.</div>
          </div>
        </div>
        <div class="feature-item">
          <div class="feat-dot green">RAW</div>
          <div>
            <div class="feat-title">fMP4 / CMAF, LL-HLS &amp; Raw Manifest Preview</div>
            <div class="feat-desc">Inspect media segment containers, target duration, encryption, and raw #EXTM3U tags.</div>
          </div>
        </div>
      </div>
    </div>

    <div class="right-stage">
      <div class="inspector-window">
        <div class="popup-topbar">
          <div class="popup-brand">
            <img src="${iconDataUri}" alt="" />
            <div>
              <h2>Manifest Inspector</h2>
              <span>RFC 8216 HLS &amp; ISO/IEC 23009-1 DASH Parser</span>
            </div>
          </div>
          <div class="ins-badges">
            <span class="badge badge-accent">HLS Master</span>
            <span class="badge badge-green">CORS: *</span>
            <span class="badge badge-muted">HTTP 200 · 38ms</span>
          </div>
        </div>

        <div class="ins-body">
          <div class="ins-url">https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8</div>

          <div class="metrics-grid">
            <div class="metric-box"><div class="metric-label">Max Quality</div><div class="metric-val cyan">4K UHD</div></div>
            <div class="metric-box"><div class="metric-label">Peak Bitrate</div><div class="metric-val">18.4 Mbps</div></div>
            <div class="metric-box"><div class="metric-label">ABR Variants</div><div class="metric-val">6 Streams</div></div>
            <div class="metric-box"><div class="metric-label">Dynamic Range</div><div class="metric-val">DV · HDR10 PQ</div></div>
            <div class="metric-box"><div class="metric-label">Video Codecs</div><div class="metric-val">HEVC · AV1 · H.264</div></div>
            <div class="metric-box"><div class="metric-label">Audio / Subs</div><div class="metric-val">3 Tracks / 4 VTT</div></div>
          </div>

          <div class="tracks-row">
            <span class="badge">Audio: English E-AC3 Atmos (6ch)</span>
            <span class="badge">Audio: French AAC (2ch)</span>
            <span class="badge">Subs: EN · FR · ES · DE</span>
          </div>

          <div>
            <div class="table-label">ABR Variants &amp; Codecs (Sorted by Bandwidth)</div>
            <table class="abr-table">
              <thead>
                <tr><th>Quality</th><th>Codecs</th><th>Bitrate</th><th>FPS</th></tr>
              </thead>
              <tbody>
                <tr class="top-row">
                  <td><strong>4K UHD</strong> (3840×2160)</td>
                  <td><span class="chip dv">Dolby Vision</span><span class="chip">HEVC 10-bit</span><span class="chip">E-AC3</span></td>
                  <td><strong>18.4 Mbps</strong></td>
                  <td>59.94</td>
                </tr>
                <tr>
                  <td><strong>4K UHD</strong> (3840×2160)</td>
                  <td><span class="chip av1">AV1 10-bit</span><span class="chip">AAC-LC</span></td>
                  <td>12.8 Mbps</td>
                  <td>59.94</td>
                </tr>
                <tr>
                  <td><strong>1080p</strong> (1920×1080)</td>
                  <td><span class="chip">HEVC</span><span class="chip">E-AC3</span></td>
                  <td>7.9 Mbps</td>
                  <td>59.94</td>
                </tr>
                <tr>
                  <td><strong>1080p</strong> (1920×1080)</td>
                  <td><span class="chip">H.264</span><span class="chip">AAC-LC</span></td>
                  <td>5.4 Mbps</td>
                  <td>30</td>
                </tr>
                <tr>
                  <td><strong>720p</strong> (1280×720)</td>
                  <td><span class="chip">H.264</span><span class="chip">AAC-LC</span></td>
                  <td>2.6 Mbps</td>
                  <td>30</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="raw-box">
            <div><span class="tag">#EXTM3U</span></div>
            <div><span class="tag">#EXT-X-VERSION:</span><span class="val">7</span> · <span class="tag">#EXT-X-INDEPENDENT-SEGMENTS</span></div>
            <div><span class="tag">#EXT-X-STREAM-INF:</span>BANDWIDTH=<span class="val">18400000</span>,RESOLUTION=<span class="val">3840x2160</span>,FRAME-RATE=<span class="val">59.940</span>,CODECS=<span class="val">"dvh1.05.09,ec-3"</span>,VIDEO-RANGE=<span class="val">PQ</span></div>
            <div>v10/prog_index.m3u8</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildScreenshot3Html(iconDataUri, qrSvgMarkup) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
${SHARED_CSS}
.ecosystem-card {
  padding: 16px;
  border-radius: 15px;
  background: rgba(14, 18, 28, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.09);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.eco-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 11px;
  background: rgba(255, 255, 255, 0.035);
  border: 1px solid rgba(255, 255, 255, 0.07);
}
.eco-name { font-size: 13.5px; font-weight: 700; color: #fff; }
.eco-sub { font-size: 11.5px; color: var(--text-secondary); margin-top: 2px; }
.eco-tag {
  padding: 4px 9px;
  border-radius: 7px;
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}
.eco-tag.apple { background: var(--accent-soft); color: var(--cyan); border: 1px solid rgba(10, 132, 255, 0.35); }
.eco-tag.android { background: var(--green-soft); color: var(--green); border: 1px solid rgba(48, 209, 88, 0.35); }

.qr-stage-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
}
.popup-qr-shell {
  width: 500px;
  border-radius: 20px;
  background:
    radial-gradient(120% 55% at 50% 0%, rgba(10, 132, 255, 0.16), transparent 65%),
    #080b12;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 38px 98px rgba(0, 0, 0, 0.82), 0 0 46px rgba(10, 132, 255, 0.14);
  overflow: hidden;
}
.modal-overlay-body {
  padding: 22px 26px 22px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  text-align: center;
}
.modal-head-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.modal-head-row h3 {
  font-size: 15.5px;
  font-weight: 700;
  text-align: left;
  color: #ffffff;
  letter-spacing: -0.015em;
}
.close-pill {
  width: 28px;
  height: 28px;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--text-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  flex-shrink: 0;
}
.segmented {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4px;
  padding: 4px;
  border-radius: 11px;
  background: var(--surface-2);
  border: 1px solid var(--border);
}
.seg-item {
  height: 32px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--text-secondary);
}
.seg-item.active {
  background: var(--accent);
  color: #ffffff;
  box-shadow: 0 4px 12px rgba(10, 132, 255, 0.35);
}
.qr-card-box {
  width: 226px;
  height: 226px;
  padding: 10px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 14px 36px rgba(0, 0, 0, 0.45);
  display: flex;
  align-items: center;
  justify-content: center;
}
.qr-card-box svg {
  width: 206px;
  height: 206px;
  display: block;
}
.qr-caption {
  font-size: 12.5px;
  line-height: 1.42;
  color: #b5bece;
  max-width: 390px;
}
.modal-cta-row {
  width: 100%;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}
.btn-sec {
  height: 38px;
  border-radius: 10px;
  border: 1px solid var(--border-strong);
  background: var(--surface-2);
  color: #f5f7fa;
  font-size: 12.5px;
  font-weight: 650;
  display: flex;
  align-items: center;
  justify-content: center;
}
.btn-pri {
  height: 38px;
  border-radius: 10px;
  background: var(--accent);
  color: #ffffff;
  font-size: 12.5px;
  font-weight: 650;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 6px 18px rgba(10, 132, 255, 0.32);
}
.qr-foot {
  font-size: 11px;
  color: var(--text-muted);
}
.route-pill {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  padding: 8px 14px;
  border-radius: 999px;
  background: rgba(13, 18, 28, 0.88);
  border: 1px solid rgba(100, 210, 255, 0.24);
  font-family: var(--font-mono);
  font-size: 11.5px;
  color: var(--cyan);
}
.route-pill span { color: var(--text-secondary); font-family: var(--font-sans); }
</style>
</head>
<body>
  <div class="canvas-1280">
    <div class="left-col">
      <div class="eyebrow"><img src="${iconDataUri}" alt="" /> LOCAL QR HANDOFF</div>
      <h1 class="headline">Send streams to <span class="hl">TV, Phone &amp; Mac</span> offline.</h1>
      <p class="lead">Test 4K HDR10, Dolby Vision, AV1 &amp; multi-channel audio on real hardware with a single camera scan.</p>

      <div class="ecosystem-card">
        <div class="eco-row">
          <div>
            <div class="eco-name">Apple TV 4K, iPhone, iPad &amp; Mac</div>
            <div class="eco-sub">Native IPTV Universal Link · AVPlayer + FFmpeg 9</div>
          </div>
          <span class="eco-tag apple">App Store</span>
        </div>
        <div class="eco-row">
          <div>
            <div class="eco-name">Android, Android TV &amp; Google TV</div>
            <div class="eco-sub">Smart routing via nativetv.app/go/streamlens</div>
          </div>
          <span class="eco-tag android">Google Play</span>
        </div>
      </div>

      <div class="feature-stack">
        <div class="feature-item">
          <div class="feat-dot green">QR</div>
          <div>
            <div class="feat-title">100% Offline ISO/IEC 18004 Generator</div>
            <div class="feat-desc">Pure JavaScript Reed-Solomon SVG encoder inside the extension. Your stream URLs never hit a third-party QR server.</div>
          </div>
        </div>
      </div>
    </div>

    <div class="right-stage">
      <div class="qr-stage-wrap">
        <div class="popup-qr-shell">
          <div class="popup-topbar">
            <div class="popup-brand">
              <img src="${iconDataUri}" alt="" />
              <div>
                <h2>StreamLens</h2>
                <span>Instant Cross-Device Handoff</span>
              </div>
            </div>
            <span class="badge badge-green">100% Local SVG</span>
          </div>

          <div class="modal-overlay-body">
            <div class="modal-head-row">
              <h3>Play on Apple TV, iPhone, Mac &amp; Android / Google TV</h3>
              <span class="close-pill">✕</span>
            </div>

            <div class="segmented">
              <div class="seg-item active">Stream URL QR</div>
              <div class="seg-item">Get Native IPTV</div>
            </div>

            <div class="qr-card-box">${qrSvgMarkup}</div>

            <p class="qr-caption">Scan with iPhone, iPad, or Android Camera to open this stream in Native IPTV (Apple TV, iPhone, Mac &amp; Android / Google TV).</p>

            <div class="modal-cta-row">
              <div class="btn-sec">Copy Stream URL</div>
              <div class="btn-pri">Get Native IPTV</div>
            </div>

            <div class="qr-foot">Generated 100% locally in JavaScript &middot; Zero external QR API</div>
          </div>
        </div>

        <div class="route-pill">nativetv.app/go/streamlens <span>→ Smart App Store &amp; Google Play routing</span></div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildPromoTile440Html(iconDataUri) {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
${SHARED_CSS}
.promo {
  position: relative;
  width: 440px;
  height: 280px;
  padding: 28px 28px 24px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background:
    radial-gradient(280px 200px at 85% 15%, rgba(10, 132, 255, 0.30), transparent 70%),
    radial-gradient(220px 180px at 12% 92%, rgba(100, 210, 255, 0.16), transparent 72%),
    linear-gradient(145deg, #040711 0%, #091022 58%, #050914 100%);
  border: 1px solid rgba(100, 210, 255, 0.18);
}
.promo::before {
  content: "";
  position: absolute;
  inset: 0;
  background-image:
    linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
    linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
  background-size: 32px 32px;
  mask-image: radial-gradient(ellipse 85% 85% at 50% 50%, black 15%, transparent 90%);
  pointer-events: none;
}
.promo-top {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 16px;
}
.promo-icon {
  width: 72px;
  height: 72px;
  border-radius: 17px;
  filter: drop-shadow(0 12px 24px rgba(10, 132, 255, 0.34));
  flex-shrink: 0;
}
.promo-brand {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.promo-kicker {
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: var(--cyan);
}
.promo-title {
  font-size: 34px;
  font-weight: 780;
  letter-spacing: -0.032em;
  line-height: 1.02;
  color: #ffffff;
}
.promo-sub {
  position: relative;
  z-index: 2;
  font-size: 16.5px;
  font-weight: 560;
  line-height: 1.32;
  color: #d4dceb;
  letter-spacing: -0.01em;
}
.promo-sub span {
  color: var(--cyan);
  font-weight: 680;
}
.promo-pills {
  position: relative;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 8px;
}
.p-pill {
  padding: 5px 10px;
  border-radius: 8px;
  font-size: 11px;
  font-weight: 680;
  background: rgba(15, 22, 36, 0.88);
  border: 1px solid rgba(255, 255, 255, 0.12);
  color: #d6e4ff;
}
.p-pill.cyan { border-color: rgba(100, 210, 255, 0.35); color: var(--cyan); background: rgba(10, 132, 255, 0.16); }
.p-pill.green { border-color: rgba(48, 209, 88, 0.36); color: var(--green); background: rgba(48, 209, 88, 0.14); }
</style>
</head>
<body>
  <div class="promo">
    <div class="promo-top">
      <img class="promo-icon" src="${iconDataUri}" alt="StreamLens" />
      <div class="promo-brand">
        <div class="promo-kicker">MANIFEST V3 · OPEN SOURCE</div>
        <div class="promo-title">StreamLens</div>
      </div>
    </div>
    <div class="promo-sub"><span>HLS, M3U8 &amp; DASH</span> Technical Inspector for Video Engineers &amp; Homelabs</div>
    <div class="promo-pills">
      <span class="p-pill cyan">4K / HDR Codecs</span>
      <span class="p-pill">ABR &amp; CORS</span>
      <span class="p-pill green">Zero Tracking</span>
    </div>
  </div>
</body>
</html>`;
}

async function renderHtmlToRgb24Png(tmpDir, name, html, width, height, outPath) {
  const htmlPath = path.join(tmpDir, `${name}.html`);
  const rawPngPath = path.join(tmpDir, `${name}-raw.png`);
  const profileDir = path.join(tmpDir, `profile-${name}`);
  await fs.mkdir(profileDir, { recursive: true });
  await fs.writeFile(htmlPath, html, 'utf8');

  try {
    await execFileAsync(
      CHROME_BIN,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--no-first-run',
        '--disable-extensions',
        '--disable-sync',
        '--disable-background-networking',
        '--mute-audio',
        '--hide-scrollbars',
        '--force-device-scale-factor=1',
        `--user-data-dir=${profileDir}`,
        `--window-size=${width},${height}`,
        `--screenshot=${rawPngPath}`,
        `file://${htmlPath}`
      ],
      { timeout: 15000 }
    );
  } catch (err) {
    // Chrome on macOS occasionally hits teardown watchdog after writing the full PNG.
    // Accept if the screenshot file was completely written and passes PNG verification.
    const stat = await fs.stat(rawPngPath).catch(() => null);
    if (!stat || stat.size < 1000) {
      throw err;
    }
  }

  const rawBuf = await fs.readFile(rawPngPath);
  const rgb24 = convertPngToRgb24(rawBuf, [4, 6, 12]);
  await fs.writeFile(outPath, rgb24);
  console.log(`Generated ${outPath} (${width}x${height}, 24-bit RGB PNG)`);
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });

  // 1. Native 300x300 supersampled Edge Store logo (also reused as high-res embedded icon for screenshots)
  const edgeLogoPath = await generateEdgeLogo300();
  console.log(`Generated ${edgeLogoPath} (300x300, RGBA PNG)`);

  const logoBase64 = (await fs.readFile(edgeLogoPath)).toString('base64');
  const iconDataUri = `data:image/png;base64,${logoBase64}`;

  // Real scannable SVG QR code via StreamLens's local ISO/IEC 18004 encoder
  const sampleUniversalUrl =
    'https://nativetv.app/open?url=' +
    encodeURIComponent(
      'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8'
    ) +
    '&src=streamlens';
  const { svg: qrSvgMarkup } = renderQRCodeSVG(sampleUniversalUrl, { size: 206, quietZone: 3 });

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'streamlens-store-assets-'));
  try {
    await renderHtmlToRgb24Png(
      tmpDir,
      'screenshot-1',
      buildScreenshot1Html(iconDataUri),
      1280,
      800,
      path.join(OUT_DIR, 'screenshot-1-hls-inspector.png')
    );
    await renderHtmlToRgb24Png(
      tmpDir,
      'screenshot-2',
      buildScreenshot2Html(iconDataUri),
      1280,
      800,
      path.join(OUT_DIR, 'screenshot-2-codecs-bitrate.png')
    );
    await renderHtmlToRgb24Png(
      tmpDir,
      'screenshot-3',
      buildScreenshot3Html(iconDataUri, qrSvgMarkup),
      1280,
      800,
      path.join(OUT_DIR, 'screenshot-3-qr-handoff.png')
    );
    await renderHtmlToRgb24Png(
      tmpDir,
      'promo-tile',
      buildPromoTile440Html(iconDataUri),
      440,
      280,
      path.join(OUT_DIR, 'promo-tile-440x280.png')
    );
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
