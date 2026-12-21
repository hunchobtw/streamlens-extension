/**
 * Zero-dependency, 100% local ISO/IEC 18004 QR Code Generator (Byte Mode, EC Level L, Versions 1–12).
 * Generates exact Reed-Solomon error-corrected QR matrices and crisp inline SVG strings
 * with zero external API calls.
 */

// ISO/IEC 18004 Table 9 — EC Level L block specs for Versions 1..12
// Each entry: [version, totalCodewords, ecPerBlock, [[blockCount, dataCodewordsPerBlock], ...], alignPositions]
const VERSION_TABLE = [
  null,
  { v: 1,  total: 26,  ecPer: 7,  groups: [[1, 19]],           align: [] },
  { v: 2,  total: 44,  ecPer: 10, groups: [[1, 34]],           align: [6, 18] },
  { v: 3,  total: 70,  ecPer: 15, groups: [[1, 55]],           align: [6, 22] },
  { v: 4,  total: 100, ecPer: 20, groups: [[1, 80]],           align: [6, 26] },
  { v: 5,  total: 134, ecPer: 26, groups: [[1, 108]],          align: [6, 30] },
  { v: 6,  total: 172, ecPer: 18, groups: [[2, 68]],           align: [6, 34] },
  { v: 7,  total: 196, ecPer: 20, groups: [[2, 78]],           align: [6, 22, 38] },
  { v: 8,  total: 242, ecPer: 24, groups: [[2, 97]],           align: [6, 24, 42] },
  { v: 9,  total: 292, ecPer: 30, groups: [[2, 116]],          align: [6, 26, 46] },
  { v: 10, total: 346, ecPer: 18, groups: [[2, 68], [2, 69]],  align: [6, 28, 50] },
  { v: 11, total: 404, ecPer: 20, groups: [[4, 81]],           align: [6, 30, 54] },
  { v: 12, total: 466, ecPer: 24, groups: [[2, 92], [2, 93]],  align: [6, 32, 58] }
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11D)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

export function rsComputeRemainder(data, ecCount) {
  const gen = rsGeneratorPoly(ecCount);
  const rem = new Uint8Array(ecCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    for (let j = 0; j < ecCount - 1; j++) {
      rem[j] = rem[j + 1] ^ gfMul(gen[j + 1], factor);
    }
    rem[ecCount - 1] = gfMul(gen[ecCount], factor);
  }
  return rem;
}

function chooseVersion(byteLength) {
  for (let v = 1; v < VERSION_TABLE.length; v++) {
    const spec = VERSION_TABLE[v];
    const dataCapacity = spec.groups.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
    const headerBits = 4 + (v <= 9 ? 8 : 16);
    const usableBytes = Math.floor((dataCapacity * 8 - headerBits) / 8);
    if (byteLength <= usableBytes) {
      return { spec, dataCapacity };
    }
  }
  throw new Error(`QR payload too long (${byteLength} bytes; max 367 bytes for Version 12-L)`);
}

function encodeDataCodewords(bytes, version, dataCapacity) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode indicator: Byte mode = 0100
  pushBits(0b0100, 4);
  // Character count indicator: 8 bits for V1-9, 16 bits for V10-26
  pushBits(bytes.length, version <= 9 ? 8 : 16);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  const maxBits = dataCapacity * 8;
  // Terminator (up to 4 zero bits)
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const codewords = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    codewords.push(val);
  }

  // Pad codewords alternating 0xEC and 0x11
  const padBytes = [0xec, 0x11];
  let p = 0;
  while (codewords.length < dataCapacity) {
    codewords.push(padBytes[p++ % 2]);
  }
  return codewords;
}

function interleaveCodewords(dataCodewords, spec) {
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;

  for (const [count, blockDataLen] of spec.groups) {
    for (let b = 0; b < count; b++) {
      const slice = dataCodewords.slice(offset, offset + blockDataLen);
      offset += blockDataLen;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeRemainder(slice, spec.ecPer));
    }
  }

  const out = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPer; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return out;
}

