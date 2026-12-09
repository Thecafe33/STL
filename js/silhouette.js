// Viền dáng người kiểu "nét sáng ôm người": đường viền ngoài + các nét bên trong (tay vắt qua thân, mặt / tóc, chân).
// Hai nguồn:
//   fromSeg(seg)      – từ mặt nạ tách người (ảnh mẫu thật): viền ngoài theo người, nét trong theo ranh giới da / áo / tóc.
//   fromPose(p, r)    – từ bộ xương (dáng mẫu có sẵn): dựng hình người bằng các khối bo tròn rồi lấy viền.
// Kết quả chuẩn hoá 0–1 theo khung: { outer: [[x0,y0,x1,y1,…], …] (khép kín), inner: [[…], …] (nét hở) }.
// Không phụ thuộc giao diện.

const f1 = (v) => (Math.round(v * 10) / 10).toString();
const r4 = (v) => Math.round(v * 1e4) / 1e4;

// ---------- lấy viền từ bản đồ nhãn ----------
/**
 * L: Uint8Array nhãn (0 = nền, 1…n = vùng). Trả về viền ngoài (theo L>0) + nét trong (ranh giới giữa hai vùng khác nhau,
 * không sát nền). minLen: bỏ nét ngắn hơn (tính theo phần cạnh dài).
 */
function extract(L, w, h, { minArea = 0.004, minLen = 0.035, eps = 0.9, skip = null } = {}) {
  const n = w * h;
  // ---- viền ngoài: các mảng người đủ lớn ----
  const lab = new Int32Array(n), sizes = [0], st = [];
  for (let i = 0; i < n; i++) {
    if (!L[i] || lab[i]) continue;
    const id = sizes.length; let cnt = 0; st.push(i); lab[i] = id;
    while (st.length) {
      const j = st.pop(), x = j % w, y = (j / w) | 0; cnt++;
      if (x > 0 && L[j - 1] && !lab[j - 1]) { lab[j - 1] = id; st.push(j - 1); }
      if (x < w - 1 && L[j + 1] && !lab[j + 1]) { lab[j + 1] = id; st.push(j + 1); }
      if (y > 0 && L[j - w] && !lab[j - w]) { lab[j - w] = id; st.push(j - w); }
      if (y < h - 1 && L[j + w] && !lab[j + w]) { lab[j + w] = id; st.push(j + w); }
    }
    sizes.push(cnt);
  }
  const big = Math.max(0, ...sizes);
  if (big < n * minArea) return null;
  const keep = sizes.map((s) => s >= big * 0.15);
  const outer = [];
  sizes.forEach((s, id) => { if (id && keep[id]) { const p = traceOuter(lab, id, w, h, eps); if (p.length >= 12) outer.push(p); } });
  // ---- nét trong: điểm ranh giới giữa hai nhãn khác nhau (lấy một phía), cách nền ≥ 2px ----
  const E = new Uint8Array(n);
  const nearBg = (x, y) => {
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h || !L[yy * w + xx]) return true;
    }
    return false;
  };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x, a = L[i];
    if (!a || !keep[lab[i]]) continue;
    const edge = (b) => b && b !== a && a > b && !(skip && skip(a, b));
    if (edge(L[i + 1]) || edge(L[i + w]) || edge(L[i - 1]) || edge(L[i - w])) {
      if (!nearBg(x, y)) E[i] = 1;
    }
  }
  const inner = chains(E, w, h, Math.max(w, h) * minLen, eps);
  return { outer, inner };
}

/** Dò viền ngoài một mảng (Moore), rút gọn RDP; trả về [x0,y0,…] chuẩn hoá. */
function traceOuter(lab, id, w, h, eps) {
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
  return norm(rdp(relax(pts, true), eps), w, h);
}

