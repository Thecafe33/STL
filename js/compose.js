// Bố cục ảnh: mẫu bố cục có sẵn, dò đường chân trời, vẽ lại nét ảnh mẫu, tính khung cắt khớp bố cục.
// Toạ độ mẫu chuẩn hoá theo khung cắt: x, y ∈ [0,1] (0,0 = góc trên trái).
// Tách riêng khỏi app.js để sau này dùng chung cho màn hình chụp ảnh (lớp phủ lên khung ngắm).

/**
 * subject: chỗ người đứng {x: tâm ngang, top: đỉnh đầu, bottom: chân} · horizon: độ cao chân trời
 * guides: đường gợi ý [x1,y1,x2,y2] · ratio: tỉ lệ rộng/cao gợi ý (null = giữ tỉ lệ đang chọn)
 */
const T3 = 1 / 3, G = 0.382;
export const PRESETS = [
  { id: 'p-trai', ten: 'Người trái', note: 'Người ở đường 1/3 trái, chân trời 1/3 trên – chừa trời phía người nhìn',
    subject: { x: T3, top: 0.24, bottom: 0.95 }, horizon: 0.36, guides: [[T3, 0, T3, 1], [0, 0.36, 1, 0.36]] },
  { id: 'p-phai', ten: 'Người phải', note: 'Người ở đường 1/3 phải, chân trời 1/3 trên',
    subject: { x: 1 - T3, top: 0.24, bottom: 0.95 }, horizon: 0.36, guides: [[1 - T3, 0, 1 - T3, 1], [0, 0.36, 1, 0.36]] },
  { id: 'p-giua', ten: 'Đối xứng', note: 'Người chính giữa, chân trời cắt ngang giữa – hợp cảnh cân đối, kiến trúc',
    subject: { x: 0.5, top: 0.18, bottom: 0.95 }, horizon: 0.5, guides: [[0.5, 0, 0.5, 1], [0, 0.5, 1, 0.5]] },
  { id: 'p-nua', ten: 'Nửa người', note: 'Chân dung nửa người, mắt nằm trên đường 1/3 trên',
    subject: { x: 0.5, top: 0.1, bottom: 1.25 }, horizon: 0.42, guides: [[0, T3, 1, T3]] },
  { id: 'p-canh', ten: 'Người nhỏ', note: 'Người nhỏ ở góc 1/3, cảnh chiếm phần lớn khung',
    subject: { x: T3, top: 0.5, bottom: 0.86 }, horizon: 0.62, guides: [[T3, 0, T3, 1], [0, 2 * T3, 1, 2 * T3]] },
  { id: 'p-troi', ten: 'Trời rộng', note: 'Chân trời ở 1/3 dưới – trời chiếm 2/3 khung',
    horizon: 2 * T3, guides: [[0, 2 * T3, 1, 2 * T3]] },
  { id: 'p-dat', ten: 'Đất rộng', note: 'Chân trời ở 1/3 trên – mặt nước, đồng cỏ chiếm 2/3 khung',
    horizon: T3, guides: [[0, T3, 1, T3]] },
  { id: 'p-vang', ten: 'Tỉ lệ vàng', note: 'Người và chân trời nằm trên các đường tỉ lệ vàng (0.382 / 0.618)',
    subject: { x: G, top: 0.22, bottom: 0.95 }, horizon: 1 - G, guides: [[G, 0, G, 1], [1 - G, 0, 1 - G, 1], [0, G, 1, G], [0, 1 - G, 1, 1 - G]] },
  { id: 'p-cheo', ten: 'Đường chéo', note: 'Đặt đường dẫn (đường đi, bờ biển…) theo đường chéo khung',
    guides: [[0, 1, 1, 0], [0, 0, 0.5, 0.5]], diag: true },
];

