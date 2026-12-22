// Bộ hồi quy Clone LUT.
// Chuẩn bị dữ liệu:  python3 tools/clone_bench_prep.py <thư mục> [--p3]
// Chạy:              node tools/clone-bench.mjs <thư mục> [--v1 | --khong-tien-nghiem] [--nhieu-cap] [--json kết-quả.json] [--baseline mốc.json] [--opt '{"bal":0}']
//
// Chế độ Nhanh (mặc định): 7 LUT × 2 chiều (A = sample-thumb ↔ B = grace_hopper), 14 ca.
//   Học ở ảnh cao ≤ 640 px, giữ riêng điểm có chỉ số chia 5 dư 4, đo trên toàn cảnh còn lại ở 360 px.
// Chế độ nhiều cặp (--nhieu-cap): cảnh đích luôn nằm ngoài dữ liệu học; thêm cặp có trời xanh hoặc không có trời
//   để đo tác dụng của độ phủ. Báo riêng, không thay điểm chế độ Nhanh.
// MAE = tổng |ΔR|+|ΔG|+|ΔB| / (3 · số điểm), thang 0–255. Ảnh đích tạo bằng LUT 33³ nội suy tam tuyến tính, làm tròn 8 bit.
// --baseline: so từng ca và từng chỉ số với một lần chạy đã lưu (--json); có ca xấu đi thì thoát với mã 1.
// Mốc đã khoá (dữ liệu --p3): tools/clone-bench-moc/p3-{nhanh,nhieu-cap}-{1.10.3,1.10.6}.json – chỉ có số và mã băm, không có ảnh.
import fs from 'fs';
import path from 'path';

const args = process.argv.slice(2), flag = (k) => args.includes(k), val = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const valued = new Set(['--json', '--baseline', '--opt']);
const dir = args.find((a, i) => !a.startsWith('--') && !valued.has(args[i - 1])) || '.';
const F = await import(new URL('../js/lutfit.js', import.meta.url));
const OPT = { ...(flag('--v1') ? { v1: true } : {}), ...JSON.parse(val('--opt') || '{}') };
const meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'))), N = 33;
const manifest = fs.existsSync(path.join(dir, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'))) : null;
const load = (k) => new Uint8ClampedArray(fs.readFileSync(path.join(dir, k + '.rgba')));
const img = (k) => ({ px: load(k), w: meta[k][0], h: meta[k][1] });
const look = (lut, px) => { const o = [0, 0, 0], out = new Uint8ClampedArray(px.length); for (let i = 0; i < px.length; i += 4) { F.lutAt(lut, N, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, o); out[i] = Math.round(o[0] * 255); out[i + 1] = Math.round(o[1] * 255); out[i + 2] = Math.round(o[2] * 255); out[i + 3] = 255; } return out; };
const mae = (a, b, mask) => { let s = 0, n = 0; for (let i = 0, p = 0; i < a.length; i += 4, p++) { if (mask && !mask[p]) continue; s += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]); n += 3; } return n ? s / n : 0; };
const pick = (arr, I) => { const o = new Float32Array(I.length * 3); I.forEach((i, k) => { o[3 * k] = arr[3 * i]; o[3 * k + 1] = arr[3 * i + 1]; o[3 * k + 2] = arr[3 * i + 2]; }); return o; };
// mặt nạ điểm của ảnh đích nằm ở vùng màu chưa có trong dữ liệu học (cùng quy tắc với cảnh báo trong app)
const uncoveredMask = (grid, px, minCount = 3) => { const { d, n } = grid, m = new Uint8Array(px.length / 4); for (let i = 0, p = 0; i < px.length; i += 4, p++) { const r = Math.round((px[i] / 255) * (n - 1)), g = Math.round((px[i + 1] / 255) * (n - 1)), b = Math.round((px[i + 2] / 255) * (n - 1)); m[p] = d[(b * n + g) * n + r] < minCount ? 1 : 0; } return m; };
const ramps = [['xám', [1, 1, 1]], ['da', [1, 0.78, 0.62]], ['trời', [0.45, 0.65, 1]], ['lá', [0.5, 0.8, 0.35]]].map(([k, c]) => { const r = new Uint8ClampedArray(256 * 4); for (let i = 0; i < 256; i++) r.set([i * c[0], i * c[1], i * c[2], 255], i * 4); return [k, r]; });
const inversion = (t, o) => { let worst = 0; for (let c = 0; c < 3; c++) { let run = 0; for (let i = 1; i < 256; i++) { const dt = t[i * 4 + c] - t[(i - 1) * 4 + c], d = o[i * 4 + c] - o[(i - 1) * 4 + c]; if (dt >= 0 && d < 0) { run -= d; worst = Math.max(worst, run); } else run = 0; } } return worst; };
const LUTS = ['S1', 'S2', 'S3', 'X1', 'Icam', 'Gx7', 'OTTD_Matcha'];
const samplesOf = (key, lut) => { const A = img(key + '_640'), FA = { px: look(lut, A.px), w: A.w, h: A.h }, off = F.align(A, FA, 8); return F.pairSamples(A, FA, off); };

