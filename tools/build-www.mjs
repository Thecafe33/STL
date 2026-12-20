// Gom các file của app web vào www/ để đóng gói APK (Capacitor).
// Danh sách file lấy đúng từ SHELL trong sw.js – thứ app cần để chạy offline; không chép samples/, ai/ (AI tải khi bấm).
import { readFileSync, mkdirSync, copyFileSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
const root = new URL('..', import.meta.url).pathname, out = join(root, 'www');
const sw = readFileSync(join(root, 'sw.js'), 'utf8');
const shell = [...sw.slice(sw.indexOf('const SHELL'), sw.indexOf('];', sw.indexOf('const SHELL'))).matchAll(/'([^']+)'/g)].map((m) => m[1]);
// Thêm mọi LUT .png/.json trong looks/ (nhỏ) – app nạp dần khi cần; bỏ .cube (file nguồn, nặng).
const extra = readdirSync(join(root, 'looks')).filter((f) => /\.(png|json)$/.test(f)).map((f) => 'looks/' + f);
const files = [...new Set([...shell.filter((f) => f !== './'), 'sw.js', ...extra])];
// một phiên bản cho mọi nơi: package.json (APK) = sw.js (cache web) = js/version.js (EXIF ảnh)
{
  const pv = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  const sv = (sw.match(/const VERSION = 'stl-v([^']+)'/) || [])[1];
  const jv = (readFileSync(join(root, 'js/version.js'), 'utf8').match(/VERSION = '([^']+)'/) || [])[1];
  if (pv !== sv || pv !== jv) { console.error(`LỆCH PHIÊN BẢN: package.json ${pv} · sw.js ${sv} · js/version.js ${jv}`); process.exit(1); }
}
rmSync(out, { recursive: true, force: true });
let n = 0, bytes = 0;
for (const f of files) {
  const src = join(root, f);
  if (!existsSync(src)) { console.error('THIẾU', f); process.exitCode = 1; continue; }
  mkdirSync(dirname(join(out, f)), { recursive: true });
  copyFileSync(src, join(out, f)); n++; bytes += readFileSync(src).length;
}
console.log(`www/: ${n} file, ${(bytes / 1048576).toFixed(1)} MB`);