// ---------- dáng người minh hoạ (đơn vị: cao = 1, tâm ngang = 0) ----------
const BODY = [[0, 0.135], [0.07, 0.15], [0.14, 0.19], [0.17, 0.3], [0.17, 0.5], [0.12, 0.5], [0.11, 0.33], [0.1, 0.56], [0.09, 1],
  [0.025, 1], [0, 0.6], [-0.025, 1], [-0.09, 1], [-0.1, 0.56], [-0.11, 0.33], [-0.12, 0.5], [-0.17, 0.5], [-0.17, 0.3], [-0.14, 0.19], [-0.07, 0.15]];

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const f1 = (v) => (Math.round(v * 10) / 10).toString();

/** Lớp phủ SVG (nội dung bên trong thẻ <svg>) cho khung W×H px. mini = biểu tượng nhỏ trên thẻ chọn. */
export function overlaySVG(t, W, H, mini = false) {
  if (!t) return '';
  const sw = mini ? 1.2 : 1.5, out = [];
  if (t.sketch) out.push(`<image href="${esc(t.sketch)}" x="0" y="0" width="${f1(W)}" height="${f1(H)}" preserveAspectRatio="none" opacity="0.85"/>`);
  for (const [x1, y1, x2, y2] of t.guides || [])
    out.push(`<line x1="${f1(x1 * W)}" y1="${f1(y1 * H)}" x2="${f1(x2 * W)}" y2="${f1(y2 * H)}" class="cg" stroke-width="${mini ? 0.8 : 1}"/>`);
  if (t.horizon != null) {
    // angle: độ nghiêng chân trời của ảnh mẫu (độ, + = bên phải thấp hơn)
    const y = t.horizon * H, tilt = Math.tan((t.angle || 0) * Math.PI / 180) * W / 2;
    out.push(`<line x1="0" y1="${f1(y - tilt)}" x2="${f1(W)}" y2="${f1(y + tilt)}" class="ch" stroke-width="${sw}"/>`);
    if (!mini) out.push(`<text x="6" y="${f1(y - tilt - 6)}" class="ct">chân trời</text>`);
  }
  if (t.outline?.length) {
    for (const p of t.outline) out.push(`<path d="${pathD(p, W, H)}Z" class="cs" stroke-width="${sw + 0.5}"/>`);
  } else if (t.subject) {
    const s = t.subject, h = (s.bottom - s.top) * H, cx = s.x * W, y0 = s.top * H;
    const pts = BODY.map(([x, y]) => [cx + x * h, y0 + y * h]);
    out.push(`<path d="M${pts.map((p) => f1(p[0]) + ' ' + f1(p[1])).join('L')}Z" class="cs" stroke-width="${sw}"/>`);
    out.push(`<circle cx="${f1(cx)}" cy="${f1(y0 + 0.065 * h)}" r="${f1(0.062 * h)}" class="cs" stroke-width="${sw}"/>`);
  }
  return out.join('');
}
function pathD(p, W, H) {
  let d = '';
  for (let i = 0; i < p.length; i += 2) d += (i ? 'L' : 'M') + f1(p[i] * W) + ' ' + f1(p[i + 1] * H);
  return d;
}

// ---------- phân tích ảnh ----------
/** Ảnh xám + chỉ số "xanh trời" từ ImageData. */
function channels(img) {
  const { width: w, height: h, data } = img, n = w * h, L = new Float32Array(n), B = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const r = data[4 * i], g = data[4 * i + 1], b = data[4 * i + 2];
    L[i] = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255; B[i] = (b - r) / 255;
  }
  return { L, B, w, h };
}

/**
 * Dò đường chân trời: đường gần ngang (±8°) dài nhất – đi qua nhiều cột ảnh nhất – dựng từ các điểm mép NẰM NGANG
 * (kiểu bỏ phiếu Hough). Cột đèn, biển báo, người là mép ngắn / mép dọc nên không đủ phiếu; chân trời biển,
 * chân núi, mép đồng cỏ chạy suốt bề ngang ảnh.
 * person (tuỳ chọn): Float32Array w×h xác suất là người – cột bị người che không tính.
 * Trả về { y: độ cao tại giữa ảnh (0–1), angle: độ nghiêng (độ, + = bên phải thấp hơn), strength } hoặc null.
 */
