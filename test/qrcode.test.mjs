import test from 'node:test';
import assert from 'node:assert/strict';
import { generateQRCodeMatrix, renderQRCodeSVG, rsComputeRemainder } from '../src/qrcode.mjs';

test('Reed-Solomon GF(256) remainder matches known ISO/IEC 18004 test vector', () => {
  // Known Version 1-M/L style RS check: 16 data bytes + 10 EC bytes ("HELLO WORLD" ISO Annex I vector)
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  const ec = [...rsComputeRemainder(data, 10)];
  assert.deepEqual(ec, [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('generateQRCodeMatrix produces valid finder patterns, dark module, and version scaling', () => {
  const shortQr = generateQRCodeMatrix('https://nativetv.app/');
  assert.equal(shortQr.version, 2);
  assert.equal(shortQr.size, 25);

  // Verify top-left finder pattern 7x7 structure
  for (let r = 0; r < 7; r++) {
    for (let c = 0; c < 7; c++) {
      const expected = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) ? 1 : 0;
      assert.equal(shortQr.modules[r][c], expected, `Finder mismatch at (${r},${c})`);
    }
  }

  // Verify dark module at (size - 8, 8)
  assert.equal(shortQr.modules[shortQr.size - 8][8], 1);

  // Long signed HLS URL should cleanly scale to Version 7+ (with version info blocks)
  const longUrl = 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8?session=abc1234567890&token=xyz9876543210&profile=4k-hdr10-dv';
  const longQr = generateQRCodeMatrix(longUrl);
  assert.ok(longQr.version >= 7);
  assert.equal(longQr.size, longQr.version * 4 + 17);
});

test('renderQRCodeSVG returns crisp standalone SVG without external dependencies', () => {
  const { svg, size } = renderQRCodeSVG('https://apps.apple.com/app/id6810691537', { size: 184 });
  assert.ok(size >= 25);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /shape-rendering="crispEdges"/);
  assert.match(svg, /<path d="M/);
  assert.doesNotMatch(svg, /https?:\/\/[^"\s<>]*qr/i);
  assert.doesNotMatch(svg, /<image\b/i);
});