/** Nối các điểm ranh giới thành các nét (8 hướng), ưu tiên đi thẳng. */
function chains(E, w, h, minPx, eps) {
  const D = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const deg = (i) => { const x = i % w, y = (i / w) | 0; let c = 0; for (const [dx, dy] of D) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h && E[yy * w + xx]) c++; } return c; };
  const out = [];
  const walk = (s) => {
    const pts = [[s % w, (s / w) | 0]]; E[s] = 2;
    let cur = s, pd = -1;
    for (;;) {
      const x = cur % w, y = (cur / w) | 0;
      let best = -1, bd = -1, bs = -1;
      for (let k = 0; k < 8; k++) {
        const xx = x + D[k][0], yy = y + D[k][1];
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (E[j] !== 1) continue;
        const sc = pd < 0 ? 0 : -Math.min((k - pd + 8) % 8, (pd - k + 8) % 8) - (k % 2) * 0.1;
        if (best < 0 || sc > bs) { best = j; bd = k; bs = sc; }
      }
      if (best < 0) break;
      E[best] = 2; pts.push([best % w, (best / w) | 0]); cur = best; pd = bd;
    }
    return pts;
  };
  // đầu mút trước (nét hở), rồi các vòng còn lại
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < w * h; i++) {
    if (E[i] !== 1 || (pass === 0 && deg(i) !== 1)) continue;
    const p = walk(i);
    let L = 0; for (let k = 1; k < p.length; k++) L += Math.hypot(p[k][0] - p[k - 1][0], p[k][1] - p[k - 1][1]);
    if (L >= minPx) out.push(norm(rdp(relax(p, false), eps), w, h));
  }
  return out;
}
/** Làm mượt bậc thang của đường dò pixel (trung bình trượt 5 điểm). */
function relax(p, closed) {
  const n = p.length;
  if (n < 5) return p;
  const o = [];
  for (let i = 0; i < n; i++) {
    let sx = 0, sy = 0, c = 0;
    for (let k = -2; k <= 2; k++) {
      let j = i + k;
      if (closed) j = (j + n) % n; else if (j < 0 || j >= n) continue;
      sx += p[j][0]; sy += p[j][1]; c++;
    }
    o.push([sx / c, sy / c]);
  }
  if (!closed) { o[0] = p[0]; o[n - 1] = p[n - 1]; }
  return o;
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
const norm = (p, w, h) => { const o = []; for (const [x, y] of p) o.push(r4((x + 0.5) / w), r4((y + 0.5) / h)); return o; };

// ---------- nguồn 1: mặt nạ tách người ----------
/**
 * seg: { data RGBA (R = người, G = da, B = quần áo, A = tóc), w, h } của segment().
 * Nhãn: 1 quần áo · 2 da · 3 tóc. Làm mịn xác suất trước khi chọn nhãn để nét gọn.
 */
export function fromSeg(seg, pose = null) {
  if (!seg) return null;
  if (pose) return fromSegPose(seg, pose);
  const { data, w, h } = seg, n = w * h;
  const r = Math.max(1, Math.round(Math.max(w, h) * 0.006));
  const ch = [2, 1, 3].map((c) => { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = data[4 * i + c]; return box(a, w, h, r); });
  const P = box(Float32Array.from({ length: n }, (_, i) => data[4 * i]), w, h, r);
  const L = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (P[i] < 128) continue;
    const c = ch[0][i], s = ch[1][i], hr = ch[2][i];
    L[i] = hr > s && hr > c ? 3 : s > c ? 2 : 1;
  }
  return extract(L, w, h, { eps: Math.max(0.7, Math.max(w, h) * 0.0025) });
}
/**
 * Viền theo người thật + nét từng tay / chân theo khớp AI đọc được: trong vùng người, điểm nào thuộc khối tay / chân
 * (dựng từ khớp) thì gán cho tay / chân đó, còn lại là thân. Tay buông sát người vẫn có nét riêng; hai chân tách nhau.
 */
