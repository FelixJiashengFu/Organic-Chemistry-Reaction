// Optional UI check: npm run build:app && node tools/check-center-browser.mjs
// Set OCG_SCREENSHOTS to a directory to capture the two localized workbench views.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const app = process.argv[2] ? pathToFileURL(process.argv[2]) : new URL('../dist/app/Organic-Chemistry-Graph-' + version + '.html', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
try {
  const page = await browser.newPage({ offline: true, locale: 'zh-CN', viewport: { width: 1360, height: 1080 } });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  for (const isApp of [true, false]) {
    await page.setViewportSize({ width: 1360, height: 1080 });
    await page.goto(isApp ? app.href + '#reaction' : new URL('../playground/index.html#reactions', import.meta.url).href);
    const input = page.locator(isApp ? '#r-rx' : '#rx');
    const panel = page.locator(isApp ? '#r-out' : '#rxo');
    const text = () => panel.locator('.rx-center').innerText();
    await page.locator(isApp ? '#r-ex button' : '#rxex button').filter({ hasText: 'SN2' }).first().click();
    for (const lang of isApp ? ['zh', 'en'] : ['zh']) {
      if (lang === 'en') await page.locator('#lang-btn').click();
      const result = await text();
      assert.match(result, /C1–Br2/);
      assert.match(result, /C1–O3/);
      assert.match(result, /1 → 0/);
      assert.match(result, /0 → 1/);
      assert.equal(/[\u3400-\u9fff]/.test(result), lang === 'zh');
      assert.equal(await panel.locator('svg circle[style*="--t-fill"]').count(), 6);
      if (isApp && process.env.OCG_SCREENSHOTS) {
        await page.mouse.move(1, 1);
        const box = await panel.boundingBox();
        await page.screenshot({ path: process.env.OCG_SCREENSHOTS + '/center-' + lang + '.png', animations: 'disabled',
          clip: { x: 0, y: 0, width: 1360, height: Math.min(1080, Math.ceil(box.y + box.height + 16)) } });
      }
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await input.fill('[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-]');
    assert.match(await text(), /C1–O3/);
    assert.doesNotMatch(await text(), /C1–Br2/);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill('[Br:1][Br:2]>>[Br:1].[Br:2]');
    assert.match(await text(), /Br1–Br2/);
    await input.fill('[13CH4:1].[CH4:2]>>[CH4:1].[13CH4:2]');
    assert.doesNotMatch(await text(), /Br1–Br2/);
    assert.equal(await panel.locator('section.rx-center').count(), 0);
    await input.fill('CCO>>COC');
    assert.match(await text(), /SN2/);
  }
  assert.deepEqual(errors, []);
  console.log('Reaction center: both App languages and playground passed offline, including partial and invalid maps.');
} finally {
  await browser.close();
}
