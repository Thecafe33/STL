// Nghiệm thu Clone LUT trên cảnh độc lập (chuẩn bị bằng tools/clone_accept_prep.py).
// node tools/clone-accept.mjs <thư mục> [--cap 1|3|5] [--moi-canh 5] [--json f]
// Mỗi cảnh đích được áp LUT học từ (các) cảnh khác bốc ngẫu nhiên theo seed cố định; cùng cặp học cho cả ba bộ giải:
//   cu = 1.10.3 · truoc = 1.10.6 · moi = hiện hành (tiên nghiệm luôn loại cả họ của LUT đang thử; LUT ngoài dùng trọn tiên nghiệm).
// Tập này CHỈ để nghiệm thu: không chỉnh tham số theo kết quả ở đây. Nếu đã chỉnh, phải lập tập mới.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Worker, isMainThread, workerData, parentPort } from 'worker_threads';
import * as F from '../js/lutfit.js';
import PRIOR from '../js/lutprior.js';

const argv = isMainThread ? process.argv.slice(2) : workerData, dir = argv[0], val = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; }, N = 33;
const file = (f) => fs.readFileSync(path.join(dir, f)), meta = JSON.parse(file('meta.json'));
const img = (k) => ({ px: new Uint8ClampedArray(file(k + '.rgba')), w: meta[k][0], h: meta[k][1] });
const look = (lut, px) => { const o = [0, 0, 0], out = new Uint8ClampedArray(px.length); for (let i = 0; i < px.length; i += 4) { F.lutAt(lut, N, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, o); for (let c = 0; c < 3; c++) out[i + c] = o[c] * 255 + 0.5; out[i + 3] = 255; } return out; };
const mae = (a, b, m) => { let s = 0, n = 0; for (let i = 0; i < a.length; i += 4) if (!m || m[i >> 2]) { s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; } return n ? s / n : null; };
const KHONG_DA = new Set(JSON.parse(fs.readFileSync(new URL('./clone-accept-canh.json', import.meta.url))).bo_mat_na || []);

