// Góc máy của một bức ảnh người: máy cầm cao bao nhiêu (ngang bộ phận nào), chúc / ngửa bao nhiêu độ,
// đứng cách bao xa, khung lấy tới đâu, người đặt ở đâu, đường chân trời nằm đâu.
//
// Nguyên lý: khi máy cầm thẳng, đường chân trời luôn nằm NGANG TẦM MÁY → chân trời cắt người ở hông thì máy cao ngang hông.
//  - Có chân trời rõ trong ảnh: dùng luôn.
//  - Không có: ước độ chúc / ngửa của máy từ dáng 3D (người đứng thẳng mà trong ảnh "ngả" về phía máy = máy đang chúc xuống),
//    rồi suy ra chỗ chân trời với ống kính 1x của điện thoại (góc nhìn cạnh dài ~67°).
// Không phụ thuộc giao diện.

const J = { eyeL: 2, eyeR: 5, nose: 0, shL: 11, shR: 12, hipL: 23, hipR: 24, knL: 25, knR: 26, anL: 27, anR: 28, heelL: 29, heelR: 30, ftL: 31, ftR: 32 };
const F_LONG = 0.75;               // tiêu cự ống 1x tính theo cạnh dài ảnh (≈ 26mm tương đương)
const mid = (a, b) => a.map((v, i) => (v + b[i]) / 2);
const deg = (r) => r * 180 / Math.PI, rad = (d) => d * Math.PI / 180;
const r5 = (v) => Math.round(Math.abs(v) / 5) * 5;

/**
 * p: dáng { pts (0–1 theo khung), w3 (3D, y xuống, z ra xa máy), vis, ratio }.
 * horizon: { y (0–1), angle, strength } dò từ ảnh (có thể null).
 * Trả về { pitch (độ, + = chúc xuống), hy (0–1, chỗ chân trời / tầm máy trong khung), from: 'anh'|'uoc', at (0 = đỉnh đầu … 1 = bàn chân),
 *          level (chữ: ngang hông…), heightM (m, ước), dist1x (m), frame (chữ), fill (người chiếm % khung), x (vị trí ngang 0–1), top (khoảng trên đầu) }
 */