function measure(row, res, lut, trainSrc, B) {
  const fit = res.rgba || res;
  if (res.unsure) { const u = F.unsureColors(res.unsure, B.px); row.bat_dong = u.mean; row.bat_dong_tl = u.u; }
  if (res.risk) row.uoc_tinh = F.estimateError(res.risk, F.coverageGrid(trainSrc), fit, N, B.px).e;
  const tgt = look(lut, B.px), out = look(fit, B.px), unc = uncoveredMask(F.coverageGrid(trainSrc), B.px);
  const cov = unc.map((v) => 1 - v);
  Object.assign(row, { anh_moi: mae(out, tgt), giu_nguyen: mae(B.px, tgt), chua_phu: unc.reduce((s, v) => s + v, 0) / unc.length, mae_chua_phu: mae(out, tgt, unc), mae_da_phu: mae(out, tgt, cov) });
  for (const [k, r] of ramps) { const t = look(lut, r), o = look(fit, r); row['mae_' + k] = mae(o, t); row['dao_' + k] = inversion(t, o); }
  return row;
}

// như app: bản mới tính thêm bản đồ bất đồng để cảnh báo (bản 1.10.3 không có)
const INFO = OPT.v1 ? {} : { info: true };
// Bản 1.11 dùng tiên nghiệm học từ looks/. LUT đang thử cũng nằm trong looks/, nên luôn loại CẢ HỌ của nó khỏi tiên nghiệm;
// không loại thì điểm đo là giả. --khong-tien-nghiem: bộ giải 1.10.6.
const PRIOR = OPT.v1 || flag('--khong-tien-nghiem') ? null : (await import('../js/lutprior.js')).default;
const lofo = (L) => (PRIOR ? { prior: { ...PRIOR, skip: PRIOR.fams[PRIOR.names.indexOf(L)] } } : {});
const rows = [];
if (!flag('--nhieu-cap')) {
  for (const L of LUTS) {
    const lut = load('lut_' + L);
    for (const [a, b] of [['samp', 'grace'], ['grace', 'samp']]) {
      const B = img(b + '_360'), t0 = performance.now(), s = samplesOf(a, lut), tr = [], te = [];
      for (let i = 0; i < s.n; i++) (i % 5 === 4 ? te : tr).push(i);
      const src = pick(s.src, tr), res = F.fitLut(src, pick(s.dst, tr), { n: N, ...INFO, ...lofo(L), ...OPT }), ms = performance.now() - t0, fit = res.rgba || res;
      rows.push(measure({ id: `${L} ${a}→${b}`, lut: L, chieu: `${a}→${b}`, giu_lai: F.pairError(fit, N, pick(s.src, te), pick(s.dst, te)), ms }, res, lut, src, B));
    }
  }
} else {
  const sets = [[], ['sky1'], ['sky2'], ['sky1', 'sky2'], ['nosky1'], ['nosky2'], ['nosky1', 'nosky2']].filter((x) => x.every((k) => meta[k + '_640']));
  for (const L of LUTS) {
    const lut = load('lut_' + L), cache = {};
    const S = (k) => (cache[k] ||= samplesOf(k, lut));
    for (const [a, b] of [['samp', 'grace'], ['grace', 'samp']]) for (const extra of sets) {
      const keys = [a, ...extra], B = img(b + '_360'), t0 = performance.now();
      const cat = (f) => { const parts = keys.map((k) => S(k)[f]), o = new Float32Array(parts.reduce((s, p) => s + p.length, 0)); let off = 0; for (const p of parts) { o.set(p, off); off += p.length; } return o; };
      const src = cat('src'), res = F.fitLut(src, cat('dst'), { n: N, ...INFO, ...lofo(L), ...OPT });
      rows.push(measure({ id: `${L} ${keys.join('+')}→${b}`, lut: L, chieu: `${keys.join('+')}→${b}`, them: extra.join('+') || '–', giu_lai: 0, ms: performance.now() - t0 }, res, lut, src, B));
    }
  }
}

