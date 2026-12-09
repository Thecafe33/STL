// Dáng người (pose): thư viện dáng, lời hướng dẫn từng bộ phận, vẽ bộ xương, so dáng, đặt khung theo dáng.
// Không phụ thuộc giao diện – dùng chung cho tab Cắt và (sau này) màn hình chụp ảnh.
//
// Một dáng = 33 điểm khớp theo chuẩn MediaPipe Pose:
//   pts[k] = [x, y]   toạ độ trong khung (0–1), dùng để vẽ / đặt khung
//   w3[k]  = [X, Y, Z] toạ độ 3D đẳng hướng (X sang phải ảnh, Y xuống, Z ra xa máy), dùng để hiểu dáng
//   vis[k] = 1 nếu thấy rõ
// "Trái / phải" luôn là trái / phải CỦA NGƯỜI ĐƯỢC CHỤP (điểm 11 = vai trái, 12 = vai phải…).

export const J = {
  nose: 0, eyeL: 2, eyeR: 5, earL: 7, earR: 8, mouthL: 9, mouthR: 10,
  shL: 11, shR: 12, elL: 13, elR: 14, wrL: 15, wrR: 16, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, heelL: 29, heelR: 30, ftL: 31, ftR: 32,
};
const PAIRS = [[1, 4], [2, 5], [3, 6], [7, 8], [9, 10], [11, 12], [13, 14], [15, 16], [17, 18], [19, 20], [21, 22], [23, 24], [25, 26], [27, 28], [29, 30], [31, 32]];
export const COLORS = { L: '#4fc3f7', R: '#ff8a4c', C: '#ffffff' };

// ---------- toán nhỏ ----------
const sub = (a, b) => a.map((v, i) => v - b[i]);
const add = (a, b) => a.map((v, i) => v + b[i]);
const mul = (a, k) => a.map((v) => v * k);
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const len = (a) => Math.hypot(...a);
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const deg = (r) => r * 180 / Math.PI;
const angleAt = (a, b, c) => { const u = sub(a, b), v = sub(c, b); return deg(Math.acos(Math.max(-1, Math.min(1, dot(u, v) / (len(u) * len(v) || 1))))); };

// ---------- dựng dáng mẫu từ mô tả gọn ----------
/**
 * Mô tả dáng theo "đơn vị người": cao 1 (đỉnh đầu 0 → bàn chân 1), x = 0 ở giữa, +x = bên TRÁI của người mẫu
 * khi họ quay mặt về máy (tức bên phải ảnh). Chỉ cần các khớp chính; mặt (mũi, mắt, tai) tự dựng từ hướng đầu.
 * d: { head:[x,y], yaw (độ, + = quay mặt sang trái người mẫu), pitch (+ = cúi), tilt (+ = nghiêng đầu sang trái người mẫu),
 *      body (độ xoay thân, + = xoay về bên trái người mẫu → vai trái lùi ra xa), shL, shR, elL, elR, wrL, wrR, hipL, hipR, knL, knR, anL, anR, ftL, ftR }
 *  các khớp: [x, y] hoặc [x, y, z] (z + = xa máy)
 */
function build(d) {
  const P = Array.from({ length: 33 }, () => [0, 0, 0]);
  const set = (k, v) => { P[k] = [v[0], v[1], v[2] ?? 0]; };
  for (const [name, k] of Object.entries(J)) if (d[name]) set(k, d[name]);
  // mặt
  const [hx, hy] = d.head, rh = 0.05, yaw = (d.yaw || 0) * Math.PI / 180, pitch = (d.pitch || 0) * Math.PI / 180, tilt = (d.tilt || 0) * Math.PI / 180;
  const rot = (x, y, z) => {   // quay quanh trục dọc (yaw), rồi cúi (pitch), rồi nghiêng (tilt)
    let X = x * Math.cos(yaw) - z * Math.sin(yaw), Z = x * Math.sin(yaw) + z * Math.cos(yaw), Y = y;
    const Y2 = Y * Math.cos(pitch) - Z * Math.sin(pitch); Z = Y * Math.sin(pitch) + Z * Math.cos(pitch); Y = Y2;
    const X2 = X * Math.cos(tilt) - Y * Math.sin(tilt); Y = X * Math.sin(tilt) + Y * Math.cos(tilt); X = X2;
    return [hx + X, hy + Y, Z];
  };
  P[J.nose] = rot(0, 0.012, -rh);
  P[J.eyeL] = rot(0.022, -0.008, -rh * 0.8); P[J.eyeR] = rot(-0.022, -0.008, -rh * 0.8);
  P[1] = rot(0.012, -0.008, -rh * 0.85); P[4] = rot(-0.012, -0.008, -rh * 0.85);
  P[3] = rot(0.032, -0.008, -rh * 0.7); P[6] = rot(-0.032, -0.008, -rh * 0.7);
  P[J.earL] = rot(rh * 0.95, 0, 0); P[J.earR] = rot(-rh * 0.95, 0, 0);
  P[J.mouthL] = rot(0.014, 0.03, -rh * 0.85); P[J.mouthR] = rot(-0.014, 0.03, -rh * 0.85);
  // bàn tay: theo hướng cẳng tay
  for (const [e, w, a, b, c] of [[J.elL, J.wrL, 17, 19, 21], [J.elR, J.wrR, 18, 20, 22]]) {
    const dir = sub(P[w], P[e]), l = len(dir) || 1, u = mul(dir, 0.07 / l);
    P[a] = add(P[w], u); P[b] = add(P[w], mul(u, 1.1)); P[c] = add(P[w], mul(u, 0.6));
  }
  // gót chân
  for (const [an, he, ft] of [[J.anL, J.heelL, J.ftL], [J.anR, J.heelR, J.ftR]]) {
    if (!d[Object.keys(J).find((k) => J[k] === ft)]) P[ft] = add(P[an], [0, 0.03, -0.05]);
    P[he] = add(P[an], [0, 0.02, 0.02]);
  }
  return P;
}
/** Đặt dáng (đơn vị người, +x = trái người mẫu) vào khung tỉ lệ r: người cao ~86% khung, đứng ở cx. */
function place(P, r = 3 / 4, cx = 0.5, top = 0.07, hgt = 0.86) {
  const pts = P.map(([x, y]) => [cx + x * hgt / r, top + y * hgt]);
  // ảnh: người quay mặt về máy thì bên trái của họ nằm bên PHẢI ảnh → x ảnh = +x
  const w3 = P.map(([x, y, z]) => [x, y, z]);
  return { pts, w3, vis: P.map(() => 1), ratio: r };
}