function computeFormatBits(ecLevelBits, maskIndex) {
  // EC Level L = 01 (binary 01)
  const data = (ecLevelBits << 3) | maskIndex;
  let rem = data << 10;
  const poly = 0x537; // x^10 + x^8 + x^5 + x^4 + x^2 + x + 1
  for (let i = 14; i >= 10; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function computeVersionBits(version) {
  let rem = version << 12;
  const poly = 0x1f25; // x^12 + x^11 + x^10 + x^9 + x^8 + x^5 + x^2 + 1
  for (let i = 17; i >= 12; i--) {
    if ((rem >>> i) & 1) rem ^= poly << (i - 12);
  }
  return (version << 12) | rem;
}

function buildBaseMatrix(spec) {
  const size = spec.v * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunction = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunction[r][c] = 1;
  };

  // Finder patterns + white separators
  const drawFinder = (top, left) => {
    for (let dy = -1; dy <= 7; dy++) {
      for (let dx = -1; dx <= 7; dx++) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || c < 0 || r >= size || c >= size) continue;
        const inOuter = dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6;
        const onBorder = dy === 0 || dy === 6 || dx === 0 || dx === 6;
        const inCore = dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4;
        setFunc(r, c, inOuter && (onBorder || inCore));
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const pos = spec.align;
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      const r = pos[i];
      const c = pos[j];
      // Skip corners overlapping finder patterns
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) {
        continue;
      }
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const dist = Math.max(Math.abs(dx), Math.abs(dy));
          setFunc(r + dy, c + dx, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas + dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = size - 8; i < size; i++) {
    setFunc(8, i, false);
    setFunc(i, 8, false);
  }
  setFunc(size - 8, 8, true); // Dark module (4*v + 9, 8)

  // Version info blocks (Versions 7+)
  if (spec.v >= 7) {
    const vBits = computeVersionBits(spec.v);
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, modules, isFunction };
}

function drawFormatBits(modules, size, maskIndex) {
  // EC Level L = 0b01; bit 14 is MSB, bit 0 is LSB (ISO/IEC 18004 Figure 25)
  const bits = computeFormatBits(0b01, maskIndex);
  const bitAt = (pos) => (bits >>> pos) & 1;

  // Copy 1: around top-left finder
  // Row 8: cols 0..5, 7, 8 -> bits 14..7
  for (let i = 0; i <= 5; i++) modules[8][i] = bitAt(14 - i);
  modules[8][7] = bitAt(8);
  modules[8][8] = bitAt(7);
  // Col 8: rows 7, 5..0 -> bits 6..0
  modules[7][8] = bitAt(6);
  for (let i = 0; i <= 5; i++) modules[5 - i][8] = bitAt(5 - i);

  // Copy 2: bottom-left col 8 (bits 14..8) & top-right row 8 (bits 7..0)
  for (let i = 0; i < 7; i++) modules[size - 1 - i][8] = bitAt(14 - i);
  for (let i = 0; i < 8; i++) modules[8][size - 8 + i] = bitAt(7 - i);
}

const MASK_FNS = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (_, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
];

function evaluatePenalty(modules, size) {
  let penalty = 0;
  // Rule 1: runs of 5+ same-color modules
  for (let r = 0; r < size; r++) {
    let runRow = 1;
    let runCol = 1;
    for (let c = 1; c < size; c++) {
      if (modules[r][c] === modules[r][c - 1]) {
        runRow++;
        if (runRow === 5) penalty += 3;
        else if (runRow > 5) penalty += 1;
      } else {
        runRow = 1;
      }
      if (modules[c][r] === modules[c - 1][r]) {
        runCol++;
        if (runCol === 5) penalty += 3;
        else if (runCol > 5) penalty += 1;
      } else {
        runCol = 1;
      }
    }
  }
  // Rule 2: 2x2 blocks
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        penalty += 3;
      }
    }
  }
  // Rule 4: dark ratio balance
  let dark = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) dark += modules[r][c];
  }
  const percent = (dark * 100) / (size * size);
  penalty += Math.floor(Math.abs(percent - 50) / 5) * 10;
  return penalty;
}

/**
 * Generate a QR Code matrix for a UTF-8 string.
 * Returns { version, size, mask, modules: Uint8Array[] }.
 */
export function generateQRCodeMatrix(text) {
  const bytes = new TextEncoder().encode(String(text || ''));
  const { spec, dataCapacity } = chooseVersion(bytes.length);
  const dataCodewords = encodeDataCodewords(bytes, spec.v, dataCapacity);
  const fullCodewords = interleaveCodewords(dataCodewords, spec);

  const { size, modules: baseModules, isFunction } = buildBaseMatrix(spec);

  // Place data bits in 2-column zig-zag from right to left, skipping column 6
  const dataBits = [];
  for (const cw of fullCodewords) {
    for (let b = 7; b >= 0; b--) dataBits.push((cw >>> b) & 1);
  }

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (isFunction[r][c]) continue;
        baseModules[r][c] = bitIdx < dataBits.length ? dataBits[bitIdx++] : 0;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and choose the lowest penalty
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = null;

  for (let maskIdx = 0; maskIdx < 8; maskIdx++) {
    const candidate = baseModules.map((row) => new Uint8Array(row));
    const maskFn = MASK_FNS[maskIdx];
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunction[r][c] && maskFn(r, c)) {
          candidate[r][c] ^= 1;
        }
      }
    }
    drawFormatBits(candidate, size, maskIdx);
    const pen = evaluatePenalty(candidate, size);
    if (pen < bestPenalty) {
      bestPenalty = pen;
      bestMask = maskIdx;
      bestModules = candidate;
    }
  }

  return {
    version: spec.v,
    size,
    mask: bestMask,
    modules: bestModules
  };
}

/**
 * Render a QR code matrix into a crisp, self-contained SVG string (offline, zero APIs).
 */
export function renderQRCodeSVG(text, options = {}) {
  const quietZone = options.quietZone ?? 4;
  const fg = options.fg ?? '#000000';
  const bg = options.bg ?? '#FFFFFF';
  const pixelSize = options.size ?? 192;

  const qr = generateQRCodeMatrix(text);
  const viewSize = qr.size + quietZone * 2;
  const paths = [];

  for (let r = 0; r < qr.size; r++) {
    for (let c = 0; c < qr.size; c++) {
      if (qr.modules[r][c]) {
        paths.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return {
    ...qr,
    svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${viewSize} ${viewSize}" width="${pixelSize}" height="${pixelSize}" shape-rendering="crispEdges" role="img" aria-label="QR Code"><rect width="${viewSize}" height="${viewSize}" fill="${bg}"/><path d="${paths.join('')}" fill="${fg}"/></svg>`
  };
}
