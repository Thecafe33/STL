// Dựng trang chấm mù (tiêu chí 9): node tools/clone-cham-mu.mjs <thư mục nghiệm thu> <kết quả --json của clone-accept, 1 cặp> <ra.html>
// 100 ca bốc theo seed cố định từ tập nghiệm thu, mỗi cảnh đích một ca. Mỗi ca hiện ảnh đích và hai kết quả (1.10.3 / hiện hành) xáo vị trí.
// Trang chạy hoàn toàn trên máy, không gửi gì đi; chấm xong tải tệp kết quả .json. Ảnh CC BY 2.0, ghi nguồn cuối trang – không đưa trang vào Git.
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import * as F from '../js/lutfit.js';
import PRIOR from '../js/lutprior.js';
const [dir, json, out] = process.argv.slice(2), N = 33, meta = JSON.parse(fs.readFileSync(path.join(dir, 'meta.json')));
let s = 20261225; const rnd = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const rows = JSON.parse(fs.readFileSync(json)).rows, by = {}; for (const r of rows) (by[r.dich] ||= []).push(r);
const ids = Object.keys(by).sort(); for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
const img = (k) => ({ px: new Uint8ClampedArray(fs.readFileSync(path.join(dir, k + '.rgba'))), w: meta[k][0], h: meta[k][1] });
const look = (lut, px) => { const o = [0, 0, 0], q = new Uint8ClampedArray(px.length); for (let i = 0; i < px.length; i += 4) { F.lutAt(lut, N, px[i] / 255, px[i + 1] / 255, px[i + 2] / 255, o); for (let c = 0; c < 3; c++) q[i + c] = o[c] * 255 + 0.5; q[i + 3] = 255; } return q; };
const tmp = fs.mkdtempSync(path.join(dir, 'mu-')), cases = [], cc = Object.fromEntries(JSON.parse(fs.readFileSync(new URL('./clone-accept-canh.json', import.meta.url))).canh.map((c) => [c.id, c]));
ids.slice(0, 100).forEach((id, i) => {
  const r = by[id][Math.floor(rnd() * by[id].length)], lut = new Uint8ClampedArray(fs.readFileSync(path.join(dir, `lut_${r.lut}.rgba`))), A = img(r.hoc[0] + '_640'), FA = { px: look(lut, A.px), w: A.w, h: A.h }, p = F.pairSamples(A, FA, { dx: 0, dy: 0 }), at = PRIOR.names.indexOf(r.lut);
  const B = img(id + '_360'), cu = F.fitLut(p.src, p.dst, { v1: true, n: N }), moi = F.fitLut(p.src, p.dst, { n: N, prior: { ...PRIOR, skip: at >= 0 ? PRIOR.fams[at] : null } }), dao = rnd() < 0.5;
  const w = (k, d) => fs.writeFileSync(path.join(tmp, `${i}_${k}.rgba`), d);
  w('d', look(lut, B.px)); w('a', look(dao ? moi : cu, B.px)); w('b', look(dao ? cu : moi, B.px));
  cases.push({ w: B.w, h: B.h, k: dao ? 1 : 0, id, lut: r.lut, tg: cc[id].author, url: cc[id].url });
});
fs.writeFileSync(path.join(tmp, 'cases.json'), JSON.stringify(cases));
execFileSync('python3', [new URL('./clone_cham_mu.py', import.meta.url).pathname, tmp, out], { stdio: 'inherit' });
fs.rmSync(tmp, { recursive: true });
