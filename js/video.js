// Video: đọc MP4/MOV (mp4box.js), giải mã -> chỉnh màu bằng WebGL -> mã hoá H.264 (WebCodecs) -> ghi MP4 (mp4-muxer).
// Âm thanh AAC được chép nguyên (không mã hoá lại). Tất cả chạy trên máy, không tải lên đâu.
import { Muxer, ArrayBufferTarget } from './lib/mp4-muxer.mjs';

/** Thông số xuất cho mạng xã hội. Nền tảng sẽ nén lại – tải lên bitrate cao hơn mức nền tảng giữ để bản nén lại đẹp nhất. */
export const VIDEO_PRESETS = [
  { id: 'tt', ten: 'TikTok · Reels 9:16', ratio: '9:16', w: 1080, h: 1920 },
  { id: 'fb45', ten: 'Facebook bảng tin 4:5', ratio: '4:5', w: 1080, h: 1350 },
  { id: 'keep', ten: 'Giữ khung hiện tại', ratio: null, short: 1080 },
];
export const bitrateFor = (fps) => (fps > 31 ? 16e6 : 12e6);   // H.264 High, 1080p: 12 Mbps (≤30 hình/giây) · 16 Mbps (60)
export const MAX_FPS = 60;

let mp4boxReady = null;
function loadMp4box() {
  if (!mp4boxReady) mp4boxReady = new Promise((res, rej) => {
    if (self.MP4Box) return res();
    const s = document.createElement('script');
    s.src = new URL('./lib/mp4box.all.min.js', import.meta.url).href;
    s.onload = res; s.onerror = () => rej(new Error('Không nạp được bộ đọc MP4'));
    document.head.appendChild(s);
  });
  return mp4boxReady;
}