// Thân chuẩn (quay mặt về máy). Bên trái người mẫu = +x.
const S = { shY: 0.19, shW: 0.115, hipY: 0.52, hipW: 0.08, knY: 0.73, anY: 0.95 };
const base = (o = {}) => ({
  head: [0, 0.07], shL: [S.shW, S.shY], shR: [-S.shW, S.shY], hipL: [S.hipW, S.hipY], hipR: [-S.hipW, S.hipY],
  elL: [S.shW + 0.03, 0.36], elR: [-S.shW - 0.03, 0.36], wrL: [S.shW + 0.04, 0.5], wrR: [-S.shW - 0.04, 0.5],
  knL: [S.hipW, S.knY], knR: [-S.hipW, S.knY], anL: [S.hipW, S.anY], anR: [-S.hipW, S.anY], ...o,
});
/** Xoay thân quanh trục dọc β độ (+ = vai trái lùi ra xa): co bề ngang vai / hông, đẩy z. */
function turn(d, beta) {
  const b = beta * Math.PI / 180, c = Math.cos(b), s = Math.sin(b);
  for (const k of ['shL', 'shR', 'hipL', 'hipR']) if (d[k]) { const [x, y] = d[k]; d[k] = [x * c, y, x * s]; }
  d.body = beta;
  return d;
}

export const POSES = [
  { id: 'd-thang', ten: 'Đứng thả lỏng', d: base({ yaw: 0, elL: [0.15, 0.36], elR: [-0.15, 0.36], wrL: [0.16, 0.51], wrR: [-0.16, 0.51] }) },
  { id: 'd-tui', ten: 'Đút túi', d: base({ yaw: 25, tilt: 4,
    elR: [-0.19, 0.38], wrR: [-0.1, 0.5], hipL: [0.09, 0.53], hipR: [-0.07, 0.51],
    knL: [0.05, 0.73, -0.03], anL: [0.02, 0.95], knR: [-0.08, 0.73], anR: [-0.1, 0.95] }) },
  { id: 'd-hong', ten: 'Chống hông', d: turn(base({ yaw: -15, tilt: -6,
    elL: [0.25, 0.37], wrL: [0.1, 0.5], hipL: [0.1, 0.53], hipR: [-0.06, 0.51],
    knL: [0.07, 0.73], anL: [0.12, 0.95], knR: [-0.03, 0.72, -0.04], anR: [-0.01, 0.95] }), 25) },
  { id: 'd-khoanh', ten: 'Khoanh tay', d: base({ yaw: 0, pitch: -6,
    elL: [0.16, 0.36], wrL: [-0.08, 0.33, -0.08], elR: [-0.16, 0.36], wrR: [0.08, 0.32, -0.09],
    anL: [0.13, 0.95], anR: [-0.13, 0.95], knL: [0.11, 0.73], knR: [-0.11, 0.73] }) },
  { id: 'd-toc', ten: 'Vuốt tóc', d: base({ yaw: -30, tilt: -8, pitch: 6,
    elR: [-0.23, 0.07, 0.02], wrR: [-0.06, 0.03, 0.02], elL: [0.15, 0.36], wrL: [0.15, 0.5],
    knL: [0.04, 0.73, -0.03], anL: [0.03, 0.95], knR: [-0.09, 0.73], anR: [-0.1, 0.95] }) },
  { id: 'd-34', ten: 'Nghiêng 3/4', d: turn(base({ yaw: 15, head: [0.01, 0.07],
    elL: [0.09, 0.36, 0.05], wrL: [0.08, 0.5, 0.06], elR: [-0.12, 0.36, -0.04], wrR: [-0.1, 0.5, -0.05],
    knL: [0.03, 0.73, 0.03], anL: [0.05, 0.95, 0.04], knR: [-0.01, 0.73, -0.05], anR: [0.03, 0.95, -0.05] }), 45) },
  { id: 'd-buoc', ten: 'Bước đi', d: base({ yaw: 40,
    elL: [0.13, 0.35, 0.06], wrL: [0.12, 0.47, 0.1], elR: [-0.13, 0.35, -0.06], wrR: [-0.09, 0.45, -0.12],
    knR: [-0.06, 0.72, -0.08], anR: [-0.07, 0.95, -0.06], knL: [0.07, 0.75, 0.06], anL: [0.08, 0.93, 0.12], ftL: [0.09, 0.97, 0.09] }) },
  { id: 'd-ngoai', ten: 'Ngoái lại', d: turn(base({ yaw: 120, tilt: 4, head: [0.02, 0.07],
    elL: [0.11, 0.36], wrL: [0.1, 0.5], elR: [-0.11, 0.36], wrR: [-0.11, 0.5],
    knL: [0.07, 0.73], anL: [0.07, 0.95], knR: [-0.05, 0.73, -0.02], anR: [-0.06, 0.95] }), 165) },
  { id: 'd-cam', ten: 'Chạm cằm', d: base({ yaw: -10, pitch: 4,
    elR: [-0.07, 0.38, -0.08], wrR: [-0.02, 0.15, -0.1], elL: [0.12, 0.38, -0.05], wrL: [-0.06, 0.39, -0.1],
    knL: [0.05, 0.73, -0.03], anL: [0.03, 0.95], knR: [-0.08, 0.73], anR: [-0.1, 0.95] }) },
  { id: 'd-sauDau', ten: 'Tay sau đầu', d: base({ yaw: 0, pitch: -8,
    elL: [0.24, 0.03, 0.02], wrL: [0.04, 0.02, 0.06], elR: [-0.24, 0.03, 0.02], wrR: [-0.04, 0.02, 0.06],
    hipL: [0.1, 0.53], hipR: [-0.06, 0.51], knL: [0.06, 0.73], anL: [0.1, 0.95], knR: [-0.03, 0.72, -0.04], anR: [-0.02, 0.95] }) },
  { id: 'd-ngoi', ten: 'Ngồi bó gối', d: { head: [0, 0.3], yaw: 20, tilt: 6, pitch: 8,
    shL: [0.1, 0.41], shR: [-0.1, 0.41], hipL: [0.07, 0.8], hipR: [-0.07, 0.8],
    knL: [0.08, 0.53, -0.18], knR: [-0.08, 0.53, -0.18], anL: [0.07, 0.86, -0.25], anR: [-0.07, 0.86, -0.25],
    elL: [0.16, 0.56, -0.12], wrL: [0.01, 0.6, -0.26], elR: [-0.16, 0.56, -0.12], wrR: [-0.01, 0.61, -0.26] } },
  { id: 'd-cheo', ten: 'Bắt chéo chân', d: base({ yaw: 20, tilt: 5,
    elL: [0.17, 0.38], wrL: [0.09, 0.51], elR: [-0.17, 0.38], wrR: [-0.09, 0.51],
    hipL: [0.07, 0.52], hipR: [-0.09, 0.53],
    knL: [-0.02, 0.73, -0.04], anL: [-0.09, 0.95, -0.02], knR: [-0.07, 0.73], anR: [-0.04, 0.95] }) },
].map((p) => ({ ...p, ...place(build(p.d)), preset: true }));