export function detectHorizon(img, person = null, o = {}) {
  // trọng số đã dò trên bộ ảnh thử (biển, lan can, cột biển báo che, chân trời mờ sương) ở nhiều góc xoay
  const LV = o.lv ?? 24, BR = o.br ?? 3, SM = o.sm ?? 0.4, TH = o.th ?? 0.3;
  const { L, B, w, h } = channels(img), n = w * h;
  // làm mờ nhẹ cho bớt hạt / sóng lăn tăn
  const A = new Float32Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, c = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const xx = x + i, yy = y + j;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h) { const k = yy * w + xx; s += L[k] + 0.7 * B[k]; c++; }
    }
    A[y * w + x] = s / c;
  }
  const M = new Float32Array(n), GY = new Float32Array(n), T = new Float32Array(n);
  const mags = [];
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = A[i - w + 1] + 2 * A[i + 1] + A[i + w + 1] - A[i - w - 1] - 2 * A[i - 1] - A[i + w - 1];
    const gy = A[i + w - 1] + 2 * A[i + w] + A[i + w + 1] - A[i - w - 1] - 2 * A[i - w] - A[i - w + 1];
    T[i] = Math.hypot(gx, gy);   // độ "gồ ghề" mọi hướng: trời phía trên chân trời thì mịn
    if (Math.abs(gy) < 1.7 * Math.abs(gx)) continue;   // chỉ mép nằm ngang
    if (person && person[i] > 0.4) continue;
    M[i] = Math.abs(gy); GY[i] = gy; mags.push(M[i]);
  }
  if (mags.length < w) return null;
  mags.sort((p, q) => p - q);
  const thr = Math.max(0.018, mags[Math.floor(mags.length * TH)]);
  // điểm mép: cực đại theo cột (mép mảnh 1px)
  const E = new Uint8Array(n);
  for (let y = 2; y < h - 2; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = M[i];
    if (m >= thr && m >= M[i - w] && m > M[i + w]) E[i] = 1;
  }
  // cột hợp lệ (không bị người che quá nửa)
  const colOk = new Uint8Array(w);
  let nCols = 0;
  for (let x = 0; x < w; x++) {
    let p = 0;
    if (person) for (let y = 0; y < h; y++) p += person[y * w + x] > 0.4 ? 1 : 0;
    if (p < h * 0.5) { colOk[x] = 1; nCols++; }
  }
  if (nCols < w * 0.3) return null;
  const m0 = Math.round(h * 0.05);
  const cands = [];
  const cov = new Int32Array(h), stamp = new Int32Array(h);
  for (let a = -8; a <= 8.001; a += 0.25) {
    const tg = Math.tan(a * Math.PI / 180);
    cov.fill(0); stamp.fill(-1);
    for (let x = 1; x < w - 1; x++) {
      if (!colOk[x]) continue;
      const sh = tg * (x - w / 2);
      for (let y = 2; y < h - 2; y++) {
        if (!E[y * w + x]) continue;
        const c = Math.round(y - sh);
        for (let k = c - 1; k <= c + 1; k++) if (k >= 0 && k < h && stamp[k] !== x) { stamp[k] = x; cov[k]++; }
      }
    }
    const lv = 1 - Math.abs(a) / LV;   // ảnh chụp tay thường lệch vài độ; đường dốc hơn hay là sống núi, bờ dốc
    for (let y = m0; y < h - m0; y++) {
      if (cov[y] < cov[y - 1] || cov[y] < cov[y + 1]) continue;
      const c = cov[y] / nCols;
      if (c >= 0.35) cands.push({ f: c * lv, y, a, tg, cov: c });
    }
  }
  if (!cands.length) return null;
  // trong các đường dài nhất: chân trời là đường mà phía trên MỊN (trời); lan can, mép bàn, sóng thì phía trên vẫn gồ ghề
  cands.sort((p, q) => q.f - p.f);
  const top = [];
  for (const c of cands) {
    if (top.length >= 14) break;
    if (top.some((t) => Math.abs(t.y - c.y) < h * 0.03)) continue;
    top.push(c);
  }
  const band = Math.max(4, Math.round(h * 0.05)), gap = Math.max(2, Math.round(h * 0.01));
  let best = null;
  for (const c of top) {
    let sum = 0, cnt = 0, la = 0, na = 0, lb = 0, nb = 0;
    for (let x = 1; x < w - 1; x += 2) {
      if (!colOk[x]) continue;
      const yy = Math.round(c.y + c.tg * (x - w / 2));
      for (let k = yy - gap - band; k < yy - gap; k++) if (k > 0 && k < h - 1) { const i = k * w + x; if (!person || person[i] < 0.4) { sum += T[i]; cnt++; la += L[i]; na++; } }
      for (let k = yy + gap; k < yy + gap + band; k++) if (k > 0 && k < h - 1) { const i = k * w + x; if (!person || person[i] < 0.4) { lb += L[i]; nb++; } }
    }
    const rough = cnt ? sum / cnt : 1;
    const smooth = 1 / (1 + 12 * rough);
    // trời (phía trên) thường sáng hơn biển / đất (phía dưới)
    const bright = na && nb ? Math.max(-0.1, Math.min(0.25, la / na - lb / nb)) : 0;
    const f = c.f * (1 - SM + SM * smooth) * (1 + BR * bright);
    if (!best || f > best.f2) best = { ...c, f2: f, smooth };
  }
  if (!best || best.cov < 0.42) return null;
  // tinh chỉnh: đỉnh gradient từng cột quanh đường (nội suy dưới 1px), khớp đường thẳng có trọng số, bỏ dần điểm lệch
  const R = Math.max(3, Math.round(h * 0.012));
  let pts = [];
  for (let x = 1; x < w - 1; x++) {
    if (!colOk[x]) continue;
    const yy = Math.round(best.y + best.tg * (x - w / 2));
    if (yy - R < 2 || yy + R >= h - 2) continue;
    let my = -1, mv = 0;
    for (let k = -R; k <= R; k++) { const v = M[(yy + k) * w + x]; if (v > mv) { mv = v; my = yy + k; } }
    if (my < 0 || mv < thr) continue;
    const g0 = M[(my - 1) * w + x], g2 = M[(my + 1) * w + x], den = g0 - 2 * mv + g2;
    pts.push([x - w / 2, my + (den < 0 ? 0.5 * (g0 - g2) / den : 0), mv]);
  }
  let y0 = best.y, tg = best.tg;
  for (let it = 0; it < 4 && pts.length > nCols * 0.2; it++) {
    let sw = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (const [x, y, g] of pts) { sw += g; sx += g * x; sy += g * y; sxx += g * x * x; sxy += g * x * y; }
    const den = sw * sxx - sx * sx;
    if (Math.abs(den) < 1e-9) break;
    tg = (sw * sxy - sx * sy) / den; y0 = (sy - tg * sx) / sw;
    const lim = [2.5, 1.8, 1.3, 1][it];
    pts = pts.filter(([x, y]) => Math.abs(y - (y0 + tg * x)) < lim);
  }
  let ang = Math.atan(tg) * 180 / Math.PI;
  if (Math.abs(ang - best.a) > 0.75) { ang = best.a; y0 = best.y; }
  return { y: y0 / h, angle: Math.round(ang * 10) / 10, strength: best.cov };
}