function fromSegPose(seg, pose) {
  const { data, w, h } = seg, n = w * h;
  const r = Math.max(1, Math.round(Math.max(w, h) * 0.006));
  const P = box(Float32Array.from({ length: n }, (_, i) => data[4 * i]), w, h, r);
  const { L: R, ids, rank, nearest } = rasterPose(pose, w, h, 1.12);
  const torso = rank[1] || 1, L = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (P[i] < 128) continue;
    const g = R[i] || nearest(i % w + 0.5, ((i / w) | 0) + 0.5, 0.045);
    L[i] = ids[g] >= 3 ? g : torso;     // đầu gộp vào thân (tóc / mặt theo viền thật)
  }
  // không vẽ nét thân ↔ chân (vạt áo, váy theo người thật, đoán dễ sai)
  const skip = (a, b) => { const x = ids[a], y = ids[b]; return (x === 1 && y >= 5) || (y === 1 && x >= 5); };
  return extract(L, w, h, { eps: Math.max(0.7, Math.max(w, h) * 0.0025), skip });
}
function box(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0; const o = y * w;
    for (let x = -r; x <= r; x++) s += src[o + Math.min(w - 1, Math.max(0, x))];
    for (let x = 0; x < w; x++) { tmp[o + x] = s / (2 * r + 1); s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += tmp[Math.min(h - 1, Math.max(0, y)) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}

// ---------- nguồn 2: bộ xương → hình người ----------
// chỉ số khớp MediaPipe
const K = { nose: 0, earL: 7, earR: 8, shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hL: 19, hR: 20, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, ftL: 31, ftR: 32 };
/**
 * p: dáng { pts (0–1 theo khung), w3, vis, ratio }. Dựng hình người bằng khối bo tròn (đơn vị = chiều cao người),
 * vẽ theo thứ tự xa → gần (theo z) để tay vắt trước ngực, chân bắt chéo… hiện đúng nét.
 */
export function fromPose(p, ratio = p.ratio || 3 / 4, H = 300) {
  const W = Math.max(8, Math.round(H * ratio));
  const { L } = rasterPose(p, W, H);
  return extract(L, W, H, { minLen: 0.02, eps: 0.8 });
}
/** Bộ xương → bản đồ nhãn W×H (nhãn = thứ tự vẽ, xa → gần) + ids[nhãn] = bộ phận (1 thân, 2 đầu, 3/4 tay T/P, 5/6 chân T/P). */
function rasterPose(p, W, H, grow = 1) {
  const P = p.pts.map(([x, y]) => [x * W, y * H]);
  const Z = p.w3.map((q) => q[2] || 0);
  const v = (k) => !p.vis || p.vis[k];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const shM = mid(P[K.shL], P[K.shR]), hipM = mid(P[K.hipL], P[K.hipR]);
  const T = Math.hypot(shM[0] - hipM[0], shM[1] - hipM[1]) || 1;
  const u = T / 0.33;                       // chiều cao người (px) ước theo thân
  const zT = (Z[K.shL] + Z[K.shR] + Z[K.hipL] + Z[K.hipR]) / 4;
  const zScale = Math.abs(p.w3[K.shL][1] - p.w3[K.hipL][1]) || 1;   // đơn vị z ~ dài thân
  const parts = [];
  const cap = (a, b, ra, rb, id, z) => parts.push({ t: 'cap', a, b, ra: ra * u * grow, rb: rb * u * grow, id, z });
  // thân: tứ giác vai–hông nới ra, cổ, đầu
  const hc = v(K.earL) && v(K.earR) ? mid(P[K.earL], P[K.earR]) : P[K.nose];
  const earW = v(K.earL) && v(K.earR) ? Math.hypot(P[K.earL][0] - P[K.earR][0], P[K.earL][1] - P[K.earR][1]) : 0;
  parts.push({ t: 'torso', q: [P[K.shL], P[K.shR], P[K.hipR], P[K.hipL]], r: 0.022 * u, id: 1, z: zT });
  cap(hc, shM, 0.03, 0.034, 1, zT);
  cap(P[K.shL], P[K.shR], 0.04, 0.04, 1, zT);          // vai tròn
  cap(P[K.hipL], P[K.hipR], 0.05, 0.05, 1, zT);        // hông
  const hr = Math.max(0.05 * u, earW * 0.62);
  parts.push({ t: 'head', c: [hc[0], hc[1] - 0.006 * u], rx: hr, ry: hr * 1.22, id: 2, z: zT - 0.001 });
  // tay, chân
  const limb = (ks, rs, id) => {
    let n = 0; while (n < ks.length && v(ks[n])) n++;   // phần thấy được liên tục từ vai / hông
    if (n < 2) return;
    ks = ks.slice(0, n); rs = rs.slice(0, n);
    const z = ks.slice(1).reduce((s, k) => s + Z[k], 0) / (ks.length - 1);
    for (let i = 0; i < ks.length - 1; i++) cap(P[ks[i]], P[ks[i + 1]], rs[i], rs[i + 1], id, z);
  };
  limb([K.shL, K.elL, K.wrL, K.hL], [0.034, 0.028, 0.022, 0.02], 3);
  limb([K.shR, K.elR, K.wrR, K.hR], [0.034, 0.028, 0.022, 0.02], 4);
  limb([K.hipL, K.knL, K.anL, K.ftL], [0.055, 0.04, 0.026, 0.02], 5);
  limb([K.hipR, K.knR, K.anR, K.ftR], [0.055, 0.04, 0.026, 0.02], 6);
  // xa vẽ trước; chân luôn sau thân (vạt áo phủ lên đùi), tay trước/sau theo z
  const order = (q) => q.id >= 5 ? -1e3 + -q.z : q.id <= 2 ? -(zT) : -q.z;
  const groups = [1, 2, 3, 4, 5, 6].map((id) => parts.filter((q) => q.id === id)).filter((g) => g.length);
  groups.sort((a, b) => order(a[0]) - order(b[0]));
  void zScale;
  // raster
  const L = new Uint8Array(W * H);
  const segD = (x, y, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l2));
    return [Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy), t];
  };
  const inPoly = (x, y, q) => {
    let c = false;
    for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
      if ((q[i][1] > y) !== (q[j][1] > y) && x < (q[j][0] - q[i][0]) * (y - q[i][1]) / (q[j][1] - q[i][1] || 1e-9) + q[i][0]) c = !c;
    }
    return c;
  };
  for (const g of groups) for (const q of g) {
    let x0, y0, x1, y1;
    if (q.t === 'cap') { const R = Math.max(q.ra, q.rb); x0 = Math.min(q.a[0], q.b[0]) - R; x1 = Math.max(q.a[0], q.b[0]) + R; y0 = Math.min(q.a[1], q.b[1]) - R; y1 = Math.max(q.a[1], q.b[1]) + R; }
    else if (q.t === 'head') { x0 = q.c[0] - q.rx; x1 = q.c[0] + q.rx; y0 = q.c[1] - q.ry; y1 = q.c[1] + q.ry; }
    else { x0 = Math.min(...q.q.map((a) => a[0])) - q.r; x1 = Math.max(...q.q.map((a) => a[0])) + q.r; y0 = Math.min(...q.q.map((a) => a[1])) - q.r; y1 = Math.max(...q.q.map((a) => a[1])) + q.r; }
    for (let y = Math.max(0, y0 | 0); y <= Math.min(H - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, x0 | 0); x <= Math.min(W - 1, Math.ceil(x1)); x++) {
      const px = x + 0.5, py = y + 0.5;
      let hit = false;
      if (q.t === 'cap') { const [d, t] = segD(px, py, q.a, q.b); hit = d <= q.ra + (q.rb - q.ra) * t; }
      else if (q.t === 'head') { const dx = (px - q.c[0]) / q.rx, dy = (py - q.c[1]) / q.ry; hit = dx * dx + dy * dy <= 1; }
      else {
        hit = inPoly(px, py, q.q);
        if (!hit) for (let i = 0; i < 4 && !hit; i++) hit = segD(px, py, q.q[i], q.q[(i + 1) % 4])[0] <= q.r;
      }
      if (hit) L[y * W + x] = q.id;
    }
  }
  // nhãn theo thứ tự vẽ (vùng vẽ sau = số lớn hơn → nét ranh giới thuộc vùng phía trước)
  const rank = new Uint8Array(8);
  groups.forEach((g, i) => { rank[g[0].id] = i + 1; });
  const ids = new Uint8Array(8);
  groups.forEach((g, i) => { ids[i + 1] = g[0].id; });
  for (let i = 0; i < L.length; i++) if (L[i]) L[i] = rank[L[i]];
  // bộ phận gần nhất (theo khoảng cách tới mép khối) cho điểm chưa thuộc khối nào
  const nearest = (x, y, maxD = 1e9) => {
    let best = 1e9, id = 1;
    for (const q of parts) {
      let d;
      if (q.t === 'cap') { const [dd, t] = segD(x, y, q.a, q.b); d = dd - (q.ra + (q.rb - q.ra) * t); }
      else if (q.t === 'head') d = Math.hypot((x - q.c[0]), (y - q.c[1])) - q.rx;
      else { d = inPoly(x, y, q.q) ? -1 : Math.min(...[0, 1, 2, 3].map((i) => segD(x, y, q.q[i], q.q[(i + 1) % 4])[0])) - q.r; }
      if (d < best) { best = d; id = q.id; }
    }
    return best <= maxD * u ? rank[id] : 0;
  };
  return { L, ids, rank, nearest };
}