// ---------- đọc dáng: lời hướng dẫn từng bộ phận ----------
const vis = (p, k) => !p.vis || p.vis[k];
/** Hướng "trái người mẫu" trên ảnh (+1 = sang phải ảnh, −1 = sang trái ảnh). */
function leftDir(W) {
  const s = W[J.shL][0] - W[J.shR][0], h = W[J.hipL][0] - W[J.hipR][0];
  const v = Math.abs(s) > Math.abs(h) * 0.6 ? s : h;
  return v >= 0 ? 1 : -1;
}
/** Thông số dáng (để mô tả và để so). */
export function features(p) {
  const W = p.w3;
  const shM = mid(W[J.shL], W[J.shR]), hipM = mid(W[J.hipL], W[J.hipR]);
  const T = len(sub(hipM, shM).slice(0, 2)) || 1;
  // xoay thân: góc của đường vai trong mặt phẳng ngang (X-Z); 0 = thẳng mặt về máy, 180 = quay lưng
  const sv = sub(W[J.shL], W[J.shR]), hv = sub(W[J.hipL], W[J.hipR]);
  const bv = len([sv[0], sv[2]]) > 1e-6 ? sv : hv;
  let body = deg(Math.atan2(bv[2], bv[0]));             // + = vai trái lùi ra xa (xoay về bên trái người mẫu)
  // đầu: hướng mặt = mũi − giữa hai tai
  const earM = mid(W[J.earL], W[J.earR]), f = sub(W[J.nose], earM);
  const yawCam = deg(Math.atan2(f[0], -f[2]));          // + = mặt hướng sang phải ảnh
  const ld = leftDir(W);
  const headYaw = yawCam * ld;                          // + = quay mặt sang trái người mẫu (khi đứng thẳng mặt)
  const pitch = deg(Math.atan2(f[1], Math.hypot(f[0], f[2]))) - 15;   // mũi vốn thấp hơn tai ~15°
  const eye = sub(W[J.eyeL], W[J.eyeR]);
  const tilt = deg(Math.atan2(eye[1], Math.abs(eye[0]) + 1e-6)) * -1;  // + = đầu nghiêng về bên trái người mẫu
  const lean = deg(Math.atan2(shM[0] - hipM[0], hipM[1] - shM[1])) * ld;  // + = ngả về bên trái người mẫu
  return { T, shM, hipM, body, yawCam, headYaw, pitch, tilt, ld, lean };
}

