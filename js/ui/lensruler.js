// Thước độ sâu cho xoá phông "ống kính": trái = gần (trước), phải = xa (sau).
// Nền là biểu đồ độ sâu của chính ảnh, tô theo vùng: hồng = mờ trước, xanh lá = nét, xanh dương = mờ sau.
// Kéo:  mép trong (vạch trắng) = giãn / thu vùng nét mỗi phía
//       mép ngoài (chấm tròn)  = giãn / thu dải chuyển sang mờ hẳn mỗi phía
//       trong vùng nét         = dịch chỗ nét;  chạm ngoài vùng = nhảy chỗ nét tới đó
// Trạng thái s = { c: độ sâu chỗ nét 0..1 (1 = gần), nl, nr: vùng nét / dải mờ phía trước, fl, fr: phía sau }
const PINK = [232, 92, 158], GREEN = [76, 217, 123], BLUE = [77, 124, 240];
const PAD = 16;

export class LensRuler {
  constructor(el, { onInput = () => {}, onEnd = () => {} } = {}) {
    this.el = el; this.onInput = onInput; this.onEnd = onEnd;
    this.s = { c: 0.5, nl: 0.04, nr: 0.2, fl: 0.05, fr: 0.3 };
    this.hist = null;
    this.cv = document.createElement('canvas'); this.cv.className = 'ruler-canvas';
    el.append(this.cv);
    this.ctx = this.cv.getContext('2d');
    new ResizeObserver(() => this.draw()).observe(el);
    let drag = null;
    this.cv.addEventListener('pointerdown', (e) => {
      e.preventDefault(); this.cv.setPointerCapture(e.pointerId);
      const x = this.#px(e), h = this.#handles(), s = this.s;
      let best = null, bd = 22;
      for (const k of ['fo', 'fi', 'bi', 'bo']) { const d = Math.abs(h[k] - x); if (d < bd) { bd = d; best = k; } }
      if (!best) {
        if (x < h.fi || x > h.bi) { s.c = this.#clamp(1 - this.#norm(x), 0, 1); this.onInput({ ...s }); }
        best = 'mid';
      }
      drag = { k: best, x0: x, s0: { ...s } };
      this.draw();
    });
    this.cv.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const x = this.#px(e), s = this.s, s0 = drag.s0, xc = this.#X(1 - s0.c), W = this.#W();
      const dn = (v) => v / W;   // pixel -> đơn vị độ sâu
      if (drag.k === 'mid') s.c = this.#clamp(s0.c - dn(x - drag.x0), 0, 1);
      else if (drag.k === 'fi') s.nl = this.#clamp(dn(xc - x), 0, 0.9);
      else if (drag.k === 'bi') s.fl = this.#clamp(dn(x - xc), 0, 0.9);
      else if (drag.k === 'fo') s.nr = this.#clamp(dn(xc - x) - s.nl, 0.02, 1);
      else if (drag.k === 'bo') s.fr = this.#clamp(dn(x - xc) - s.fl, 0.02, 1);
      this.draw(); this.onInput({ ...s });
    });
    const end = () => { if (!drag) return; drag = null; this.onEnd({ ...this.s }); };
    this.cv.addEventListener('pointerup', end); this.cv.addEventListener('pointercancel', end);
  }
  set(s) { Object.assign(this.s, s); this.draw(); }
  setHist(h) { this.hist = h; this.draw(); }
  #clamp(v, a, b) { return Math.min(b, Math.max(a, v)); }
  #W() { return Math.max(1, this.el.offsetWidth - 2 * PAD); }
  #X(n) { return PAD + n * this.#W(); }            // 0..1 (trái gần -> phải xa) -> pixel
  #norm(x) { return (x - PAD) / this.#W(); }
  #px(e) { return e.clientX - this.cv.getBoundingClientRect().left; }
  #handles() {
    const s = this.s, xc = this.#X(1 - s.c), W = this.#W();
    const k = (v) => Math.min(PAD + W, Math.max(PAD, v));   // chấm trôi ra ngoài thì dừng ở mép – vẫn kéo lại được
    return { c: xc, fi: k(xc - s.nl * W), fo: k(xc - (s.nl + s.nr) * W), bi: k(xc + s.fl * W), bo: k(xc + (s.fl + s.fr) * W) };
  }
  draw() {
    const W0 = this.el.offsetWidth, H0 = this.el.offsetHeight;
    if (!W0 || !H0) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    if (this.cv.width !== Math.round(W0 * dpr) || this.cv.height !== Math.round(H0 * dpr)) { this.cv.width = Math.round(W0 * dpr); this.cv.height = Math.round(H0 * dpr); }
    const g = this.ctx; g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W0, H0);
    const s = this.s, ink = getComputedStyle(this.el).color || '#fff';
    const top = 14, bot = H0 - 4, Hh = bot - top, W = this.#W();
    // cột theo từng pixel: màu theo vùng, cao theo biểu đồ độ sâu
    for (let x = 0; x < W; x++) {
      const d = 1 - x / W, dd = d - s.c, front = dd > 0, ad = Math.abs(dd);
      const lim = front ? s.nl : s.fl, ramp = front ? s.nr : s.fr;
      const t = Math.min(1, Math.max(0, (ad - lim) / Math.max(ramp, 1e-3)));
      const inF = ad <= lim;
      const base = inF ? GREEN : (front ? PINK : BLUE);
      const col = inF ? GREEN : base.map((v, i) => Math.round(GREEN[i] + (v - GREEN[i]) * Math.min(1, 0.35 + t)));
      const hv = this.hist ? this.hist[Math.min(this.hist.length - 1, Math.floor(d * this.hist.length))] : 0.35;
      g.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.16)`; g.fillRect(PAD + x, top, 1, Hh);
      g.fillStyle = `rgba(${col[0]},${col[1]},${col[2]},0.9)`; g.fillRect(PAD + x, bot - Math.max(1.5, hv * Hh), 1, Math.max(1.5, hv * Hh));
    }
    const h = this.#handles();
    // dải chuyển: gạch nối mép trong -> mép ngoài
    g.strokeStyle = ink; g.globalAlpha = 0.55; g.setLineDash([3, 3]); g.lineWidth = 1;
    g.beginPath(); g.moveTo(h.fo, top + 4); g.lineTo(h.fi, top + 4); g.moveTo(h.bi, top + 4); g.lineTo(h.bo, top + 4); g.stroke();
    g.setLineDash([]); g.globalAlpha = 1;
    // mép ngoài: chấm tròn
    for (const k of ['fo', 'bo']) { g.fillStyle = ink; g.beginPath(); g.arc(h[k], top + 4, 4.5, 0, 7); g.fill(); }
    // mép trong: vạch + tay nắm
    for (const k of ['fi', 'bi']) {
      g.fillStyle = ink; g.fillRect(h[k] - 1, top, 2, Hh);
      g.beginPath(); g.roundRect(h[k] - 4, top + Hh / 2 - 9, 8, 18, 4); g.fill();
    }
    // chỗ nét
    g.globalAlpha = 0.7; g.fillStyle = ink; g.fillRect(h.c - 0.5, top + 8, 1, Hh - 8); g.globalAlpha = 1;
    g.font = '600 10px system-ui, sans-serif'; g.fillStyle = ink; g.globalAlpha = 0.7;
    g.textBaseline = 'top'; g.textAlign = 'left'; g.fillText('Trước', 2, 0);
    g.textAlign = 'right'; g.fillText('Sau', W0 - 2, 0); g.globalAlpha = 1;
  }
}

/** Biểu đồ độ sâu (n ô, đã làm mượt, 0..1) từ bản đồ Uint8. */
export function depthHist(data, n = 96) {
  const h = new Float32Array(n);
  for (let i = 0; i < data.length; i += 2) h[Math.min(n - 1, (data[i] * n) >> 8)]++;
  const sm = new Float32Array(n);
  for (let i = 0; i < n; i++) sm[i] = (h[Math.max(0, i - 1)] + 2 * h[i] + h[Math.min(n - 1, i + 1)]) / 4;
  let mx = 0;
  for (let i = 0; i < n; i++) { sm[i] = Math.sqrt(sm[i]); mx = Math.max(mx, sm[i]); }
  for (let i = 0; i < n; i++) sm[i] /= mx || 1;
  return sm;
}