export function estimate(p, horizon = null) {
  if (!p?.pts) return null;
  const P = p.pts, W = p.w3, v = (k) => !p.vis || p.vis[k];
  const ratio = p.ratio || 3 / 4;
  const fh = ratio >= 1 ? F_LONG * ratio : F_LONG;     // tiêu cự / chiều cao khung (cạnh dài = ngang khi ảnh ngang)
  const row = (k) => P[k][1];
  const sh = mid(P[J.shL], P[J.shR]), hip = mid(P[J.hipL], P[J.hipR]);
  const legs = v(J.anL) && v(J.anR) && v(J.knL) && v(J.knR);
  // ---- độ chúc của máy từ dáng 3D ----
  let pitch = 0;
  if (W) {
    const up = (a, b) => { const u = a.map((x, i) => x - b[i]); return deg(Math.atan2(-u[2], -u[1])); };
    const Wsh = mid(W[J.shL], W[J.shR]), Whip = mid(W[J.hipL], W[J.hipR]);
    const torso = up(Wsh, Whip);
    const standing = legs && Math.abs(row(J.knL) - hip[1]) > 0.35 * Math.abs(hip[1] - sh[1]);
    pitch = standing ? (up(Wsh, mid(W[J.anL], W[J.anR])) * 0.6 + torso * 0.4) : torso;
    pitch = Math.max(-35, Math.min(35, pitch - 3));    // thân người thường hơi đổ trước ~3°
  }
  // ---- tầm máy (chân trời) ----
  let hy, from;
  const hyPose = 0.5 - fh * Math.tan(rad(pitch));
  if (horizon && horizon.strength >= 0.6 && Math.abs(horizon.y - hyPose) < 0.3) { hy = horizon.y; from = 'anh'; }
  else { hy = hyPose; from = 'uoc'; }
  if (from === 'anh') pitch = deg(Math.atan((0.5 - hy) / fh));   // có chân trời thật: tính lại độ chúc cho khớp
  // ---- chỗ chân trời cắt người ----
  const eye = v(J.eyeL) && v(J.eyeR) ? mid(P[J.eyeL], P[J.eyeR])[1] : P[J.nose][1];
  const headTop = eye - Math.max(0.02, (sh[1] - eye) * 0.8);
  const feet = legs ? Math.max(row(J.anL), row(J.anR)) + Math.abs(row(J.anL) - row(J.knL)) * 0.12 : null;
  const marks = [[headTop, 'đỉnh đầu', 0], [eye, 'mắt', 0.06], [sh[1], 'vai', 0.18], [sh[1] + (hip[1] - sh[1]) * 0.45, 'ngực', 0.3], [hip[1], 'hông', 0.48]];
  if (legs) marks.push([(row(J.knL) + row(J.knR)) / 2, 'gối', 0.72], [feet, 'mặt đất', 1]);
  let level, at = null;
  if (hy < headTop - 0.04) level = 'cao hơn đầu';
  else if (feet != null && hy > feet + 0.01) level = 'sát đất, thấp hơn chân';
  else {
    let best = marks[0];
    for (const m of marks) if (Math.abs(m[0] - hy) < Math.abs(best[0] - hy)) best = m;
    level = best[1] === 'mặt đất' ? 'gần mặt đất' : 'ngang ' + best[1];
    // vị trí trên người (0 đầu → 1 chân), nội suy giữa hai mốc
    for (let i = 0; i < marks.length - 1; i++) {
      const [y0, , a0] = marks[i], [y1, , a1] = marks[i + 1];
      if (hy >= y0 && hy <= y1 && y1 > y0) { at = a0 + (a1 - a0) * (hy - y0) / (y1 - y0); break; }
    }
    if (at == null) at = hy < marks[0][0] ? 0 : marks[marks.length - 1][2];
  }
  if (hy < headTop - 0.04) at = -0.1; else if (feet != null && hy > feet) at = 1.05;
  // ---- độ cao máy (m) và khoảng cách với ống 1x (theo số đo 3D của AI) ----
  let heightM = null, dist1x = null;
  if (W && legs) {
    const ground = Math.max(W[J.anL][1], W[J.anR][1]) + 0.07;
    const Weye = v(J.eyeL) && v(J.eyeR) ? mid(W[J.eyeL], W[J.eyeR])[1] : W[J.nose][1];
    const hM = ground - Weye + 0.11;             // cao người (m)
    const hImg = (feet ?? 1) - headTop;
    if (hM > 0.5 && hImg > 0.05) {
      dist1x = fh * hM / hImg;
      if (at != null) heightM = Math.max(0, hM * (1 - Math.max(0, Math.min(1.05, at))));
      if (at < 0) heightM = hM + 0.2;
    }
  } else if (W) {
    const T = Math.hypot(...mid(W[J.shL], W[J.shR]).map((x, i) => x - mid(W[J.hipL], W[J.hipR])[i]));
    const tImg = Math.abs(hip[1] - sh[1]);
    if (T > 0.2 && tImg > 0.03) dist1x = fh * T / tImg;
  }
  // ---- khung ----
  const inF = (y) => y != null && y <= 1.0;
  let frame;
  if (legs && inF(feet)) frame = 'toàn thân';
  else if (legs && inF((row(J.knL) + row(J.knR)) / 2)) frame = '3/4 người (tới gối)';
  else if (inF(hip[1])) frame = 'nửa người (tới hông)';
  else frame = 'cận (ngực trở lên)';
  const fill = Math.round(100 * Math.min(1, (Math.min(1, feet ?? 1) - Math.max(0, headTop))));
  const x = P[J.nose][0];
  return { pitch: Math.round(pitch), hy: Math.round(hy * 1e4) / 1e4, from, at, level, heightM, dist1x, frame, fill, x, top: Math.max(0, headTop) };
}

