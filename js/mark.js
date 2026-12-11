// Dấu logo STL dùng trong giao diện: quả cầu vòng xoắn (vòng tròn ngoài + các elip đồng tâm xoay lệch dần) + sao 3 cánh.
// Cùng hình học với tools/logo/logo.html. Dùng cho: biểu tượng AI, vòng chờ (tải, xử lý), lớp phủ "AI đang chạy".
//   markSVG({ n, spin, progress })  – SVG vẽ bằng currentColor, cỡ theo CSS (.mk)
//   starSVG()                       – riêng ngôi sao 3 cánh, cao 1em, đứng cạnh chữ (thay cho ký tự ✦)
//   markRings(n)                    – HTML các vòng bằng thẻ div (to, xoay trên GPU) cho lớp phủ trên ảnh

const f4 = (v) => v.toFixed(4);

/** Đường viền sao 3 cánh: đỉnh nhọn, cạnh lõm; r = bán kính đỉnh. */
export function starPath(r = 1, inner = 0.17) {
  const ri = r * inner, pts = [];
  for (let i = 0; i < 3; i++) {
    const A = (-90 + i * 120) * Math.PI / 180, B = A + Math.PI / 3;
    pts.push([r * Math.cos(A), r * Math.sin(A)], [ri * Math.cos(B), ri * Math.sin(B)]);
  }
  const p = (q) => `${f4(q[0])} ${f4(q[1])}`;
  let d = `M${p(pts[0])}`;
  for (let i = 0; i < 3; i++) d += ` Q${p(pts[2 * i + 1])} ${p(pts[(2 * i + 2) % 6])}`;
  return d + 'Z';
}

/** Thông số từng elip: bán trục a, b và góc xoay (độ) – trong ra ngoài. */
export function rings(n = 4, R = 1) {
  const a0 = 0.82, b0 = 0.38, r0 = 52, r1 = 14, out = [];
  for (let k = 0; k < n; k++) {
    const t = k / n;
    out.push({ a: R * (a0 + (1 - a0) * t), b: R * (b0 + (1 - b0) * t), rot: r0 + (r1 - r0) * t });
  }
  return out;
}

/**
 * n: số elip (4 như logo; 2 cho icon nhỏ ≤ 24px để không rối).
 * spin: các vòng xoay ngược chiều nhau + sao xoay từng nấc 120° (dùng khi đang chờ / xử lý).
 * progress: vòng ngoài thành thanh tiến độ (đặt --p từ 0..1 trên phần tử .mk).
 */
export function markSVG({ n = 4, spin = false, progress = false, star = true, cls = '' } = {}) {
  const small = n <= 2, sw = small ? 0.15 : 0.085, swi = small ? 0.13 : 0.075, R = 1 - sw / 2;
  let s = '';
  if (progress) {
    s += `<circle class="mk-track" r="${f4(R)}" fill="none" stroke="currentColor" stroke-width="${sw}"/>`
      + `<circle class="mk-prog" r="${f4(R)}" fill="none" stroke="currentColor" stroke-width="${sw}" pathLength="1" stroke-linecap="round"/>`;
  } else s += `<circle r="${f4(R)}" fill="none" stroke="currentColor" stroke-width="${sw}"/>`;
  rings(n, R).forEach((e, k) => {
    s += `<g class="mk-e" style="--r:${e.rot.toFixed(1)}deg;--i:${k}"><ellipse rx="${f4(e.a)}" ry="${f4(e.b)}" fill="none" stroke="currentColor" stroke-width="${swi}"/></g>`;
  });
  if (star) s += `<path class="mk-star" d="${starPath(R * (small ? 0.34 : 0.3))}" fill="currentColor"/>`;
  return `<svg class="mk${spin ? ' spin' : ''}${progress ? ' prog' : ''}${cls ? ' ' + cls : ''}" viewBox="-1 -1 2 2" aria-hidden="true">${s}</svg>`;
}

/** Ngôi sao 3 cánh đứng cạnh chữ. */
export const starSVG = (cls = '') => `<svg class="st3${cls ? ' ' + cls : ''}" viewBox="-1 -1.08 2 2" aria-hidden="true"><path d="${starPath(1, 0.2)}" fill="currentColor"/></svg>`;

/** Các vòng bằng div (border-radius) – xoay bằng transform nên chạy trên GPU, không vẽ lại cả vùng ảnh. */
export function markRings(n = 4) {
  // khung ngoài <i> đứng yên (vị trí + góc nghiêng của vòng), chỉ <b> bên trong xoay 0→180° bằng keyframes cố định
  return rings(n, 1).map((e, k) => `<i class="vr" style="--a:${(e.a * 100).toFixed(2)}%;--b:${(e.b * 100).toFixed(2)}%;--r:${e.rot.toFixed(1)}deg;--i:${k}"><b></b></i>`).join('')
    + '<i class="vr vr-o"><b></b></i><i class="vr-glow"></i>'
    + `<i class="vr-star"><svg viewBox="-1 -1 2 2" aria-hidden="true"><path d="${starPath(1, 0.17)}" fill="currentColor"/></svg></i>`;
}