const SIDE = { L: 'trái', R: 'phải' };
/** Mô tả 1 cánh tay. */
function armCue(p, side, F) {
  const W = p.w3, k = side === 'L' ? { s: J.shL, e: J.elL, w: J.wrL, h: J.hipL, o: J.shR } : { s: J.shR, e: J.elR, w: J.wrR, h: J.hipR, o: J.shL };
  if (!vis(p, k.w) || !vis(p, k.e)) return 'không thấy rõ';
  const T = F.T, S = W[k.s], E = W[k.e], Wr = W[k.w], H = W[k.h], N = W[J.nose];
  const head = mid(W[J.earL], W[J.earR]);
  const bend = angleAt(S, E, Wr);
  const d2 = (a, b) => len(sub(a, b).slice(0, 2)) / T;
  const outward = (pt) => (pt[0] - F.shM[0]) * F.ld * (side === 'L' ? 1 : -1) / T;   // + = ra phía ngoài của bên đó
  const elbowOut = outward(E) - outward(S);
  if (Wr[1] < N[1] - 0.25 * T) return d2(Wr, head) < 0.5 ? 'đặt lên đầu / sau gáy, khuỷu mở rộng' : 'giơ cao qua đầu';
  if (d2(Wr, head) < 0.45 || d2(Wr, N) < 0.38) {
    if (Wr[1] < W[J.eyeL][1]) return 'đưa lên vuốt tóc / chạm đầu';
    return Wr[1] > N[1] + 0.12 * T ? 'chống cằm / chạm cằm' : 'chạm nhẹ lên má, gần mặt';
  }
  const crossing = outward(Wr) < -0.12;
  if (crossing && Wr[1] > S[1] && Wr[1] < H[1] + 0.1 * T) return Wr[1] < S[1] + 0.55 * T ? 'vắt ngang trước ngực (khoanh tay)' : 'đặt ngang trước bụng';
  if (d2(Wr, H) < 0.42 && bend < 150) return elbowOut > 0.22 ? 'chống hông, khuỷu mở ra ngoài' : 'đút túi quần / đặt bên hông';
  if (bend > 150 && Wr[1] > H[1] - 0.1 * T) return outward(Wr) > 0.25 ? 'duỗi thẳng, hơi tách khỏi người' : 'thả lỏng xuôi theo người';
  if (bend > 140 && d2(Wr, S) > 0.75) return Wr[1] < S[1] + 0.2 * T ? 'duỗi ra ngang vai' : 'duỗi chéo xuống, tách khỏi người';
  if (Wr[2] < S[2] - 0.25 * T) return 'đưa ra phía trước (về phía máy)';
  if (Wr[2] > S[2] + 0.25 * T) return 'vòng ra phía sau lưng';
  return Wr[1] < S[1] + 0.45 * T ? 'co khuỷu, tay ngang ngực' : 'co khuỷu nhẹ, tay ngang bụng';
}
function legCues(p, F) {
  const W = p.w3, T = F.T, out = [];
  const okL = vis(p, J.anL) && vis(p, J.knL), okR = vis(p, J.anR) && vis(p, J.knR);
  if (!okL && !okR) return [{ part: 'Chân', side: 'C', text: 'không thấy trong khung (ảnh nửa người)' }];
  const kneeL = okL ? angleAt(W[J.hipL], W[J.knL], W[J.anL]) : 180, kneeR = okR ? angleAt(W[J.hipR], W[J.knR], W[J.anR]) : 180;
  const hipM = F.hipM;
  // ngồi: hông gần ngang gối
  if (okL && okR && (Math.abs(W[J.knL][1] - hipM[1]) < 0.35 * T || W[J.knL][1] < hipM[1]) && (Math.abs(W[J.knR][1] - hipM[1]) < 0.35 * T || W[J.knR][1] < hipM[1])) {
    const up = W[J.knL][1] < hipM[1] - 0.1 * T && W[J.knR][1] < hipM[1] - 0.1 * T;
    return [{ part: 'Chân', side: 'C', text: up ? 'ngồi, co hai gối lên cao trước người' : 'ngồi, hai chân buông tự nhiên' }];
  }
  const ld = F.ld, sideX = (pt) => (pt[0] - hipM[0]) * ld / T;   // + = về bên trái người mẫu
  const crossed = okL && okR && sideX(W[J.anL]) < sideX(W[J.anR]) - 0.04;
  const spread = okL && okR ? Math.abs(sideX(W[J.anL]) - sideX(W[J.anR])) : 0;
  const shW = len(sub(W[J.shL], W[J.shR]).slice(0, 2)) / T;
  // trọng tâm: chân thẳng hơn + cổ chân gần dưới hông
  const under = (an) => Math.abs((W[an][0] - hipM[0]) / T);
  const wL = (kneeL > 165 ? 1 : 0) + (under(J.anL) < under(J.anR) ? 0.6 : 0), wR = (kneeR > 165 ? 1 : 0) + (under(J.anR) < under(J.anL) ? 0.6 : 0);
  const bent = (k) => k < 155 ? (k < 120 ? 'co gối nhiều' : 'chùng gối nhẹ') : null;
  if (crossed) out.push({ part: 'Chân', side: 'C', text: 'bắt chéo: chân ' + (W[J.anL][2] < W[J.anR][2] ? 'trái' : 'phải') + ' vắt qua trước' });
  const step = okL && okR ? (W[J.anL][2] - W[J.anR][2]) / T : 0;
  const lift = okL && okR ? (W[J.anL][1] - W[J.anR][1]) / T : 0;
  for (const [sd, k, kn, other] of [['L', kneeL, J.anL, 'R'], ['R', kneeR, J.anR, 'L']]) {
    if (sd === 'L' ? !okL : !okR) { out.push({ part: 'Chân ' + SIDE[sd], side: sd, text: 'khuất / ngoài khung' }); continue; }
    const parts = [];
    const me = sd === 'L' ? wL : wR, oth = sd === 'L' ? wR : wL;
    if (me > oth + 0.5) parts.push('trụ chính, dồn trọng tâm');
    const b = bent(k); if (b) parts.push(b);
    const lifted = sd === 'L' ? lift < -0.25 : lift > 0.25;
    if (lifted) parts.push('nhấc gót / co lên');
    const fwd = sd === 'L' ? step < -0.25 : step > 0.25;
    if (fwd) parts.push('bước lên trước');
    if (!parts.length) parts.push(spread > shW * 0.9 ? 'đứng thẳng, mở rộng bằng vai' : 'đứng thẳng');
    out.push({ part: 'Chân ' + SIDE[sd], side: sd, text: parts.join(', ') });
    void kn; void other;
  }
  return out;
}
const n5 = (v) => Math.round(Math.abs(v) / 5) * 5;
/** Lời hướng dẫn: [{part, side: 'L'|'R'|'C', text}] theo thứ tự: thân → đầu/mắt → tay trái → tay phải → chân. */
export function describe(p) {
  const F = features(p), out = [];
  const b = Math.abs(F.body);
  const nearSh = F.body > 0 ? 'vai phải' : 'vai trái';   // vai còn lại gần máy hơn
  let thân;
  if (b < 18) thân = 'thẳng mặt về máy';
  else if (b < 62) thân = `xoay nghiêng 3/4 (~${n5(b)}°), ${nearSh} hướng về máy`;
  else if (b < 118) thân = `đứng nghiêng hẳn (~90°), ${nearSh} về phía máy`;
  else thân = 'quay lưng về máy';
  if (Math.abs(F.lean) > 8) thân += `, ngả người sang ${F.lean > 0 ? 'trái' : 'phải'}`;
  out.push({ part: 'Thân', side: 'C', text: thân });
  // đầu + mắt
  if (vis(p, J.nose) || vis(p, J.earL) || vis(p, J.earR)) {
    const y = F.yawCam, ay = Math.abs(y);
    // mặt so với máy (người xem ảnh): quay sang trái / phải người mẫu
    const toLeft = y * F.ld > 0;
    let dau;
    if (b >= 118) dau = ay < 100 ? `ngoái lại qua vai ${y * F.ld > 0 ? 'trái' : 'phải'} nhìn về máy` : 'quay hẳn ra sau, không thấy mặt';
    else if (ay < 12) dau = 'mặt hướng thẳng máy';
    else dau = `quay mặt sang ${toLeft ? 'trái' : 'phải'} ~${n5(ay)}°`;
    if (Math.abs(F.tilt) > 7) dau += `, nghiêng đầu về vai ${F.tilt > 0 ? 'trái' : 'phải'}`;
    out.push({ part: 'Đầu', side: 'C', text: dau });
    let mat;
    if (b >= 118 && ay >= 100) mat = 'nhìn ra xa, phía trước mặt';
    else if (ay < 15 && Math.abs(F.pitch) < 12) mat = 'nhìn thẳng vào ống kính';
    else if (F.pitch > 14) mat = ay < 25 ? 'nhìn xuống, hơi cúi' : `nhìn xuống chếch sang ${toLeft ? 'trái' : 'phải'}`;
    else if (F.pitch < -12) mat = ay < 25 ? 'ngẩng cằm, nhìn lên' : `nhìn lên chếch sang ${toLeft ? 'trái' : 'phải'}`;
    else mat = `nhìn theo hướng mặt, ra xa bên ${toLeft ? 'trái' : 'phải'}`;
    out.push({ part: 'Mắt', side: 'C', text: mat });
  }
  out.push({ part: 'Tay trái', side: 'L', text: armCue(p, 'L', F) });
  out.push({ part: 'Tay phải', side: 'R', text: armCue(p, 'R', F) });
  out.push(...legCues(p, F));
  return out;
}

