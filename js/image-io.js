// Đọc ảnh, nhận diện không gian màu (P3/sRGB), xuất JPEG kèm hồ sơ màu Display P3.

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

export function fileName(lookId) {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `STL_${stamp}${lookId ? '_' + lookId : ''}.jpg`;
}