/** Lời dặn cho người cầm máy: [{part, text}]. */
export function cues(c) {
  if (!c) return [];
  const out = [];
  const hm = c.heightM != null ? ` (~${(Math.round(c.heightM * 10) / 10).toString().replace('.', ',')}m)` : '';
  out.push({ part: 'Độ cao máy', text: `${c.level}${hm}` + (c.from === 'uoc' ? ' · ước lượng' : '') });
  const a = Math.abs(c.pitch);
  out.push({ part: 'Góc máy', text: a < 4 ? 'cầm thẳng, không chúc không ngửa' : c.pitch > 0 ? `chúc xuống ~${r5(c.pitch) || a}°` : `ngửa lên ~${r5(c.pitch) || a}°` });
  if (c.at != null && c.at >= 0.4 && c.pitch <= 2 && c.frame === 'toàn thân') out.push({ part: 'Hiệu ứng', text: 'máy thấp → chân trông dài, dáng cao' });
  else if (c.pitch >= 10) out.push({ part: 'Hiệu ứng', text: 'máy cao chúc xuống → mặt to, người nhỏ lại' });
  if (c.dist1x) {
    const d = c.dist1x, f = (x) => (Math.round(x * 2) / 2).toString().replace('.', ',');
    out.push({ part: 'Khoảng cách', text: d < 2.2 ? `~${f(d)}m với 1x · đỡ méo hơn: lùi ~${f(d * 2)}m, zoom 2x` : `~${f(d)}m với 1x (hoặc ~${f(d * 2)}m với 2x)` });
  }
  const pos = c.x < 0.4 ? 'lệch trái (đường 1/3)' : c.x > 0.6 ? 'lệch phải (đường 1/3)' : 'giữa khung';
  out.push({ part: 'Khung', text: `${c.frame}, người cao ~${c.fill}% khung, ${pos}` });
  out.push({ part: 'Chân trời', text: `cách mép trên ~${Math.round(c.hy * 100)}% khung · giữ thật ngang` });
  return out;
}

/** So góc máy hiện tại (cur) với mẫu (tpl): [{part, ok, text}] */
export function compareCam(tpl, cur) {
  if (!tpl || !cur || tpl.at == null || cur.at == null) return [];
  const d = cur.at - tpl.at, out = [];
  // at lớn = tầm máy thấp trên người → muốn thấp hơn mẫu thì at hiện tại nhỏ hơn
  out.push(Math.abs(d) < 0.12
    ? { part: 'Độ cao máy', ok: true, text: `đúng tầm (${cur.level})` }
    : { part: 'Độ cao máy', ok: false, text: `${d < 0 ? 'hạ máy thấp xuống' : 'nâng máy cao lên'}: ${tpl.level} (đang ${cur.level})` });
  const dp = tpl.pitch - cur.pitch;
  out.push(Math.abs(dp) < 6
    ? { part: 'Góc máy', ok: true, text: 'đúng góc chúc / ngửa' }
    : { part: 'Góc máy', ok: false, text: dp > 0 ? `chúc máy xuống thêm ~${r5(dp) || Math.round(Math.abs(dp))}°` : `ngửa máy lên thêm ~${r5(dp) || Math.round(Math.abs(dp))}°` });
  return out;
}

/** Góc máy gợi ý cho dáng có sẵn: at (0 đầu → 1 chân) + độ chúc. Đặt chân trời theo đó trong khung của dáng. */
export function presetCam(p, at = 0.5, pitch = -3) {
  const P = p.pts, eye = mid(P[J.eyeL], P[J.eyeR])[1], sh = mid(P[J.shL], P[J.shR])[1];
  const top = eye - (sh - eye) * 0.8;
  const feet = Math.max(P[J.anL][1], P[J.anR][1]) + 0.01;
  const hy = top + (feet - top) * at;
  const c = estimate({ ...p, w3: null }, null);
  return { ...c, pitch, hy: Math.round(hy * 1e4) / 1e4, from: 'goi-y', at, level: atLevel(at), heightM: Math.max(0, 1.65 * (1 - at)), dist1x: F_LONG * 1.65 / (feet - top) };
}
function atLevel(at) {
  const L = [[0, 'đỉnh đầu'], [0.06, 'mắt'], [0.18, 'vai'], [0.3, 'ngực'], [0.48, 'hông'], [0.72, 'gối'], [1, 'mặt đất']];
  let b = L[0];
  for (const l of L) if (Math.abs(l[0] - at) < Math.abs(b[0] - at)) b = l;
  return b[1] === 'mặt đất' ? 'gần mặt đất' : 'ngang ' + b[1];
}