/** Khung bao + đường viền (chuẩn hoá 0–1) của người từ mặt nạ tách người (kênh R). */
export function subjectFromMask(seg) {
  if (!seg) return null;
  const { data, w, h } = seg, n = w * h, M = new Uint8Array(n);
  for (let i = 0; i < n; i++) M[i] = data[4 * i] > 127 ? 1 : 0;
  // giữ các mảng người đủ lớn (≥ 15% mảng lớn nhất): bỏ nhiễu, giữ được ảnh đôi/nhóm
  const lab = new Int32Array(n), sizes = [0];
  const st = [];
  for (let i = 0; i < n; i++) {
    if (!M[i] || lab[i]) continue;
    const id = sizes.length; let cnt = 0; st.push(i); lab[i] = id;
    while (st.length) {
      const j = st.pop(), x = j % w, y = (j / w) | 0; cnt++;
      if (x > 0 && M[j - 1] && !lab[j - 1]) { lab[j - 1] = id; st.push(j - 1); }
      if (x < w - 1 && M[j + 1] && !lab[j + 1]) { lab[j + 1] = id; st.push(j + 1); }
      if (y > 0 && M[j - w] && !lab[j - w]) { lab[j - w] = id; st.push(j - w); }
      if (y < h - 1 && M[j + w] && !lab[j + w]) { lab[j + w] = id; st.push(j + w); }
    }
    sizes.push(cnt);
  }
  const big = Math.max(0, ...sizes);
  if (big < n * 0.004) return null;
  const keep = sizes.map((s) => s >= big * 0.15);
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let i = 0; i < n; i++) if (keep[lab[i]] && lab[i]) {
    const x = i % w, y = (i / w) | 0;
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  // tâm ngang theo đầu + vai (1/4 trên của người): đồ cầm tay, váy xoè, bóng đổ không kéo lệch chỗ "người đứng"
  let sx = 0, sc = 0;
  const yh = y0 + Math.max(2, (y1 - y0) * 0.25);
  for (let y = y0; y <= yh && y < h; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (lab[i] && keep[lab[i]]) { sx += x; sc++; } }
  const hx = sc ? (sx / sc + 0.5) / w : (x0 + x1 + 1) / 2 / w;
  const outline = [];
  sizes.forEach((s, id) => { if (id && keep[id]) { const p = trace(lab, id, w, h); if (p.length >= 6) outline.push(p); } });
  return { box: { x0: x0 / w, y0: y0 / h, x1: (x1 + 1) / w, y1: (y1 + 1) / h, hx }, outline, w, h };
}

