// node --experimental-default-type=module tests/match-skin.mjs
import assert from 'node:assert/strict';
import { matchLut, regionCurves } from '../js/colormatch.js';

const stats = (bin, a = 0.04) => Array.from({ length: 4 }, (_, k) =>
  Array.from({ length: 8 }, (_, j) => ({ w: k === 0 && j === bin ? 0.02 : 0, a, b: 0, c: a })));
const pre = stats(4), post = stats(4, 0.06);
const { curves, info } = regionCurves(pre, post, stats(6), { skinLight: 1 });
assert.ok(curves[128 * 4] > 128 && curves[128 * 4] <= 144);
assert.ok(Math.abs(info[0][4].g * 0.06 + info[0][4].da - 0.044) < 1e-6);
const empty = regionCurves(pre, post, stats(-1), { skinLight: 1 }).curves;
for (let i = 0; i < 256; i++) {
  assert.equal(empty[i * 4], i);
  if (i) assert.ok(curves[i * 4] >= curves[(i - 1) * 4]);
  for (let row = 1; row < 4; row++) assert.equal(curves[(row * 256 + i) * 4], i);
}
const img = Object.assign(new Uint8ClampedArray(96 * 96 * 4), { w: 96, h: 96 });
for (let i = 0; i < 96 * 96; i++) {
  const x = (i * 13 % 97) + 80;
  img.set([x + 30, x, x + 2, 255], i * 4);
}
assert.ok(matchLut(img, img).info.ident);
const ref = Object.assign(img.map((v,i) => i % 4 === 0 ? v + 30 : v), { w: 96, h: 96 });
assert.equal(matchLut(img, ref).info.crossScene, 0);
// Khác bố cục, nhiều đỏ hơn. Kiểm tra nút LUT gần màu má.
ref.w = 144; ref.h = 64;
const lut = matchLut(img, ref);
assert.equal(lut.info.crossScene, 1);
const idx = 4 * (18 * 33 * 33 + 18 * 33 + 22);
assert.ok(lut[idx] - lut[idx + 1] <= 44);