if (!isMainThread) {
  parentPort.on('message', ([i, c]) => {
    const lut = new Uint8ClampedArray(file(`lut_${c.lut}.rgba`)), tr = { s: [], d: [] }, te = { s: [], d: [] };
    for (const k of c.hoc) { const A = img(k + '_640'), FA = { px: look(lut, A.px), w: A.w, h: A.h }, s = F.pairSamples(A, FA, F.align(A, FA, 2)); for (let q = 0; q < s.n; q++) { const T = q % 5 === 4 ? te : tr; for (let a = 0; a < 3; a++) { T.s.push(s.src[3 * q + a]); T.d.push(s.dst[3 * q + a]); } } }
    const src = Float32Array.from(tr.s), dst = Float32Array.from(tr.d), B = img(c.dich + '_360').px, T = look(lut, B), mf = path.join(dir, `mask_${c.dich}.bin`), da = fs.existsSync(mf) && !KHONG_DA.has(c.dich) ? file(`mask_${c.dich}.bin`) : null;
    const at = PRIOR.names.indexOf(c.lut), prior = { ...PRIOR, skip: at >= 0 ? PRIOR.fams[at] : null }, r = { ...c, giu_nguyen: mae(B, T) };
    const moi = F.fitLut(src, dst, { n: N, prior, info: true }), cov = F.coverageGrid(src);
    for (const [k, l] of [['cu', F.fitLut(src, dst, { v1: true, n: N })], ['truoc', F.fitLut(src, dst, { n: N })], ['moi', moi.rgba]]) { const o = look(l, B); r[k] = mae(o, T); r['giu_lai_' + k] = F.pairError(l, N, te.s, te.d); if (da) r['da_' + k] = mae(o, T, da); }
    const e = F.estimateError(moi.risk, cov, moi.rgba, N, B); r.uoc_tinh = e.e; r.chua_phu = e.u;
    parentPort.postMessage([i, r]);
  });
} else {
  const K = +val('--cap', 1), per = +val('--moi-canh', 5), ids = [...new Set(Object.keys(meta).map((k) => k.slice(0, -4)))];
  let s = 20261224 + K; const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const LUTS = ['S1', 'S2', 'S3', 'X1', 'Icam', 'Gx7', 'OTTD_Matcha', ...fs.readdirSync(dir).filter((f) => f.startsWith('lut_ngoai')).map((f) => f.slice(4, -5)).sort()], cases = [];
  ids.forEach((dich, i) => { for (let q = 0; q < per; q++) { const hoc = []; while (hoc.length < K) { const h = ids[Math.floor(rnd() * ids.length)]; if (h !== dich && !hoc.includes(h)) hoc.push(h); } cases.push({ dich, hoc, lut: LUTS[(i * per + q) % LUTS.length] }); } });
  const rows = []; let nx = 0, done = 0;
  await new Promise((ok, bad) => { for (let t = 0; t < os.cpus().length; t++) { const w = new Worker(new URL(import.meta.url), { workerData: argv }), go = () => (nx < cases.length ? w.postMessage([nx, cases[nx++]]) : w.terminate()); w.on('message', ([i, r]) => { rows[i] = r; if (++done === cases.length) ok(); go(); }); w.on('error', bad); go(); } });
  const pct = (a, p) => { const v = [...a].sort((x, y) => x - y); return v[Math.max(0, Math.ceil(p * v.length) - 1)]; }, avg = (a) => a.reduce((x, y) => x + y, 0) / a.length, f = (x) => x.toFixed(2);
  // khoảng tin cậy 95%: lấy mẫu lại theo cảnh đích, 10.000 lượt
  const boot = (g) => { const by = ids.map((d) => rows.filter((r) => r.dich === d).map(g).filter((x) => x != null)).filter((x) => x.length).map((x) => [x.reduce((p, q) => p + q, 0), x.length]), o = []; for (let t = 0; t < 10000; t++) { let a = 0, n = 0; for (let q = 0; q < by.length; q++) { const e = by[Math.floor(rnd() * by.length)]; a += e[0]; n += e[1]; } o.push(a / n); } return `[${f(pct(o, 0.025))}; ${f(pct(o, 0.975))}]`; };
  const line = (t, rs, p = '') => { for (const k of ['cu', 'truoc', 'moi']) { const a = rs.map((r) => r[p + k]).filter((x) => x != null); console.log(`${t.padEnd(16)} ${k.padEnd(6)} n=${a.length} TB ${f(avg(a))} · trung vị ${f(pct(a, 0.5))} · P95 ${f(pct(a, 0.95))} · max ${f(Math.max(...a))} · <5 ${(100 * a.filter((x) => x < 5).length / a.length).toFixed(1)}%`); } };
  console.log(`${ids.length} cảnh · ${rows.length} ca · ${K} cặp học`);
  line('Tất cả', rows); line('7 LUT cố định', rows.filter((r) => !r.lut.startsWith('ngoai'))); line('LUT ngoài', rows.filter((r) => r.lut.startsWith('ngoai')));
  line('Vùng da', rows, 'da_'); line('Giữ lại', rows, 'giu_lai_');
  const lang = rows.filter((r) => r.uoc_tinh <= F.RISK.warn); line('Không cảnh báo', lang);
  console.log(`KTC 95% · mới ${boot((r) => r.moi)} · mới − 1.10.3 ${boot((r) => r.moi - r.cu)} · mới − 1.10.6 ${boot((r) => r.moi - r.truoc)} · da: mới − 1.10.3 ${boot((r) => (r.da_moi == null ? null : r.da_moi - r.da_cu))}`);
  const bad = rows.filter((r) => r.moi > 6), okr = rows.filter((r) => r.moi < 5), rate = (g) => `bỏ sót ${bad.filter((r) => !g(r)).length}/${bad.length} · báo nhầm ${okr.filter(g).length}/${okr.length}`;
  console.log(`Cảnh báo nhẹ: ${rate((r) => r.uoc_tinh > F.RISK.warn)} | mạnh: ${rate((r) => r.uoc_tinh > F.RISK.strong)} | (độ phủ > 10%: ${rate((r) => r.chua_phu > 0.1)})`);
  if (val('--json')) fs.writeFileSync(val('--json'), JSON.stringify({ cap: K, rows: rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(3) : v]))) }));
}