/** Dò viền ngoài một mảng (Moore), rút gọn RDP; trả về [x0,y0,x1,y1,…] chuẩn hoá. */
function trace(lab, id, w, h) {
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && lab[y * w + x] === id;
  let s = -1;
  for (let i = 0; i < w * h; i++) if (lab[i] === id) { s = i; break; }
  if (s < 0) return [];
  const sx = s % w, sy = (s / w) | 0;
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const pts = [[sx, sy]];
  let cx = sx, cy = sy, dir = 7, guard = 0;
  do {
    let found = false;
    for (let k = 0; k < 8; k++) {
      const nd = (dir + 6 + k) % 8, nx = cx + D[nd][0], ny = cy + D[nd][1];
      if (at(nx, ny)) { cx = nx; cy = ny; dir = nd; found = true; break; }
    }
    if (!found) break;
    pts.push([cx, cy]);
  } while ((cx !== sx || cy !== sy) && ++guard < w * h * 2);
  const simp = rdp(pts, Math.max(0.8, Math.max(w, h) * 0.004));
  const out = [];
  for (const [x, y] of simp) out.push((x + 0.5) / w, (y + 0.5) / h);
  return out.map((v) => Math.round(v * 1e4) / 1e4);
}
function rdp(p, eps) {
  if (p.length < 3) return p;
  const keep = new Uint8Array(p.length); keep[0] = keep[p.length - 1] = 1;
  const st = [[0, p.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    const [ax, ay] = p[a], [bx, by] = p[b], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs(dy * (p[i][0] - ax) - dx * (p[i][1] - ay)) / L; if (d > md) { md = d; mi = i; } }
    if (md > eps) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

/**
 * Bản vẽ nét của ảnh mẫu: các đường biên rõ nhất (Sobel + bỏ điểm không cực đại), nét trắng trên nền trong suốt.
 * Trả về ImageData cỡ w×h (dùng làm lớp phủ đặt lên khung cắt).
 */
export function sketch(img) {
  const { L, w, h } = channels(img), n = w * h;
  // làm mờ nhẹ (hộp 3×3 hai lần) cho bớt hạt
  let A = L;
  for (let pass = 0; pass < 2; pass++) {
    const O = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let s = 0, c = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const xx = x + i, yy = y + j; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += A[yy * w + xx]; c++; } }
      O[y * w + x] = s / c;
    }
    A = O;
  }
  const M = new Float32Array(n), Dx = new Float32Array(n), Dy = new Float32Array(n);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = A[i - w + 1] + 2 * A[i + 1] + A[i + w + 1] - A[i - w - 1] - 2 * A[i - 1] - A[i + w - 1];
    const gy = A[i + w - 1] + 2 * A[i + w] + A[i + w + 1] - A[i - w - 1] - 2 * A[i - w] - A[i - w + 1];
    M[i] = Math.hypot(gx, gy); Dx[i] = gx; Dy[i] = gy;
  }
  const sorted = Float32Array.from(M).sort();
  const lo = sorted[Math.floor(n * 0.86)], hi = Math.max(lo + 1e-4, sorted[Math.floor(n * 0.985)]);
  const out = new ImageData(w, h);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, m = M[i];
    if (m < lo) continue;
    // chỉ giữ điểm cực đại theo hướng gradient → nét mảnh
    const ax = Math.abs(Dx[i]), ay = Math.abs(Dy[i]);
    let a, b;
    if (ax > 2.4 * ay) { a = M[i - 1]; b = M[i + 1]; }
    else if (ay > 2.4 * ax) { a = M[i - w]; b = M[i + w]; }
    else if (Dx[i] * Dy[i] > 0) { a = M[i - w - 1]; b = M[i + w + 1]; }
    else { a = M[i - w + 1]; b = M[i + w - 1]; }
    if (m < a || m < b) continue;
    const v = Math.min(1, (m - lo) / (hi - lo));
    out.data[4 * i] = out.data[4 * i + 1] = out.data[4 * i + 2] = 255;
    out.data[4 * i + 3] = Math.round(70 + 185 * v);
  }
  return out;
}

