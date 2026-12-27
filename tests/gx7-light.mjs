import assert from 'node:assert/strict';
globalThis.self = new EventTarget(); // native.js đăng ký listener của worker khi chạy ngoài window
const { lightMap, P } = await import('../js/ai/light.js');

// Một vật hẹp trước cánh tay và một bậc độ sâu ngay sát biên người.
const w = 160, h = 100, n = w * h;
const seg = { w, h, data: new Uint8ClampedArray(n * 4) };
const depth = { data: new Float32Array(n) };
for (let i = 0; i < n; i++) {
  const x = i % w;
  const person = x >= 30 && x < 130;
  depth.data[i] = x === 70 ? 1.5 : person ? 1 : 0.4;
  if (person) seg.data.set([255, 255, 0, 0], i * 4);
}
const { data } = lightMap(depth, seg);
const legacy = lightMap(depth, seg, { ...P, shadow: 0.85 });
assert.ok(legacy.data.some((v, i) => i % 4 === 2 && v > 0));
for (let i = 0; i < n; i++) {
  assert.equal(data[4 * i + 2], 0);
  const stops = (data[4 * i] / 255 - 0.5) * 8;
  assert.ok(stops >= -0.21 && stops <= 0.26);
}
