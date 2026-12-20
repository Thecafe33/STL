// Đọc ảnh, nhận diện không gian màu (P3/sRGB), xuất JPEG kèm hồ sơ màu Display P3.
import { VERSION } from './version.js';

/** Tìm hồ sơ màu ICC trong file và đoán có phải Display P3 không. */
export function detectColorSpace(bytes) {
  const icc = extractIcc(bytes);
  if (!icc) return 'srgb';
  // Mô tả hồ sơ có chữ "P3" (vd. "Display P3", "sRGB EOTF with DCI-P3 Color Gamut")
  const txt = new TextDecoder('latin1').decode(icc);
  const clean = txt.replace(/\0/g, '');
  return /P3/.test(clean) ? 'p3' : 'srgb';
}

function extractIcc(b) {
  // JPEG: các đoạn APP2 "ICC_PROFILE\0"
  if (b[0] === 0xff && b[1] === 0xd8) {
    const parts = [];
    let i = 2;
    while (i + 4 < b.length && b[i] === 0xff) {
      const marker = b[i + 1];
      if (marker === 0xda || marker === 0xd9) break; // bắt đầu dữ liệu ảnh
      const len = (b[i + 2] << 8) | b[i + 3];
      if (marker === 0xe2 && isIccHeader(b, i + 4)) parts.push(b.subarray(i + 4 + 14, i + 2 + len));
      i += 2 + len;
    }
    return parts.length ? concat(parts) : null;
  }
  // PNG: chunk iCCP (nén) – chỉ cần biết có hay không; WebP: chunk ICCP
  const head = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 1 << 16)));
  const k = head.indexOf('ICCP');
  if (k >= 0) return b.subarray(k + 8, k + 8 + 4096);
  if (head.indexOf('iCCP') >= 0) return new TextEncoder().encode(head.slice(head.indexOf('iCCP'), head.indexOf('iCCP') + 80));
  return null;
}

function isIccHeader(b, o) {
  const s = 'ICC_PROFILE';
  for (let k = 0; k < s.length; k++) if (b[o + k] !== s.charCodeAt(k)) return false;
  return true;
}