// ---------- lật dáng (gương) ----------
export function mirror(p) {
  const sw = (arr, f) => { const a = arr.map(f); for (const [i, j] of PAIRS) [a[i], a[j]] = [a[j], a[i]]; return a; };
  return { ...p, pts: sw(p.pts, ([x, y]) => [1 - x, y]), w3: sw(p.w3, ([x, y, z]) => [-x, y, z]), vis: p.vis ? sw(p.vis, (v) => v) : p.vis };
}

// ---------- từ kết quả AI ----------
/** Người (33 điểm từ AI, toạ độ ảnh 0–1) → dáng. W, H: cỡ ảnh (để đẳng hướng). */
export function fromDetection(pts, W, H) {
  const r = W / H;
  const hasWorld = pts.every((q) => Number.isFinite(q.wx));
  return {
    pts: pts.map((q) => [q.x, q.y]),
    // ưu tiên toạ độ 3D thật (mét) của AI; không có thì dùng toạ độ ảnh (z cùng thang với x)
    w3: pts.map((q) => hasWorld ? [q.wx, q.wy, q.wz] : [q.x * r, q.y, q.z * r]),
    vis: pts.map((q) => (q.v ?? 1) > 0.5 ? 1 : 0),
    ratio: r,
  };
}
/** Gọn lại để lưu (≈2KB). */
export function pack(p) {
  const r4 = (v) => Math.round(v * 1e4) / 1e4, r3 = (v) => Math.round(v * 1e3) / 1e3;
  return { ...p, pts: p.pts.map((q) => q.map(r4)), w3: p.w3.map((q) => q.map(r3)) };
}

// ---------- vẽ ----------
const BONES = [
  ['L', J.shL, J.elL], ['L', J.elL, J.wrL], ['R', J.shR, J.elR], ['R', J.elR, J.wrR],
  ['L', J.hipL, J.knL], ['L', J.knL, J.anL], ['L', J.anL, J.ftL], ['R', J.hipR, J.knR], ['R', J.knR, J.anR], ['R', J.anR, J.ftR],
  ['C', J.shL, J.shR], ['C', J.hipL, J.hipR], ['L', J.shL, J.hipL], ['R', J.shR, J.hipR],
];
const f1 = (v) => (Math.round(v * 10) / 10).toString();
/** SVG bộ xương trong khung W×H. mini = biểu tượng nhỏ trên thẻ chọn. ghost = nét mờ (dáng người thật trong ảnh). */
export function poseSVG(p, Wd, Hd, { mini = false, ghost = false, labels = true } = {}) {
  if (!p) return '';
  const P = p.pts.map(([x, y]) => [x * Wd, y * Hd]);
  const v = (k) => vis(p, k);
  const sh = len(sub(P[J.shL], P[J.shR])), hp = len(sub(mid(P[J.shL], P[J.shR]), mid(P[J.hipL], P[J.hipR])));
  const unit = Math.max(sh, hp * 0.75, 6);
  const sw = mini ? Math.max(1.4, unit * 0.16) : Math.max(3, unit * 0.13);
  const out = [];
  const op = ghost ? 0.45 : 1;
  // thân
  if (v(J.shL) && v(J.shR) && v(J.hipL) && v(J.hipR)) {
    const t = [P[J.shL], P[J.shR], P[J.hipR], P[J.hipL]];
    out.push(`<path d="M${t.map((q) => f1(q[0]) + ' ' + f1(q[1])).join('L')}Z" fill="rgba(255,255,255,${ghost ? 0.06 : 0.16})" stroke="none"/>`);
  }
  for (const [s, a, b] of BONES) {
    if (!v(a) || !v(b)) continue;
    out.push(`<line x1="${f1(P[a][0])}" y1="${f1(P[a][1])}" x2="${f1(P[b][0])}" y2="${f1(P[b][1])}" stroke="${COLORS[s]}" stroke-width="${f1(s === 'C' ? sw * 0.6 : sw)}" stroke-linecap="round" opacity="${op}"/>`);
  }
  // khớp
  if (!mini) for (const k of [J.elL, J.elR, J.wrL, J.wrR, J.knL, J.knR, J.anL, J.anR]) if (v(k))
    out.push(`<circle cx="${f1(P[k][0])}" cy="${f1(P[k][1])}" r="${f1(sw * 0.62)}" fill="#111" stroke="${k % 2 ? COLORS.L : COLORS.R}" stroke-width="${f1(sw * 0.4)}" opacity="${op}"/>`);
  // đầu + hướng nhìn
  const ears = [J.earL, J.earR].filter(v), hc = ears.length === 2 ? mid(P[J.earL], P[J.earR]) : v(J.nose) ? P[J.nose] : null;
  if (hc) {
    const hr = Math.max(unit * 0.3, ears.length === 2 ? len(sub(P[J.earL], P[J.earR])) * 0.62 : 0);
    out.push(`<circle cx="${f1(hc[0])}" cy="${f1(hc[1])}" r="${f1(hr)}" fill="rgba(255,255,255,${ghost ? 0.05 : 0.14})" stroke="#fff" stroke-width="${f1(sw * 0.55)}" opacity="${op}"/>`);
    if (v(J.nose) && !ghost) {
      const F = features(p), yaw = F.yawCam * Math.PI / 180, pit = F.pitch * Math.PI / 180;
      // mũi tên hướng mặt (chiếu lên mặt phẳng ảnh): ngang theo yaw, dọc theo cúi/ngẩng
      const dx = Math.sin(yaw), dy = Math.sin(pit) * 0.8, L = Math.hypot(dx, dy);
      if (L > 0.17 && Math.abs(F.body) < 150) {
        const u = [dx / L, dy / L], a = add(hc, mul(u, hr * 1.05)), b = add(hc, mul(u, hr * (mini ? 2.2 : 2.6)));
        out.push(`<line x1="${f1(a[0])}" y1="${f1(a[1])}" x2="${f1(b[0])}" y2="${f1(b[1])}" stroke="#ffd54a" stroke-width="${f1(sw * 0.55)}" stroke-linecap="round"/>`);
        const n = [-u[1], u[0]], h1 = add(b, add(mul(u, -hr * 0.45), mul(n, hr * 0.3))), h2 = add(b, add(mul(u, -hr * 0.45), mul(n, -hr * 0.3)));
        out.push(`<path d="M${f1(h1[0])} ${f1(h1[1])}L${f1(b[0])} ${f1(b[1])}L${f1(h2[0])} ${f1(h2[1])}" fill="none" stroke="#ffd54a" stroke-width="${f1(sw * 0.55)}" stroke-linecap="round" stroke-linejoin="round"/>`);
      } else if (!mini && L <= 0.17) {
        // nhìn thẳng máy: chấm giữa mặt
        out.push(`<circle cx="${f1(hc[0])}" cy="${f1(hc[1])}" r="${f1(sw * 0.5)}" fill="#ffd54a"/>`);
      }
    }
  }
  // nhãn tay / chân
  if (!mini && labels && !ghost) {
    const fs = Math.max(10, Math.min(13, unit * 0.32));
    for (const [k, t, s] of [[J.wrL, 'tay T', 'L'], [J.wrR, 'tay P', 'R'], [J.anL, 'chân T', 'L'], [J.anR, 'chân P', 'R']]) {
      if (!v(k)) continue;
      const out_ = (P[k][0] - mid(P[J.shL], P[J.shR])[0]) >= 0 ? 1 : -1;
      const x = P[k][0] + out_ * (sw + 4), anchor = out_ > 0 ? 'start' : 'end';
      out.push(`<text x="${f1(x)}" y="${f1(P[k][1] + fs * 0.35)}" font-size="${f1(fs)}" text-anchor="${anchor}" fill="${COLORS[s]}" class="pl">${t}</text>`);
    }
  }
  return out.join('');
}