export function webCodecsOK() { return typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined'; }

/** Đọc cấu trúc file + toàn bộ mẫu (khung nén) của video và âm thanh. */
export async function demux(file) {
  await loadMp4box();
  const buf = await file.arrayBuffer();
  const mp4 = self.MP4Box.createFile();
  const out = { video: null, audio: null, vSamples: [], aSamples: [] };
  await new Promise((resolve, reject) => {
    mp4.onError = (e) => reject(new Error('File video lỗi: ' + e));
    mp4.onReady = (info) => {
      const vt = info.videoTracks[0], at = info.audioTracks[0];
      if (!vt) return reject(new Error('Không có hình trong file'));
      out.video = vt; out.audio = at || null;
      mp4.setExtractionOptions(vt.id, 'v', { nbSamples: 1e9 });
      if (at) mp4.setExtractionOptions(at.id, 'a', { nbSamples: 1e9 });
      mp4.start();
    };
    mp4.onSamples = (id, user, samples) => { (user === 'v' ? out.vSamples : out.aSamples).push(...samples); };
    buf.fileStart = 0;
    mp4.appendBuffer(buf); mp4.flush();
    // mp4box gọi onSamples đồng bộ khi đã có đủ dữ liệu
    setTimeout(() => (out.video ? resolve() : reject(new Error('Không đọc được video'))), 0);
  });
  const trak = mp4.getTrackById(out.video.id);
  out.vDesc = codecDescription(trak);
  out.rotation = rotationOf(out.video.matrix);
  if (out.audio) {
    const e = mp4.getTrackById(out.audio.id).mdia.minf.stbl.stsd.entries[0];
    out.aDesc = e?.esds?.esd?.descs?.[0]?.descs?.[0]?.data || null;   // AudioSpecificConfig của AAC
    out.aIsAac = /^mp4a/.test(out.audio.codec) && !!out.aDesc;
  }
  return out;
}

function codecDescription(trak) {
  for (const entry of trak.mdia.minf.stbl.stsd.entries) {
    const box = entry.avcC || entry.hvcC || entry.vpcC || entry.av1C;
    if (box) {
      const s = new self.DataStream(undefined, 0, self.DataStream.BIG_ENDIAN);
      box.write(s);
      return new Uint8Array(s.buffer, 8);   // bỏ phần đầu hộp (kích thước + tên)
    }
  }
  return undefined;
}

/** Góc xoay hiển thị (độ, theo chiều kim đồng hồ) từ ma trận tkhd. */
function rotationOf(m) {
  if (!m) return 0;
  const a = m[0] / 65536, b = m[1] / 65536;
  return ((Math.round(Math.atan2(b, a) * 180 / Math.PI / 90) * 90) % 360 + 360) % 360;
}

async function pickEncoder(w, h, fps, bitrate) {
  const codecs = fps > 31 ? ['avc1.64002A', 'avc1.4D002A', 'avc1.42002A'] : ['avc1.640028', 'avc1.4D0028', 'avc1.420028'];
  for (const codec of codecs) {
    for (const hw of ['prefer-hardware', 'no-preference']) {
      const cfg = { codec, width: w, height: h, bitrate, framerate: fps, bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' }, hardwareAcceleration: hw };
      try { if ((await VideoEncoder.isConfigSupported(cfg)).supported) return cfg; } catch { /* thử tiếp */ }
    }
  }
  throw new Error('Máy không hỗ trợ mã hoá H.264');
}

/**
 * Xuất video.
 * @param d kết quả demux()
 * @param o { w, h, render(srcCanvas) -> canvas đã chỉnh (w×h), srcScale, onProgress(0..1), signal: {cancel} }
 */
export async function exportVideo(d, o) {
  const vt = d.video, ts = vt.timescale;
  const rot = d.rotation, dispW = rot % 180 ? vt.track_height : vt.track_width, dispH = rot % 180 ? vt.track_width : vt.track_height;
  const durS = vt.duration / ts || d.vSamples.reduce((a, s) => a + s.duration, 0) / ts;
  const srcFps = d.vSamples.length / Math.max(durS, 1e-3);
  const fps = Math.min(MAX_FPS, Math.round(srcFps)) || 30;
  const bitrate = bitrateFor(fps);
  const ecfg = await pickEncoder(o.w, o.h, fps, bitrate);

  const target = new ArrayBufferTarget();
  const useAudio = d.audio && d.aIsAac && d.aSamples.length && o.audio !== false;
  const muxer = new Muxer({
    target, fastStart: 'in-memory', firstTimestampBehavior: 'offset',
    video: { codec: 'avc', width: o.w, height: o.h, frameRate: fps },
    audio: useAudio ? { codec: 'aac', numberOfChannels: d.audio.audio.channel_count, sampleRate: d.audio.audio.sample_rate } : undefined,
  });

  let encErr = null;
  const enc = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (e) => { encErr = e; } });
  enc.configure(ecfg);

  // khung nguồn đã xoay đúng chiều, thu nhỏ vừa đủ cho khung xuất
  const sw = Math.max(2, Math.round(dispW * o.srcScale)), sh = Math.max(2, Math.round(dispH * o.srcScale));
  const src = new OffscreenCanvas(sw, sh), sx = src.getContext('2d');
  sx.imageSmoothingQuality = 'high';
  const minGap = 1e6 / MAX_FPS * 0.9, gop = Math.max(1, Math.round(fps));   // khung khoá mỗi 1 giây
  let lastTs = -1e12, n = 0, done = 0, decErr = null;
  const total = d.vSamples.length;

  const dec = new VideoDecoder({
    output: (frame) => {
      try {
        done++;
        if (encErr || o.signal?.cancel || frame.timestamp - lastTs < minGap) return;   // bỏ bớt khung nếu > 60 hình/giây
        lastTs = frame.timestamp;
        sx.save(); sx.translate(sw / 2, sh / 2); sx.rotate(rot * Math.PI / 180);
        const fw = rot % 180 ? sh : sw, fh = rot % 180 ? sw : sh;
        sx.drawImage(frame, -fw / 2, -fh / 2, fw, fh); sx.restore();
        const out = o.render(src);
        const vf = new VideoFrame(out, { timestamp: frame.timestamp, duration: frame.duration ?? undefined });
        enc.encode(vf, { keyFrame: n % gop === 0 }); vf.close(); n++;
      } finally { frame.close(); }
    },
    error: (e) => { decErr = e; },
  });
  dec.configure({ codec: vt.codec, codedWidth: vt.track_width, codedHeight: vt.track_height, description: d.vDesc, hardwareAcceleration: 'no-preference' });

  const wait = () => new Promise((r) => setTimeout(r, 0));
  for (let i = 0; i < total; i++) {
    if (o.signal?.cancel) break;
    if (decErr || encErr) throw decErr || encErr;
    const s = d.vSamples[i];
    dec.decode(new EncodedVideoChunk({ type: s.is_sync ? 'key' : 'delta', timestamp: 1e6 * s.cts / ts, duration: 1e6 * s.duration / ts, data: s.data }));
    while (dec.decodeQueueSize > 6 || enc.encodeQueueSize > 6) { await wait(); if (decErr || encErr) throw decErr || encErr; }
    if (i % 8 === 0) { o.onProgress?.(Math.min(0.99, done / total)); await wait(); }
  }
  await dec.flush(); dec.close();
  await enc.flush(); enc.close();
  if (decErr || encErr) throw decErr || encErr;
  if (o.signal?.cancel) return null;

  if (useAudio) {
    const ats = d.audio.timescale;
    d.aSamples.forEach((s, i) => muxer.addAudioChunkRaw(new Uint8Array(s.data), 'key', 1e6 * s.cts / ats, 1e6 * s.duration / ats,
      i === 0 ? { decoderConfig: { codec: 'mp4a.40.2', numberOfChannels: d.audio.audio.channel_count, sampleRate: d.audio.audio.sample_rate, description: d.aDesc } } : undefined));
  }
  muxer.finalize();
  o.onProgress?.(1);
  return { blob: new Blob([target.buffer], { type: 'video/mp4' }), fps, bitrate, codec: ecfg.codec, frames: n, audio: !!useAudio };
}
