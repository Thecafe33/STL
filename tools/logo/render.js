// Render logo STL ra các icon PWA + icon/màn chờ Android: node tools/logo/render.js
// any (góc bo, nền trong suốt) · maskable (tràn viền, nội dung trong vùng an toàn) · full (cho iOS, tự bo góc)
const { chromium } = require('playwright');
const path = require('path');
const OUT = path.resolve(__dirname, '../../assets/icons');
const RES = path.resolve(__dirname, '../../android/app/src/main/res');
const JOBS = [
  ['icon-512.png', 'any', 512], ['icon-192.png', 'any', 192], ['favicon-32.png', 'any', 32],
  ['maskable-512.png', 'maskable', 512], ['maskable-192.png', 'maskable', 192],
  ['apple-180.png', 'full', 180], ['logo-1024.png', 'any', 1024],
  // Android: icon cũ (vuông bo / tròn), nền trước của icon thích ứng (108dp), màn chờ (chỉ dấu, nền trong)
  ...[['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]].flatMap(([d, k]) => [
    [`${RES}/mipmap-${d}/ic_launcher.png`, 'any', 48 * k], [`${RES}/mipmap-${d}/ic_launcher_round.png`, 'round', 48 * k],
    [`${RES}/mipmap-${d}/ic_launcher_foreground.png`, 'fg', 108 * k]]),
  [`${RES}/drawable/splash_logo.png`, 'mark', 864],
];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 1 });
  for (const [name, mode, s] of JOBS) {
    // vẽ ở 1024 rồi thu nhỏ cho mịn
    const S = Math.max(s, 1024);
    await p.setViewportSize({ width: S, height: S });
    await p.goto('file://' + path.join(__dirname, 'logo.html') + `?mode=${mode}&s=${S}`);
    await p.evaluate(() => document.fonts.ready);
    const big = await p.locator('#icon').screenshot({ omitBackground: true });
    const p2 = await b.newPage();
    const out = await p2.evaluate(async ({ b64, s }) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = c.height = s;
      const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(img, 0, 0, s, s);
      return c.toDataURL('image/png').split(',')[1];
    }, { b64: big.toString('base64'), s });
    await p2.close();
    require('fs').writeFileSync(path.resolve(OUT, name), Buffer.from(out, 'base64'));
    console.log(name, s);
  }
  await b.close();
})();
