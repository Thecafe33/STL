// Xuất ảnh nét cho mạng xã hội: render ở độ phân giải gốc của vùng cắt -> thu nhỏ đúng px bằng pica
// (bộ lọc Magic Kernel Sharp 2013 – vừa thu nhỏ vừa làm nét, không răng cưa) -> nén JPEG bằng MozJPEG
// (màu 4:4:4 – không ghép màu 2×2 nên viền đỏ/chữ không nhoè; tối ưu bảng Huffman, progressive).
// Thư viện: pica (MIT, nodeca/pica) · @jsquash/jpeg MozJPEG (Apache-2.0, từ Squoosh).
let picaInst = null, mozEncode = null;

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script'); s.src = src;
    s.onload = res; s.onerror = () => rej(new Error('Không nạp được ' + src)); document.head.appendChild(s);
  });
}
async function getPica() {
  if (!picaInst) {
    if (!self.pica) await loadScript(new URL('./lib/pica.min.js', import.meta.url).href);
    picaInst = self.pica({ features: ['js', 'wasm'] });
  }
  return picaInst;
}
async function getMoz() {
  if (!mozEncode) mozEncode = (await import('./lib/jsquash-jpeg/encode.js')).default;
  return mozEncode;
}

/**
 * Thu nhỏ đúng kích thước (nếu cần) + nén JPEG.
 * @param src canvas/OffscreenCanvas đã render (cùng tỉ lệ với w×h)
 * @param {number} w,h kích thước xuất
 * @param {object} o { quality 0..100, sharpen: true }
 * @returns ArrayBuffer JPEG
 */
export async function encodeSharp(src, w, h, { quality = 90, sharpen = true } = {}) {
  // canvas WebGL không đọc được bằng 2D -> chuyển sang ImageBitmap cho pica
  if (!(src instanceof ImageBitmap)) src = await createImageBitmap(src);
  let out = src;
  if (src.width !== w || src.height !== h) {
    const p = await getPica();
    const dst = document.createElement('canvas'); dst.width = w; dst.height = h;
    const k = src.width / w;   // thu nhỏ càng nhiều thì làm nét sau thu nhỏ càng nhẹ (mks2013 đã có làm nét)
    await p.resize(src, dst, { filter: 'mks2013', unsharpAmount: sharpen ? (k > 1.5 ? 60 : 40) : 0, unsharpRadius: 0.6, unsharpThreshold: 2 });
    out = dst;
  }
  if (out === src) {   // cùng kích thước: chép sang canvas 2D để đọc điểm ảnh (canvas gốc là WebGL)
    const c2 = document.createElement('canvas'); c2.width = w; c2.height = h;
    c2.getContext('2d').drawImage(src, 0, 0); out = c2;
  }
  const ctx = out.getContext('2d', { willReadFrequently: true });
  const img = ctx.getImageData(0, 0, w, h);
  const enc = await getMoz();
  return enc(img, { quality, progressive: true, optimize_coding: true, auto_subsample: false, chroma_subsample: 1, trellis_multipass: true, trellis_opt_zero: true, trellis_opt_table: true });
}