function concat(arrs) {
  const n = arrs.reduce((a, x) => a + x.length, 0), out = new Uint8Array(n);
  let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

/** Giải mã ảnh KHÔNG chuyển màu (giữ nguyên giá trị P3), tự xoay theo EXIF. */
export async function decode(file, maxSide) {
  const opts = { colorSpaceConversion: 'none', premultiplyAlpha: 'none', imageOrientation: 'from-image' };
  const full = await createImageBitmap(file, opts);
  if (!maxSide || Math.max(full.width, full.height) <= maxSide) return { full, preview: full };
  const s = maxSide / Math.max(full.width, full.height);
  const preview = await createImageBitmap(full, {
    ...opts, imageOrientation: 'none',
    resizeWidth: Math.round(full.width * s), resizeHeight: Math.round(full.height * s), resizeQuality: 'high',
  });
  return { full, preview };
}

/** Thu nhỏ một bitmap (cho thumbnail). */
export function shrink(bitmap, maxSide) {
  const s = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  return createImageBitmap(bitmap, {
    colorSpaceConversion: 'none', premultiplyAlpha: 'none',
    resizeWidth: Math.max(1, Math.round(bitmap.width * s)), resizeHeight: Math.max(1, Math.round(bitmap.height * s)), resizeQuality: 'high',
  });
}

/** Gắn hồ sơ màu ICC vào JPEG (bỏ hồ sơ cũ nếu có). */
export function injectIcc(jpeg, icc) {
  const b = new Uint8Array(jpeg);
  const segs = [];
  let i = 2;
  while (i + 4 < b.length && b[i] === 0xff) {
    const marker = b[i + 1];
    if (marker === 0xda) break;
    const len = (b[i + 2] << 8) | b[i + 3];
    segs.push({ start: i, end: i + 2 + len, marker, icc: marker === 0xe2 && isIccHeader(b, i + 4) });
    i += 2 + len;
  }
  // SOI, rồi APP0 (JFIF) nếu có, rồi ICC mới, rồi các đoạn còn lại
  const head = [b.subarray(0, 2)];
  const kept = [];
  for (const s of segs) {
    if (s.icc) continue;
    if (s.marker === 0xe0 && kept.length === 0) { head.push(b.subarray(s.start, s.end)); continue; }
    kept.push(b.subarray(s.start, s.end));
  }
  const iccSeg = new Uint8Array(2 + 2 + 14 + icc.length);
  const len = 2 + 14 + icc.length;
  iccSeg.set([0xff, 0xe2, len >> 8, len & 0xff]);
  iccSeg.set(new TextEncoder().encode('ICC_PROFILE\0'), 4);
  iccSeg[16] = 1; iccSeg[17] = 1; // phần 1/1
  iccSeg.set(icc, 18);
  const rest = b.subarray(i);
  return concat([...head, iccSeg, ...kept, rest]);
}

/** Ảnh JPEG do STL tạo ra: thêm EXIF Software = "STL …" (đặt sau APP0 JFIF nếu có) để lần mở sau nhận ra ảnh đã qua STL. */
export const STL_SOFTWARE = 'STL ' + VERSION;   // > 4 byte: chuỗi nằm ngoài mục IFD
export function tagStl(jpeg) {
  const b = jpeg instanceof Uint8Array ? jpeg : new Uint8Array(jpeg);
  if (b[0] !== 0xff || b[1] !== 0xd8 || /^STL\b/.test(readCamera(b).software)) return b;
  const txt = new TextEncoder().encode(STL_SOFTWARE + '\0');
  // "Exif\0\0" + TIFF II, IFD0: 1 mục (0x0131 ASCII) + IFD kế = 0, rồi chuỗi
  const tiff = new Uint8Array(8 + 2 + 12 + 4 + txt.length), dv = new DataView(tiff.buffer);
  tiff.set([0x49, 0x49, 0x2a, 0x00]); dv.setUint32(4, 8, true); dv.setUint16(8, 1, true);
  dv.setUint16(10, 0x0131, true); dv.setUint16(12, 2, true); dv.setUint32(14, txt.length, true); dv.setUint32(18, 26, true);
  dv.setUint32(22, 0, true); tiff.set(txt, 26);
  const seg = new Uint8Array(4 + 6 + tiff.length), len = seg.length - 2;
  seg.set([0xff, 0xe1, len >> 8, len & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]); seg.set(tiff, 10);
  const at = b[2] === 0xff && b[3] === 0xe0 ? 4 + ((b[4] << 8) | b[5]) : 2;
  return concat([b.subarray(0, at), seg, b.subarray(at)]);
}

export function fileName(lookId) {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `STL_${stamp}${lookId ? '_' + lookId : ''}.jpg`;
}

/**
 * Đọc hãng/đời máy từ EXIF (IFD0: Make 0x010F, Model 0x0110) trong phần đầu file JPEG.
 * Không có EXIF (ảnh gửi qua mạng xã hội thường bị xoá) -> { make: '', model: '' }.
 */
export function readCamera(bytes) {
  const out = { make: '', model: '', software: '' };
  try {
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return out;
    let p = 2;
    while (p + 4 < bytes.length && bytes[p] === 0xff) {
      const m = bytes[p + 1], len = (bytes[p + 2] << 8) | bytes[p + 3];
      if (m === 0xe1 && bytes[p + 4] === 0x45 && bytes[p + 5] === 0x78 && bytes[p + 6] === 0x69 && bytes[p + 7] === 0x66) {
        const t = p + 10, le = bytes[t] === 0x49;
        const u16 = (o) => le ? bytes[t + o] | (bytes[t + o + 1] << 8) : (bytes[t + o] << 8) | bytes[t + o + 1];
        const u32 = (o) => le ? (u16(o) | (u16(o + 2) << 16)) >>> 0 : ((u16(o) << 16) | u16(o + 2)) >>> 0;
        const ifd = u32(4), n = u16(ifd);
        for (let i = 0; i < n; i++) {
          const e = ifd + 2 + i * 12, tag = u16(e), cnt = u32(e + 4);
          if (tag !== 0x010f && tag !== 0x0110 && tag !== 0x0131) continue;
          const off = cnt <= 4 ? e + 8 : u32(e + 8);
          const s = new TextDecoder('latin1').decode(bytes.subarray(t + off, t + off + cnt)).replace(/\0.*$/s, '').trim();
          if (tag === 0x010f) out.make = s; else if (tag === 0x0110) out.model = s; else out.software = s;
        }
        return out;
      }
      if (m === 0xda) break;
      p += 2 + len;
    }
  } catch { /* EXIF hỏng: bỏ qua */ }
  return out;
}
/** Ảnh/video từ máy DJI (Osmo Pocket…): theo EXIF, hoặc tên file gốc "DJI_…" khi EXIF bị xoá. */
export function isPocket(cam, name = '') {
  return /DJI/i.test(cam?.make || '') || /pocket/i.test(cam?.model || '') || /^DJI_/i.test(name);
}
