// Phản hồi "cơ học" khi kéo thanh: rung nhẹ + tiếng tách nhỏ (như núm xoay có nấc).
let ctx = null, last = 0, buf = null;

function audio() {
  if (ctx) return ctx;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  // tiếng tách: xung nhiễu rất ngắn, tắt dần nhanh
  const n = Math.round(ctx.sampleRate * 0.006);
  buf = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
  return ctx;
}

/** Gọi khi bắt đầu chạm (trình duyệt chỉ cho phát âm thanh sau thao tác của người dùng). */
export function unlock() { const c = audio(); if (c && c.state === 'suspended') c.resume(); }

/** Một nấc. strong = nấc chẵn 10. */
export function tick(strong = false) {
  const now = performance.now();
  if (now - last < 28) return; // tránh dồn tiếng khi kéo nhanh
  last = now;
  if (navigator.vibrate) navigator.vibrate(strong ? 14 : 6);
  const c = audio();
  if (!c || c.state !== 'running') return;
  const src = c.createBufferSource(); src.buffer = buf;
  const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = strong ? 1800 : 3200;
  const g = c.createGain(); g.gain.value = strong ? 0.22 : 0.12;
  src.connect(hp).connect(g).connect(c.destination);
  src.start();
}
