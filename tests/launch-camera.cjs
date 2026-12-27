// Smoke test on the packaged web assets, using Chrome's fake camera.
const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', args: [
    '--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'
  ] });
  try {
    const page = await browser.newPage({ viewport: { width: 438, height: 952 }, colorScheme: 'dark', serviceWorkers: 'block' });
    page.on('pageerror', error => console.error(error.message));
    const frame = page.frameLocator('#intro-frame');
    async function launch(dy) {
      await page.goto('http://127.0.0.1:8850/');
      const plus = frame.locator('.plus[style*="translate"]');
      await plus.waitFor({ timeout: 15000 });
      const radius = await frame.locator('#stage').evaluate(el => parseFloat(getComputedStyle(el).getPropertyValue('--orb-radius')));
      assert(radius >= 100 && radius < 102);
      const box = await plus.boundingBox();
      assert(Math.abs(box.x + box.width / 2 - 219) < 1 && Math.abs(box.y + box.height / 2 - 476) < 1);
      await page.mouse.move(219, 476);
      await page.mouse.down();
      await page.mouse.move(219, 476 + dy, { steps: 3 });
      await page.mouse.up();
      await page.locator('#intro').waitFor({ state: 'detached', timeout: 8000 });
    }
    await launch(122);
    assert.equal(await page.locator('#cam').isVisible(), false);
    await page.locator('.empty [data-open]').waitFor({ timeout: 5000 });
    await launch(-122);
    const icon = page.locator('#cam [data-a="switch"] svg');
    await icon.waitFor({ timeout: 10000 });
    for (const [x, y, angle] of [[9, 0, 90], [-9, 0, -90], [0, 9, 0]]) {
      await page.evaluate(async ([x, y]) => {
        const send = () => dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x, y, z: 0 } }));
        send();
        await new Promise(resolve => setTimeout(resolve, 150));
        send();
      }, [x, y]);
      await page.waitForFunction(deg => getComputedStyle(document.querySelector('#cam [data-a="switch"] svg')).rotate === deg, angle + 'deg', { timeout: 3000 });
    }
    console.log('Launch routes and camera icon rotation passed');
  } finally { await browser.close(); }
})();