// ---------- so dáng ----------
/** Toạ độ trong hệ thân (gốc giữa vai, đơn vị = dài thân, trục y dọc thân xuống). */
function torsoFrame(p) {
  const P = p.pts, r = p.ratio || 1;
  const iso = (q) => [q[0] * r, q[1]];
  const o = mid(iso(P[J.shL]), iso(P[J.shR])), hm = mid(iso(P[J.hipL]), iso(P[J.hipR]));
  const ey0 = sub(hm, o), T = len(ey0) || 1, ey = mul(ey0, 1 / T), ex = [ey[1], -ey[0]];
  const ld = (iso(P[J.shL])[0] - iso(P[J.shR])[0]) >= 0 ? 1 : -1;
  return (k) => { const d = sub(iso(P[k]), o); return [dot(d, ex) / T * ld, dot(d, ey) / T]; };   // x + = về bên trái người mẫu
}
const PARTS = [
  { name: 'Tay trái', side: 'L', ks: [[J.wrL, 1], [J.elL, 0.6]], lr: 1 },
  { name: 'Tay phải', side: 'R', ks: [[J.wrR, 1], [J.elR, 0.6]], lr: -1 },
  { name: 'Chân trái', side: 'L', ks: [[J.anL, 1], [J.knL, 0.7]], lr: 1 },
  { name: 'Chân phải', side: 'R', ks: [[J.anR, 1], [J.knR, 0.7]], lr: -1 },
];
/**
 * So dáng thật (cur) với dáng mẫu (tpl). Trả về { score 0–100, items:[{part, side, ok, text}] }.
 * Hướng dẫn chỉnh tính theo người được chụp: "ra ngoài" = xa thân về phía bên đó.
 */
export function compare(tpl, cur) {
  const A = torsoFrame(tpl), B = torsoFrame(cur), items = [];
  let sum = 0, wsum = 0;
  for (const part of PARTS) {
    const ks = part.ks.filter(([k]) => vis(tpl, k) && vis(cur, k));
    if (!ks.length) { items.push({ part: part.name, side: part.side, ok: null, text: 'không so được (khuất / ngoài khung)' }); continue; }
    let dx = 0, dy = 0, w = 0, err = 0;
    for (const [k, wk] of ks) { const a = A(k), b = B(k), d = sub(a, b); dx += d[0] * wk; dy += d[1] * wk; w += wk; err += len(d) * wk; }
    dx /= w; dy /= w; err /= w;
    const s = Math.max(0, 1 - err / 0.7);
    sum += s * w; wsum += w;
    if (err < 0.22) { items.push({ part: part.name, side: part.side, ok: true, text: 'đúng rồi' }); continue; }
    const t = [];
    if (dy < -0.15) t.push(part.name.startsWith('Tay') ? 'đưa cao lên' : 'co / nhấc lên cao hơn');
    else if (dy > 0.15) t.push(part.name.startsWith('Tay') ? 'hạ thấp xuống' : 'duỗi xuống thấp hơn');
    const out = dx * part.lr;
    if (out > 0.15) t.push(part.name.startsWith('Tay') ? 'mở ra xa thân' : 'đặt chân rộng ra ngoài');
    else if (out < -0.15) t.push(part.name.startsWith('Tay') ? 'thu vào sát / vắt qua thân' : 'khép vào trong');
    items.push({ part: part.name, side: part.side, ok: false, text: t.join(', ') || 'chỉnh lại theo hình mẫu' });
  }
  // thân + đầu
  const Ft = features(tpl), Fc = features(cur);
  const db = Ft.body - Fc.body;
  const bodyOk = Math.abs(db) < 25;
  items.unshift({ part: 'Thân', side: 'C', ok: bodyOk, text: bodyOk ? 'đúng góc xoay' : `xoay thân thêm ~${n5(db)}° về bên ${db > 0 ? 'trái' : 'phải'}` });
  sum += (bodyOk ? 1 : Math.max(0, 1 - Math.abs(db) / 90)) * 0.8; wsum += 0.8;
  if (vis(tpl, J.nose) && vis(cur, J.nose)) {
    const dyaw = (Ft.yawCam - Fc.yawCam) * Fc.ld, dp = Ft.pitch - Fc.pitch;
    const ok = Math.abs(dyaw) < 15 && Math.abs(dp) < 12;
    const t = [];
    if (Math.abs(dyaw) >= 15) t.push(`quay mặt sang ${dyaw > 0 ? 'trái' : 'phải'} thêm ~${n5(dyaw)}°`);
    if (dp >= 12) t.push('cúi nhẹ xuống'); else if (dp <= -12) t.push('ngẩng cằm lên');
    items.splice(1, 0, { part: 'Đầu / mắt', side: 'C', ok, text: ok ? 'đúng hướng nhìn' : t.join(', ') });
    sum += (ok ? 1 : Math.max(0, 1 - (Math.abs(dyaw) + Math.abs(dp)) / 90)) * 0.8; wsum += 0.8;
  }
  return { score: Math.round(100 * sum / (wsum || 1)), items };
}

