// Hình học cắt / xoay. Hệ toạ độ F: ảnh đã xoay 90°×k và lật, gốc ở tâm ảnh, trục y hướng xuống,
// đơn vị = pixel ảnh gốc. Khung cắt luôn thẳng trong F; ảnh được xoay θ quanh tâm.

export const RATIOS = [
  { id: 'free', label: 'Tự do', r: null },
  { id: '1:1', label: '1:1', r: 1 },
  { id: '4:5', label: '4:5', r: 4 / 5 },
  { id: '3:4', label: '3:4', r: 3 / 4 },
  { id: '9:16', label: '9:16', r: 9 / 16 },
  { id: '16:9', label: '16:9', r: 16 / 9 },
];

export function oriSize(W, H, k) { return k % 2 ? [H, W] : [W, H]; }

/** Nửa kích thước hộp bao của ảnh sau khi xoay θ. */
export function rotatedHalf(ori, theta) {
  const c = Math.abs(Math.cos(theta)), s = Math.abs(Math.sin(theta));
  return [(ori[0] * c + ori[1] * s) / 2, (ori[0] * s + ori[1] * c) / 2];
}

/** Khung cắt có nằm trọn trong ảnh (đã xoay θ) không. */
export function inside(r, ori, theta) {
  const c = Math.cos(theta), s = Math.sin(theta), hw = ori[0] / 2 + 0.5, hh = ori[1] / 2 + 0.5;
  for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const x = r.cx + dx * r.w / 2, y = r.cy + dy * r.h / 2;
    const px = c * x + s * y, py = -s * x + c * y;
    if (Math.abs(px) > hw || Math.abs(py) > hh) return false;
  }
  return true;
}

/** Thu nhỏ (và kéo về giữa nếu cần) cho tới khi khung nằm trọn trong ảnh. */
export function fit(r, ori, theta) {
  if (inside(r, ori, theta)) return r;
  let c = { ...r };
  // kéo tâm về giữa nếu ngay cả khung rất nhỏ cũng không hợp lệ
  if (!inside({ ...c, w: 1, h: 1 }, ori, theta)) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (inside({ cx: r.cx * m, cy: r.cy * m, w: 1, h: 1 }, ori, theta)) lo = m; else hi = m; }
    c.cx = r.cx * lo; c.cy = r.cy * lo;
  }
  let lo = 0, hi = 1;
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (inside({ ...c, w: c.w * m, h: c.h * m }, ori, theta)) lo = m; else hi = m; }
  return { ...c, w: c.w * lo, h: c.h * lo };
}

/** Khung lớn nhất có tỷ lệ (rộng/cao) cho trước, đặt giữa, nằm trọn trong ảnh. */
export function maxRect(ratio, ori, theta) {
  let w = ori[0], h = ori[1];
  if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; }
  return fit({ cx: 0, cy: 0, w, h }, ori, theta);
}