// ---------- vẽ ----------
/** Đường cong mượt (Catmull-Rom → Bézier) qua các điểm [x0,y0,…] đã đổi sang px. */
function smoothD(a, W, H, closed) {
  const P = [];
  for (let i = 0; i < a.length; i += 2) P.push([a[i] * W, a[i + 1] * H]);
  const n = P.length;
  if (n < 2) return '';
  const g = (i) => closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))];
  let d = `M${f1(P[0][0])} ${f1(P[0][1])}`;
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6], c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += `C${f1(c1[0])} ${f1(c1[1])} ${f1(c2[0])} ${f1(c2[1])} ${f1(p2[0])} ${f1(p2[1])}`;
  }
  return closed ? d + 'Z' : d;
}
/** Nội dung SVG cho khung W×H. mini = biểu tượng trên thẻ chọn (nét mảnh, không phát sáng). */
export function silhouetteSVG(s, W, H, { mini = false } = {}) {
  if (!s) return '';
  const sw = mini ? 1.1 : Math.max(2, Math.min(3.2, Math.min(W, H) * 0.008));
  const out = [`<g class="${mini ? 'sil sil-mini' : 'sil'}" fill="none" stroke-linecap="round" stroke-linejoin="round">`];
  for (const p of s.inner || []) out.push(`<path d="${smoothD(p, W, H, false)}" class="si" stroke-width="${f1(sw * 0.72)}"/>`);
  for (const p of s.outer || []) out.push(`<path d="${smoothD(p, W, H, true)}" class="so" stroke-width="${f1(sw)}"/>`);
  out.push('</g>');
  return out.join('');
}
/** Khung bao (0–1) của viền ngoài. */
export function bounds(s) {
  let x0 = 1, y0 = 1, x1 = 0, y1 = 0;
  for (const p of s?.outer || []) for (let i = 0; i < p.length; i += 2) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  return x1 > x0 ? { x0, y0, x1, y1 } : null;
}