/**
 * Khung cắt (hệ F) đặt người thật trùng dáng mẫu: bình phương tối thiểu cho x0, y0, h (w = ratio·h)
 * trên các khớp thân chính thấy được ở cả hai. curF(k) → [x, y] hệ F của khớp k trên ảnh.
 */
export function fitRect(tpl, curF, curVis, ratio) {
  const ks = [J.nose, J.shL, J.shR, J.hipL, J.hipR, J.knL, J.knR, J.anL, J.anR].filter((k) => vis(tpl, k) && curVis[k]);
  if (ks.length < 3) return null;
  // x = x0 + u·ratio·h ; y = y0 + v·h  → ẩn (x0, y0, h)
  let A = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
  const addRow = (row, val, wt = 1) => { for (let i = 0; i < 3; i++) { b[i] += wt * row[i] * val; for (let j = 0; j < 3; j++) A[i][j] += wt * row[i] * row[j]; } };
  for (const k of ks) {
    const [u, v] = tpl.pts[k], [x, y] = curF(k), wt = k >= J.knL ? 0.6 : 1;
    addRow([1, 0, u * ratio], x, wt); addRow([0, 1, v], y, wt);
  }
  const sol = solve3(A, b);
  if (!sol || !(sol[2] > 0)) return null;
  const [x0, y0, h] = sol;
  return { cx: x0 + ratio * h / 2, cy: y0 + h / 2, w: ratio * h, h, anchor: curF(ks[0]) };
}
function solve3(A, b) {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 4; k++) M[r][k] -= f * M[c][k]; }
  }
  return [M[0][3] / M[0][0], M[1][3] / M[1][1], M[2][3] / M[2][2]];
}

