// Bộ hồi quy Clone LUT (chế độ Nhanh: 1 cặp Trước/Sau → áp lên cảnh khác).
// Chuẩn bị dữ liệu:  python3 tools/clone_bench_prep.py <thư mục>
// Chạy:              node tools/clone-bench.mjs <thư mục> [--v1] [--json kết-quả.json] [--opt '{"bal":0}']
// 7 LUT (S1 S2 S3 X1 Icam Gx7 OTTD_Matcha) × 2 chiều (grace_hopper ↔ sample-thumb).
// Học ở ảnh cao ≤ 640 px, giữ riêng điểm có chỉ số chia 5 dư 4, đo trên toàn cảnh còn lại ở 360 px.
// MAE = tổng |ΔR|+|ΔG|+|ΔB| / (3 · số điểm), thang 0–255. Ảnh đích tạo bằng LUT 33³ nội suy tam tuyến tính.
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2), dir = args.find((a) => !a.startsWith('--') && !a.startsWith('{')) || '.';
const flag = (k) => args.includes(k), val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const F = await import(new URL('../js/lutfit.js', import.meta.url));
const OPT = { ...(flag('--v1') ? { v1: true } : {}), ...JSON.parse(val('--opt') || '{}') };
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'))), N = 33;
const load = (k) => new Uint8ClampedArray(fs.readFileSync(path.join(dir, k + '.rgba')));
const img = (k) => ({ px: load(k), w: meta[k][0], h: meta[k][1] });
const look = (lut, px) => { const o = [0, 0, 0], out = new Uint8ClampedArray(px.length); for (let i = 0; i < px.length; i += 4) { F.lutAt(lut, N, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, o); out[i] = Math.round(o[0] * 255); out[i + 1] = Math.round(o[1] * 255); out[i + 2] = Math.round(o[2] * 255); out[i + 3] = 255; } return out; };
const mae = (a, b) => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; } return s / n; };
const pick = (arr, I) => { const o = new Float32Array(I.length * 3); I.forEach((i, k) => { o[3 * k] = arr[3 * i]; o[3 * k + 1] = arr[3 * i + 1]; o[3 * k + 2] = arr[3 * i + 2]; }); return o; };
// dải kiểm tra: xám và ba dải màu tăng dần (da, trời, lá) – đo MAE và độ sâu đảo chiều khi đích đơn điệu
const ramps = [['xám', [1, 1, 1]], ['da', [1, 0.78, 0.62]], ['trời', [0.45, 0.65, 1]], ['lá', [0.5, 0.8, 0.35]]].map(([k, c]) => { const r = new Uint8ClampedArray(256 * 4); for (let i = 0; i < 256; i++) r.set([i * c[0], i * c[1], i * c[2], 255], i * 4); return [k, r]; });
const inversion = (t, o) => { let worst = 0; for (let c = 0; c < 3; c++) { let run = 0; for (let i = 1; i < 256; i++) { const dt = t[i * 4 + c] - t[(i - 1) * 4 + c], d = o[i * 4 + c] - o[(i - 1) * 4 + c]; if (dt >= 0 && d < 0) { run -= d; worst = Math.max(worst, run); } else run = 0; } } return worst; };

const rows = [];
for (const L of ['S1', 'S2', 'S3', 'X1', 'Icam', 'Gx7', 'OTTD_Matcha']) {
  const lut = load('lut_' + L);
  for (const [a, b] of [['grace', 'samp'], ['samp', 'grace']]) {
    const A = img(a + '_640'), B = img(b + '_360'), FA = { px: look(lut, A.px), w: A.w, h: A.h };
    const t0 = performance.now();
    const off = F.align(A, FA, 8), s = F.pairSamples(A, FA, off), tr = [], te = [];
    for (let i = 0; i < s.n; i++) (i % 5 === 4 ? te : tr).push(i);
    const fit = F.fitLut(pick(s.src, tr), pick(s.dst, tr), { n: N, ...OPT });
    const ms = performance.now() - t0, tgt = look(lut, B.px);
    const row = { lut: L, chieu: `${a}→${b}`, giu_lai: F.pairError(fit, N, pick(s.src, te), pick(s.dst, te)), anh_moi: mae(look(fit, B.px), tgt), giu_nguyen: mae(B.px, tgt), chua_phu: F.uncovered(F.coverageGrid(pick(s.src, tr)), B.px), ms };
    for (const [k, r] of ramps) { const t = look(lut, r), o = look(fit, r); row['mae_' + k] = mae(o, t); row['dao_' + k] = inversion(t, o); }
    rows.push(row);
  }
}
const f2 = (x) => x.toFixed(2), avg = (k) => rows.reduce((s, r) => s + r[k], 0) / rows.length, sum = (k) => rows.reduce((s, r) => s + r[k], 0);
for (const r of rows) console.log(`${r.lut.padEnd(12)} ${r.chieu.padEnd(12)} ảnh mới ${f2(r.anh_moi).padStart(6)} · giữ nguyên ${f2(r.giu_nguyen).padStart(6)} · giữ lại ${r.giu_lai.toFixed(4)} · xám ${f2(r.mae_xám)} · chưa phủ ${(r.chua_phu * 100).toFixed(1)}% · ${Math.round(r.ms)} ms`);
const E = rows.map((r) => r.anh_moi).sort((a, b) => a - b), rank = (p) => E[Math.min(E.length - 1, Math.ceil(p * E.length) - 1)];
console.log(`\n${flag('--v1') ? 'Bộ giải cũ (1.10.3)' : 'Bộ giải hiện hành'} · ${rows.length} ca`);
console.log(`Ảnh mới: TB ${avg('anh_moi').toFixed(4)} · trung vị ${f2(rank(0.5))} · P95 ${f2(rank(0.95))} · max ${f2(E[E.length - 1])} · dưới 5: ${rows.filter((r) => r.anh_moi < 5).length}/${rows.length}`);
console.log(`Giữ lại (cùng cảnh): ${avg('giu_lai').toFixed(4)} · Dải: ${ramps.map(([k]) => `${k} MAE ${f2(avg('mae_' + k))} đảo ${sum('dao_' + k).toFixed(1)}`).join(' · ')}`);
console.log(`Thời gian học TB ${Math.round(avg('ms'))} ms/cặp (máy chạy bộ thử)`);
if (val('--json')) fs.writeFileSync(val('--json'), JSON.stringify({ opt: OPT, rows }, null, 1));
