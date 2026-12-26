// Optional UI check: npm run build:app && node tools/check-center-browser.mjs
// Set OCG_SCREENSHOTS=docs/assets to capture auto-map-zh.png and auto-map-en.png.
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import assert from 'node:assert/strict';

const { chromium } = createRequire(import.meta.url)('playwright');
const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const app = process.argv[2] ? pathToFileURL(process.argv[2]) : new URL('../dist/app/Organic-Chemistry-Graph-' + version + '.html', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const errors = [];
const sn2 = 'CCBr.[OH-]>>CCO.[Br-]';
const ester = 'CC(=O)O.OCC>>CC(=O)OCC.O';
const large = 'C'.repeat(65);
const desktop = { width: 1360, height: 1200 };
try {
  const page = await browser.newPage({ offline: true, locale: 'zh-CN', viewport: desktop });
  page.setDefaultTimeout(15000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
  for (const isApp of [true, false]) {
    await page.setViewportSize(desktop);
    await page.goto(isApp ? app.href + '#reaction' : new URL('../playground/index.html#reactions', import.meta.url).href);
    const input = page.locator(isApp ? '#r-rx' : '#rx');
    const panel = page.locator(isApp ? '#r-out' : '#rxo');
    const text = () => panel.locator('.rx-center').innerText();
    const examples = page.locator(isApp ? '#r-ex button' : '#rxex button');
    const output = panel.locator('.rx-mapped input[readonly]');
    const halos = panel.locator('svg circle[style*="--t-fill"]');
    const choice = panel.locator('.rx-choice select');
    async function esterView(zh) {
      assert.equal(await input.inputValue(), ester);
      assert.match(await text(), zh ? /自动推断/ : /Inferred mapping/);
      assert.match(await panel.locator('.rx-caution').innerText(), zh ? /多种可能/ : /Multiple mappings/);
      const smiles = await output.inputValue();
      const water = smiles.match(/\[OH2:([45])\]$/);
      assert.ok(water, smiles);
      const rows = await panel.locator(isApp ? '#r-changes li' : '#rx-changes tr').allInnerTexts();
      const acidOxygenInWater = water[1] === '4';
      assert.match(rows[0], acidOxygenInWater ? /C2–O4/ : /O4–C6/);
      assert.match(rows[1], acidOxygenInWater ? /C2–O5/ : /O5–C6/);
      assert.match(rows[2], acidOxygenInWater ? /O4.*1 → 2/s : /O4.*1 → 0/s);
      const highlights = await halos.evaluateAll(nodes => nodes.map(n => [n.getAttribute('cx'), n.getAttribute('cy')]));
      assert.equal(highlights.length, 6);
      return { smiles, highlights };
    }
    assert.equal(await input.inputValue(), ester);
    for (const lang of isApp ? ['zh', 'en'] : ['zh']) {
      const zh = lang === 'zh';
      if (lang === 'en') await page.locator('#lang-btn').click();
      await examples.filter({ hasText: zh ? 'SN2 · 自动映射' : 'SN2 · Auto-map' }).click();
      assert.equal(await input.inputValue(), sn2);
      assert.equal(await choice.count(), 0);
      const result = await text();
      assert.match(result, zh ? /自动推断 · 匹配 4 个原子/ : /Inferred mapping · 4 matched atoms/);
      assert.match(result, /C2–Br3/);
      assert.match(result, /C2–O4/);
      assert.match(result, /1 → 0/);
      assert.match(result, /0 → 1/);
      assert.equal(/[\u3400-\u9fff]/.test(result), zh);
      assert.equal(await halos.count(), 6);
      const mapped = await output.inputValue();
      const sides = mapped.split('>>').map(side => [...side.matchAll(/:(\d+)\]/g)].map(m => m[1]).sort());
      assert.equal(sides.length, 2);
      assert.equal(new Set(sides[0]).size, 4);
      assert.deepEqual(sides[0], sides[1]);
      if (isApp && process.env.OCG_SCREENSHOTS) {
        await page.mouse.move(1, 1);
        const box = await panel.boundingBox();
        const height = Math.ceil(box.y + box.height + 16);
        assert.ok(height <= desktop.height, 'The reaction panel no longer fits the capture');
        await page.screenshot({ path: process.env.OCG_SCREENSHOTS + '/auto-map-' + lang + '.png', animations: 'disabled',
          clip: { x: 0, y: 0, width: desktop.width, height } });
      }
      await output.click();
      assert.equal(await output.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), mapped);
      assert.equal(await input.inputValue(), sn2);
      await examples.filter({ hasText: zh ? 'SN2 · 原子映射' : 'SN2 · Atom maps' }).click();
      assert.match(await text(), zh ? /沿用输入编号/ : /Provided mapping/);
      assert.match(await text(), /C1–Br2/);
      assert.match(await text(), /C1–O3/);
      assert.equal(await output.count(), 0);
      assert.equal(await halos.count(), 6);
      await input.fill('C=C.BrBr>>BrCCBr');
      assert.match(await panel.locator('.rx-caution').innerText(), zh ? /多种可能/ : /Multiple mappings/);
      await input.fill(ester);
      assert.equal(await panel.getByRole('combobox', { name: zh ? '比较映射' : 'Compare mappings' }).count(), 1);
      assert.equal(await choice.locator('option').count(), 2);
      const first = await esterView(zh);
      await choice.focus();
      await choice.press('ArrowDown');
      assert.equal(await choice.inputValue(), '1');
      assert.ok(await choice.evaluate(el => el === document.activeElement));
      const second = await esterView(zh);
      assert.notEqual(first.smiles, second.smiles);
      assert.notDeepEqual(first.highlights, second.highlights);
      if (isApp) {
        await page.locator('#lang-btn').click();
        assert.equal(await choice.inputValue(), '1');
        assert.deepEqual(await esterView(!zh), second);
        await page.locator('#lang-btn').click();
      }
      await choice.selectOption('0');
      assert.deepEqual(await esterView(zh), first);
      await choice.selectOption('1');
      await input.fill('C.C.C.C>>C.C.C.C');
      assert.equal(await choice.inputValue(), '0');
      assert.equal(await choice.locator('option').count(), 4);
      assert.match(await panel.locator('.rx-caution').innerText(), zh ? /部分等代价/ : /Only some equally scored/);
      for (const [rxn, msg] of [
        ['CCO>>CC', zh ? /请先配平/ : /Balance the reaction first/],
        ['[H]O[H]>>O', zh ? /氢原子/ : /hydrogen atoms/],
        [large + '>>' + large, zh ? /超出自动映射范围/ : /too large/],
        ['[CH4:1]>>[CH4:2]', zh ? /没有可匹配/ : /No map numbers match/],
      ]) {
        await input.fill(rxn);
        assert.match(await text(), msg, rxn);
        assert.equal(await output.count(), 0);
        assert.equal(await halos.count(), 0);
      }
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await input.fill(ester);
    await choice.selectOption('1');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill(sn2);
    assert.equal(await output.count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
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
    assert.match(await text(), isApp ? /Inferred mapping/ : /自动推断/);
  }
  assert.deepEqual(errors, []);
  console.log('Offline App and playground checks passed for inferred, supplied, ambiguous, partial, skipped and invalid maps.');
} finally {
  await browser.close();
}