// ---------- hướng dẫn soạn sẵn cho dáng có sẵn ----------
// steps: làm theo thứ tự (chân → thân → tay → đầu → mắt), side: L/R/C để tô màu. cam: tầm máy (at: 0 đỉnh đầu … 1 bàn chân) + độ chúc (+ xuống).
export const GUIDE = {
  'd-thang': { cam: { at: 0.5, pitch: -3 }, tip: 'Thả lỏng vai, hít nhẹ rồi thở ra ngay trước khi bấm – vai sẽ hạ tự nhiên.', steps: [
    ['C', 'Hai chân', 'đứng rộng bằng hông, mũi chân hơi chĩa ra'], ['L', 'Chân trái', 'chùng gối rất nhẹ, không khoá thẳng gối'],
    ['C', 'Thân', 'thẳng mặt về máy, ưỡn ngực nhẹ, hạ vai'], ['L', 'Tay trái', 'thả xuôi, cách người một nắm tay'], ['R', 'Tay phải', 'thả xuôi, ngón tay khép mềm'],
    ['C', 'Đầu', 'đưa cằm ra trước rồi hạ nhẹ (cổ không bị ngắn)'], ['C', 'Mắt', 'nhìn thẳng ống kính']] },
  'd-tui': { cam: { at: 0.55, pitch: -4 }, tip: 'Chỉ đút ngón cái hoặc nửa bàn tay vào túi, để khuỷu tay mở – nhìn tự nhiên hơn đút cả bàn.', steps: [
    ['R', 'Chân phải', 'trụ, dồn trọng tâm'], ['L', 'Chân trái', 'chùng gối, mũi chân chĩa ra ngoài, gối hướng vào trong'],
    ['C', 'Thân', 'xoay nhẹ ~20° sang phải, hông đẩy về chân trụ'], ['L', 'Tay trái', 'đút túi quần (nửa bàn tay), khuỷu mở ra'], ['R', 'Tay phải', 'thả lỏng hoặc cầm điện thoại / túi'],
    ['C', 'Đầu', 'quay mặt sang trái ~25°, hơi nghiêng'], ['C', 'Mắt', 'nhìn theo hướng mặt, ra xa']] },
  'd-hong': { cam: { at: 0.5, pitch: -3 }, tip: 'Tay chống hông đặt cao ở eo (không phải ở hông) để eo trông nhỏ, khuỷu kéo hơi ra sau.', steps: [
    ['R', 'Chân phải', 'trụ, dồn trọng tâm'], ['L', 'Chân trái', 'bước ra trước nửa bước, mũi chân hướng máy'],
    ['C', 'Thân', 'xoay 3/4 (~30°), vai phải gần máy'], ['L', 'Tay trái', 'chống eo, khuỷu mở ra ngoài, kéo nhẹ ra sau'], ['R', 'Tay phải', 'thả lỏng xuôi theo người'],
    ['C', 'Đầu', 'quay về phía máy, nghiêng nhẹ về vai phải'], ['C', 'Mắt', 'nhìn thẳng ống kính']] },
  'd-khoanh': { cam: { at: 0.4, pitch: -2 }, tip: 'Khoanh lỏng, để lộ ngón tay trên bắp tay; đừng siết chặt kẻo vai nhô lên.', steps: [
    ['C', 'Hai chân', 'đứng rộng bằng vai, trọng tâm đều'], ['C', 'Thân', 'thẳng mặt về máy, lưng thẳng'],
    ['L', 'Tay trái', 'vắt ngang trước ngực, bàn tay đặt lên bắp tay phải'], ['R', 'Tay phải', 'vắt ngang dưới tay trái, bàn tay kẹp nhẹ bắp tay trái'],
    ['C', 'Đầu', 'ngẩng cằm nhẹ'], ['C', 'Mắt', 'nhìn thẳng ống kính, tự tin']] },
  'd-toc': { cam: { at: 0.35, pitch: -2 }, tip: 'Vuốt chậm và bấm liên tục (chụp liên tiếp) – chọn khung tóc bay đẹp nhất.', steps: [
    ['L', 'Chân trái', 'trụ'], ['R', 'Chân phải', 'chùng gối, đặt chéo nhẹ trước chân trái'],
    ['C', 'Thân', 'xoay nhẹ sang phải'], ['R', 'Tay phải', 'đưa lên vuốt tóc ra sau, khuỷu chĩa lên cao'], ['L', 'Tay trái', 'thả lỏng'],
    ['C', 'Đầu', 'nghiêng về vai phải, cằm hơi cúi'], ['C', 'Mắt', 'nhìn xuống hoặc liếc ra xa']] },
  'd-34': { cam: { at: 0.5, pitch: -3 }, tip: 'Góc 3/4 làm người trông thon hơn đứng thẳng mặt – xoay hông trước, vai theo sau.', steps: [
    ['R', 'Chân phải', 'ở sau, trụ'], ['L', 'Chân trái', 'ở trước, mũi chân chĩa về máy'],
    ['C', 'Thân', 'xoay ~45°, vai trái gần máy'], ['L', 'Tay trái', 'thả xuôi, sát người'], ['R', 'Tay phải', 'thả xuôi phía sau'],
    ['C', 'Đầu', 'quay mặt về máy nhiều hơn thân'], ['C', 'Mắt', 'nhìn ống kính']] },
  'd-buoc': { cam: { at: 0.7, pitch: -6 }, tip: 'Đi thật chậm qua lại 3–4 lần, chụp liên tiếp; chọn khung chân trước vừa chạm đất.', steps: [
    ['L', 'Chân trái', 'bước dài về trước, gót chạm đất'], ['R', 'Chân phải', 'ở sau, nhấc gót'],
    ['C', 'Thân', 'thẳng, hơi xoay theo bước'], ['L', 'Tay trái', 'vung nhẹ ra sau'], ['R', 'Tay phải', 'vung nhẹ ra trước'],
    ['C', 'Đầu', 'quay sang trái ~40°'], ['C', 'Mắt', 'nhìn về hướng đi, không nhìn máy']] },
  'd-ngoai': { cam: { at: 0.45, pitch: -3 }, tip: 'Quay lưng trước, rồi chỉ xoay đầu + vai lại – đừng xoay cả người.', steps: [
    ['C', 'Hai chân', 'quay lưng về máy, đứng tự nhiên'], ['C', 'Thân', 'quay lưng, vai trái xoay nhẹ về máy'],
    ['L', 'Tay trái', 'thả lỏng'], ['R', 'Tay phải', 'thả lỏng'],
    ['C', 'Đầu', 'ngoái qua vai trái nhìn lại'], ['C', 'Mắt', 'liếc về ống kính']] },
  'd-cam': { cam: { at: 0.25, pitch: 0 }, tip: 'Tay chạm cằm thật nhẹ, không tì mặt lên tay (mặt sẽ bị đẩy lệch).', steps: [
    ['C', 'Hai chân', 'đứng thả lỏng, trọng tâm chân phải'], ['C', 'Thân', 'xoay nhẹ, hơi đổ về trước'],
    ['L', 'Tay trái', 'vắt ngang bụng, đỡ khuỷu tay phải'], ['R', 'Tay phải', 'gập khuỷu, đầu ngón tay chạm nhẹ cằm'],
    ['C', 'Đầu', 'cúi nhẹ, quay sang phải ~10°'], ['C', 'Mắt', 'nhìn thẳng ống kính']] },
  'd-sauDau': { cam: { at: 0.45, pitch: -4 }, tip: 'Khuỷu mở rộng ra hai bên, không khép vào mặt; ưỡn ngực nhẹ.', steps: [
    ['R', 'Chân phải', 'trụ'], ['L', 'Chân trái', 'chùng gối, mũi chân ra ngoài'],
    ['C', 'Thân', 'thẳng mặt về máy, ưỡn ngực'], ['L', 'Tay trái', 'đặt sau gáy, khuỷu mở rộng'], ['R', 'Tay phải', 'đặt sau gáy, khuỷu mở rộng'],
    ['C', 'Đầu', 'ngẩng cằm nhẹ'], ['C', 'Mắt', 'nhìn lên hoặc nhắm hờ']] },
  'd-ngoi': { cam: { at: 0.55, pitch: 2 }, tip: 'Ngồi sát mép, lưng thẳng; người chụp hạ thấp xuống ngang vai người ngồi.', steps: [
    ['C', 'Hai chân', 'ngồi co hai gối lên trước ngực, bàn chân sát nhau'], ['C', 'Thân', 'lưng thẳng, xoay nhẹ ~20°'],
    ['L', 'Tay trái', 'ôm vòng trước gối'], ['R', 'Tay phải', 'ôm vòng trước gối, nắm cổ tay trái'],
    ['C', 'Đầu', 'tựa nhẹ lên gối hoặc nghiêng về vai trái'], ['C', 'Mắt', 'nhìn ống kính']] },
  'd-cheo': { cam: { at: 0.6, pitch: -4 }, tip: 'Bắt chéo ở cổ chân chứ không ở đầu gối – chân trông dài và thon hơn.', steps: [
    ['R', 'Chân phải', 'trụ, dồn trọng tâm'], ['L', 'Chân trái', 'bắt chéo qua trước chân phải, mũi chân chạm đất'],
    ['C', 'Thân', 'xoay nhẹ ~20°, hông đẩy về chân trụ'], ['L', 'Tay trái', 'thả lỏng hoặc cầm túi'], ['R', 'Tay phải', 'thả lỏng'],
    ['C', 'Đầu', 'nghiêng nhẹ về vai trái'], ['C', 'Mắt', 'nhìn thẳng ống kính']] },
};
/** Thứ tự làm theo cho người mẫu (chân → thân → tay → đầu → mắt) từ describe(). */
export function steps(p) {
  const rows = describe(p), rank = (r) => r.part.startsWith('Chân') ? 0 : r.part === 'Thân' ? 1 : r.part.startsWith('Tay') ? 2 : r.part === 'Đầu' ? 3 : 4;
  return rows.slice().sort((a, b) => rank(a) - rank(b)).map((r) => [r.side, r.part, r.text]);
}