// ---------- tính khung cắt khớp bố cục ----------
/**
 * t: mẫu · info: { box (hệ F: x0,y0,x1,y1) người trong ảnh hiện tại, horizon (hệ F, y) } · ratio: rộng/cao
 * ok(rect): khung có nằm trong ảnh không · start: khung hiện tại (dùng khi mẫu không quyết định được chiều nào)
 * Trả về { rect, used: ['nguoi','chan-troi'] } hoặc null nếu mẫu cần thông tin ảnh không có.
 */
export function solveCrop(t, info, ratio, ok, start, maxR) {
  const used = [];
  let h, top, cx;
  const S = t.subject, b = info.box;
  if (S && b) {
    const cutB = info.cutBottom || S.cut;
    // cỡ khung theo người: đỉnh đầu → chân; người bị mép ảnh cắt thì theo bề ngang người (nếu mẫu có)
    let h1 = null;
    if (!cutB) h1 = (b.y1 - b.y0) / Math.max(0.05, Math.min(S.bottom, 1.4) - S.top);
    else if (S.wd) h1 = (b.x1 - b.x0) / S.wd / ratio;
    h = h1; top = h1 != null ? b.y0 - S.top * h1 : null;
    if (t.horizon != null && info.horizon != null) {
      // thêm chân trời: bình phương tối thiểu (đỉnh đầu, chân, chân trời) – chỉ nhận khi không mâu thuẫn với cỡ theo người
      const rows = [[S.top, b.y0, 1], [t.horizon, info.horizon, cutB ? 1 : 0.35]];
      if (!cutB) rows.push([Math.min(S.bottom, 1.4), b.y1, S.bottom > 1 ? 0.15 : 1]);
      let a11 = 0, a12 = 0, a22 = 0, r1 = 0, r2 = 0;
      for (const [f, y, wgt] of rows) { a11 += wgt * f * f; a12 += wgt * f; a22 += wgt; r1 += wgt * f * y; r2 += wgt * y; }
      const det = a11 * a22 - a12 * a12;
      const hl = (r1 * a22 - a12 * r2) / det, tl = (a11 * r2 - a12 * r1) / det;
      const sane = hl > maxR.h * 0.2 && (h1 == null || (hl > h1 * 0.6 && hl < h1 * 1.6));
      if (sane) { h = hl; top = tl; used.push('chan-troi'); }
    }
    if (h == null) { h = maxR.h * 0.9; top = b.y0 - S.top * h; }
    cx = (b.hx ?? (b.x0 + b.x1) / 2) + (0.5 - S.x) * h * ratio;
    used.unshift('nguoi');
  } else if (t.horizon != null && info.horizon != null) {
    h = maxR.h * 0.92; top = info.horizon - t.horizon * h;
    cx = b ? (b.hx ?? (b.x0 + b.x1) / 2) : start.cx;
    used.push('chan-troi');
  } else return null;
  const r0 = { cx, cy: top + h / 2, w: h * ratio, h };
  // điểm neo: tâm người (hoặc chân trời) phải nằm đúng chỗ mẫu yêu cầu trong khung
  const ax = S && b ? (b.hx ?? (b.x0 + b.x1) / 2) : r0.cx, ay = S && b ? b.y0 : (info.horizon ?? r0.cy);
  const want = [(ax - (r0.cx - r0.w / 2)) / r0.w, (ay - (r0.cy - r0.h / 2)) / r0.h];
  // thử nhiều cỡ khung (thu nhỏ quanh điểm neo), dời vào trong ảnh nếu lọt ra; chọn cỡ giữ vị trí neo đúng nhất mà không quá nhỏ
  let best = null;
  for (let k = 1; k >= 0.3; k -= 0.025) {
    const r = { cx: ax + (r0.cx - ax) * k, cy: ay + (r0.cy - ay) * k, w: r0.w * k, h: r0.h * k };
    const n = shove(r, ok);
    if (!n) continue;
    const ex = (ax - (n.cx - n.w / 2)) / n.w - want[0], ey = (ay - (n.cy - n.h / 2)) / n.h - want[1];
    const cost = Math.hypot(ex, ey) * 3 + (1 - k) * 0.9;
    if (!best || cost < best.cost) best = { cost, rect: n };
  }
  return { rect: best ? best.rect : start, used };
}
/** Dời khung (ít nhất có thể) về phía tâm ảnh cho tới khi nằm trọn trong ảnh. */
export function shove(r, ok) {
  if (ok(r)) return r;
  const bs = (f) => { if (!f(1)) return -1; let lo = 0, hi = 1; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (f(m)) hi = m; else lo = m; } return hi; };
  // thử từng trục trước (giữ được trục kia), rồi cả hai
  for (const key of ['cx', 'cy']) {
    const m = bs((t) => ok({ ...r, [key]: r[key] * (1 - t) }));
    if (m >= 0) return { ...r, [key]: r[key] * (1 - m) };
  }
  const tx = bs((t) => ok({ ...r, cx: r.cx * (1 - t), cy: r.cy }) || ok({ ...r, cx: r.cx * (1 - t), cy: 0 }));
  if (tx < 0) return null;
  const cx = r.cx * (1 - tx), ty = bs((t) => ok({ ...r, cx, cy: r.cy * (1 - t) }));
  return ty >= 0 ? { ...r, cx, cy: r.cy * (1 - ty) } : null;
}