const f2 = (x) => x.toFixed(2), avg = (rs, k) => rs.reduce((s, r) => s + r[k], 0) / rs.length, sum = (rs, k) => rs.reduce((s, r) => s + r[k], 0);
const rank = (E, p) => E[Math.min(E.length - 1, Math.ceil(p * E.length) - 1)];
for (const r of rows) console.log(`${r.id.padEnd(30)} ảnh mới ${f2(r.anh_moi).padStart(6)} (đã phủ ${f2(r.mae_da_phu)} · chưa phủ ${f2(r.mae_chua_phu)} · ${(r.chua_phu * 100).toFixed(1)}%)${r.uoc_tinh != null ? ` · ước tính ${f2(r.uoc_tinh)}` : ''} · giữ nguyên ${f2(r.giu_nguyen).padStart(6)}${flag('--nhieu-cap') ? '' : ` · giữ lại ${r.giu_lai.toFixed(4)}`} · ${Math.round(r.ms)} ms`);
const summary = (rs) => { const E = rs.map((r) => r.anh_moi).sort((a, b) => a - b); return { tb: avg(rs, 'anh_moi'), trung_vi: rank(E, 0.5), p95: rank(E, 0.95), max: E[E.length - 1], duoi5: rs.filter((r) => r.anh_moi < 5).length, n: rs.length, giu_lai: avg(rs, 'giu_lai'), ms: avg(rs, 'ms') }; };
const sm = summary(rows);
console.log(`\n${flag('--v1') ? 'Bộ giải cũ (1.10.3)' : 'Bộ giải hiện hành'} · ${flag('--nhieu-cap') ? 'nhiều cặp' : 'Nhanh'} · ${rows.length} ca · ${manifest ? manifest.chuyen_mau : 'không có manifest'}`);
console.log(`Ảnh mới: TB ${sm.tb.toFixed(4)} · trung vị ${f2(sm.trung_vi)} · P95 ${f2(sm.p95)} · max ${f2(sm.max)} · dưới 5: ${sm.duoi5}/${sm.n}`);
if (!flag('--nhieu-cap')) console.log(`Giữ lại (cùng cảnh): ${sm.giu_lai.toFixed(4)} · Dải: ${ramps.map(([k]) => `${k} MAE ${f2(avg(rows, 'mae_' + k))} đảo ${sum(rows, 'dao_' + k).toFixed(1)}`).join(' · ')}`);
else for (const ex of [...new Set(rows.map((r) => r.them))]) { const rs = rows.filter((r) => r.them === ex), g = rs.filter((r) => r.lut === 'Gx7' && r.chieu.startsWith('samp')); console.log(`  thêm ${ex.padEnd(14)} TB ${f2(avg(rs, 'anh_moi'))} · max ${f2(summary(rs).max)} · dưới 5 ${summary(rs).duoi5}/${rs.length} · chưa phủ TB ${(avg(rs, 'chua_phu') * 100).toFixed(1)}% · Gx7 samp→grace ${g.length ? f2(g[0].anh_moi) : '–'}`); }
console.log(`Thời gian học TB ${Math.round(sm.ms)} ms/cặp (máy chạy bộ thử)`);
// cảnh báo của app theo sai số ước tính, so với cảnh báo theo độ phủ: bỏ sót ca sai > 6, báo nhầm ca sai < 5
if (rows[0].uoc_tinh != null) {
  const bad = rows.filter((r) => r.anh_moi > 6), ok = rows.filter((r) => r.anh_moi < 5), rate = (f) => `bỏ sót ${bad.filter((r) => !f(r)).length}/${bad.length} · báo nhầm ${ok.filter(f).length}/${ok.length}`;
  console.log(`Cảnh báo nhẹ: ${rate((r) => r.uoc_tinh > F.RISK.warn)} | mạnh: ${rate((r) => r.uoc_tinh > F.RISK.strong)} · độ phủ > 10%: ${rate((r) => r.chua_phu > 0.1)} | > 30%: ${rate((r) => r.chua_phu > 0.3)}`);
}
if (val('--json')) fs.writeFileSync(val('--json'), JSON.stringify({ che_do: flag('--nhieu-cap') ? 'nhieu-cap' : 'nhanh', opt: OPT, manifest, tom_tat: sm, rows }, null, 1));

