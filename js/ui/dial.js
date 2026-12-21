// Thanh chỉnh dạng vòng quay có vạch (vạch đỏ cố định ở giữa, kéo ngang để đổi giá trị).
import { tick, unlock } from './feedback.js';
/** Số đọc cho trình đọc màn hình: "trừ 20", "cộng 20" (thanh có hai phía), "80". */
export const spoken = (v, signed) => (v < 0 ? 'trừ ' + -v : signed && v > 0 ? 'cộng ' + v : String(v));
export class Dial {
  /**
   * @param {HTMLElement} host
   * @param {{min:number,max:number,value:number,step?:number,ppu?:number,def?:number,onInput:(v:number)=>void,
   *   name?:string|(()=>string), unit?:string, say?:(v:number)=>string}} o  name/unit/say: điều trình đọc màn hình đọc ("Phơi sáng, cộng 20")
   */
  constructor(host, o) {
    Object.assign(this, { step: 1, ppu: 9, def: o.value }, o);
    this.host = host;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dial-canvas';
    this.canvas.setAttribute('role', 'slider');
    this.canvas.setAttribute('aria-valuemin', String(this.min));
    this.canvas.setAttribute('aria-valuemax', String(this.max));
    this.canvas.tabIndex = 0;
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.#bind();
    new ResizeObserver(() => this.draw()).observe(host);
    this.draw();
  }

  /** Đổi khoảng giá trị (dùng chung một thanh cho nhiều thông số). */
  configure({ min, max, value, def }) {
    Object.assign(this, { min, max, def: def ?? 0 });
    this.canvas.setAttribute('aria-valuemin', String(min));
    this.canvas.setAttribute('aria-valuemax', String(max));
    this.value = NaN; this.set(value);
  }

  /** Cập nhật tên + giá trị đọc (gọi lại khi đổi thông số mà giá trị không đổi). */
  label() {
    const name = typeof this.name === 'function' ? this.name() : this.name, v = this.value;
    if (name) this.canvas.setAttribute('aria-label', name);
    if (Number.isNaN(v) || v === undefined) return;
    const txt = this.say ? this.say(v) : spoken(v, this.min < 0) + (this.unit || '');
    this.canvas.setAttribute('aria-valuetext', name ? `${name}, ${txt}` : txt);
  }

  set(v, emit = false) {
    v = Math.min(this.max, Math.max(this.min, Math.round(v / this.step) * this.step));
    if (v === this.value) { this.label(); return; }
    if (emit && !Number.isNaN(this.value)) tick(v % 10 === 0 || (this.min < 0 && v === 0));
    this.value = v;
    this.canvas.setAttribute('aria-valuenow', String(v));
    this.label();
    this.draw();
    if (emit) this.onInput(v);
  }

  #bind() {
    let startX = 0, startV = 0, id = null, lastTap = 0;
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      id = e.pointerId; startX = e.clientX; startV = this.value; c.setPointerCapture(id); unlock();
      const now = performance.now();
      if (now - lastTap < 300) { this.set(this.def, true); this.onEnd?.(); } // chạm đúp: về mặc định
      lastTap = now;
    });
    c.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      this.set(startV - (e.clientX - startX) / this.ppu, true);
    });
    const end = (e) => { if (e.pointerId === id) { id = null; this.onEnd?.(); } };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('keydown', (e) => {
      const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[e.key];
      if (d) { e.preventDefault(); this.set(this.value + d * this.step * (e.shiftKey ? 10 : 1), true); this.onEnd?.(); }
    });
  }

  draw() {
    const dpr = window.devicePixelRatio || 1;
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    const c = this.canvas, ctx = this.ctx;
    if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(this.host);
    const tickColor = css.getPropertyValue('--tick').trim() || '#888';
    const marker = css.getPropertyValue('--marker').trim() || '#ff3b30';
    const cx = w / 2, R = w * 1.1, top = 16;
    // vạch theo cung tròn
    const span = Math.ceil(cx / this.ppu) + 2;
    for (let k = -span; k <= span; k++) {
      const v = Math.round(this.value) + k;
      if (v < this.min || v > this.max) continue;
      const x = cx + (v - this.value) * this.ppu;
      const dx = x - cx;
      const y = top + (R - Math.sqrt(Math.max(0, R * R - dx * dx)));
      const major = v % 10 === 0, mid = v % 5 === 0;
      const len = v === 0 && this.min < 0 ? 28 : major ? 22 : mid ? 15 : 10;
      const fade = Math.max(0, 1 - Math.abs(dx) / cx);
      ctx.globalAlpha = 0.15 + 0.85 * fade * fade;
      ctx.strokeStyle = tickColor; ctx.lineWidth = major ? 1.6 : 1;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + len); ctx.stroke();
    }
    // chấm đỏ dọc cung phía trên
    ctx.fillStyle = marker;
    for (let k = -12; k <= 12; k++) {
      const x = cx + k * 7, dx = x - cx;
      const y = top - 8 + (R - Math.sqrt(R * R - dx * dx));
      ctx.globalAlpha = 0.55 * (1 - Math.abs(k) / 13);
      ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill();
    }
    // vạch đỏ cố định ở giữa
    ctx.globalAlpha = 1;
    ctx.strokeStyle = marker; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, top - 2); ctx.lineTo(cx, top + 26); ctx.stroke();
  }
}