// so với mốc: chỉ số càng thấp càng tốt; MAE cho phép sai số làm tròn 0,005, độ đảo chiều so đúng từng mức
if (val('--baseline')) {
  const base = JSON.parse(fs.readFileSync(val('--baseline'))), byId = new Map(base.rows.map((r) => [r.id, r])), bad = [];
  if (base.manifest && manifest && JSON.stringify(base.manifest.tep) !== JSON.stringify(manifest.tep)) bad.push('Dữ liệu đầu vào khác mốc (mã băm trong manifest không khớp)');
  for (const r of rows) {
    const b = byId.get(r.id); if (!b) { bad.push(`${r.id}: không có trong mốc`); continue; }
    for (const k of Object.keys(r)) {
      if (['id', 'lut', 'chieu', 'them', 'ms', 'giu_nguyen', 'chua_phu', 'bat_dong', 'bat_dong_tl', 'uoc_tinh'].includes(k) || typeof r[k] !== 'number' || typeof b[k] !== 'number') continue;
      const tol = k.startsWith('dao_') ? 0 : 0.005;
      if (r[k] > b[k] + tol) bad.push(`${r.id}: ${k} ${b[k].toFixed(3)} → ${r[k].toFixed(3)}`);
    }
  }
  for (const r of base.rows) if (!rows.find((x) => x.id === r.id)) bad.push(`${r.id}: thiếu trong lần chạy này`);
  const bs = base.tom_tat;
  if (bs) for (const k of ['tb', 'p95', 'max']) if (sm[k] > bs[k] + 0.005) bad.push(`tóm tắt ${k}: ${bs[k].toFixed(3)} → ${sm[k].toFixed(3)}`);
  if (bs && sm.duoi5 < bs.duoi5) bad.push(`tóm tắt số ca dưới 5: ${bs.duoi5} → ${sm.duoi5}`);
  console.log(`\nSo với mốc ${val('--baseline')}: ${bad.length ? bad.length + ' chỉ số xấu đi – CHẶN' : 'không có chỉ số nào xấu đi'}`);
  for (const b of bad) console.log('  ✗ ' + b);
  if (bad.length) process.exitCode = 1;
}
