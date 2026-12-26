// Optional UI check: npm run build:app && node tools/check-center-browser.mjs
// Set OCG_SCREENSHOTS=docs/assets to capture mapping-2100-zh.png and mapping-2100-en.png.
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
const ethene = 'C=C.BrBr>>BrCCBr';
// Each isotope admits a distinct choice of the ester oxygen. Eight tied combinations exceed the display cap.
const labels = [16, 17, 18];
const manyTies = labels.map(n => 'O=C[' + n + 'OH].[' + n + 'OH]C').join('.') + '>>' +
  labels.map(n => 'O=C[' + n + 'O]C.[' + n + 'OH2]').join('.');
const chain = 'C'.repeat(78);
const longSN2 = chain + 'Br.[OH-]>>' + chain + 'O.[Br-]';
const large = 'C'.repeat(2049);
const desktop = { width: 1360, height: 1460 };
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
    const trace = panel.locator('.rx-trace'), trial = panel.locator('.rx-trial textarea');
    const routes = panel.locator('.rx-route');
    async function esterView(zh) {
      assert.equal(await input.inputValue(), ester);
      assert.match(await text(), zh ? /自动推断/ : /Inferred mapping/);
      assert.match(await panel.locator('.rx-caution').innerText(), zh ? /多个不同的映射方案/ : /Distinct mappings/);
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
    async function checkChain(zh) {
      await input.fill(longSN2);
      assert.equal(await input.inputValue(), longSN2);
      assert.match(await text(), zh ? /匹配 80 个原子/ : /80 matched atoms/);
      assert.match(await text(), /C78–Br79/);
      assert.match(await text(), /C78–O80/);
      assert.equal(await halos.count(), 6);
      const mapped = await output.inputValue();
      assert.equal((mapped.match(/:\d+\]/g) || []).length, 160);
      await output.click();
      assert.equal(await output.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), mapped);
      const visible = await panel.locator('.rx-side').evaluateAll(sides => sides.map(side => {
        const box = side.getBoundingClientRect();
        const halo = side.querySelector('circle[style*="--t-fill"]').getBoundingClientRect();
        return side.tabIndex === 0 && side.scrollWidth > side.clientWidth &&
          halo.left >= box.left && halo.right <= box.right && halo.top >= box.top && halo.bottom <= box.bottom;
      }));
      assert.deepEqual(visible, [true, true], 'Long diagrams must scroll and reveal the reacting sites');
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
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
      assert.match(result, zh ? /核对原子来源/ : /Check the atom origins/);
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
      await output.click();
      assert.equal(await output.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), mapped);
      assert.equal(await input.inputValue(), sn2);
      await examples.filter({ hasText: zh ? 'SN2 · 原子映射' : 'SN2 · Atom maps' }).click();
      assert.match(await text(), zh ? /沿用输入编号/ : /Provided mapping/);
      assert.match(await text(), /C1–Br2/);
      assert.match(await text(), /C1–O3/);
      assert.equal(await output.count(), 0);
      assert.equal(await halos.count(), 6);
      await examples.filter({ hasText: zh ? '乙烯加溴' : 'Ethene + Br₂' }).click();
      assert.equal(await input.inputValue(), ethene);
      assert.equal(await choice.count(), 0);
      assert.equal(await halos.count(), 8);
      assert.match(await panel.locator('.rx-symmetry').innerText(), zh ? /对称等价/ : /symmetry-equivalent/);
      assert.match(await text(), zh ? /核对原子来源/ : /Check the atom origins/);
      assert.doesNotMatch(await text(), /多个不同的映射方案|Distinct mappings/);
      assert.match(await text(), /C1–C2/);
      assert.match(await text(), /Br3–Br4/);
      assert.match(await text(), /2 → 1/);
      assert.equal(((await text()).match(/0 → 1/g) || []).length, 2);
      await input.fill(ester);
      assert.equal(await panel.getByRole('combobox', { name: zh ? '比较映射' : 'Compare mappings' }).count(), 1);
      assert.equal(await choice.locator('option').count(), 2);
      const first = await esterView(zh);
      assert.equal(await trace.inputValue(), '4');
      assert.deepEqual(await routes.locator('b').allTextContents(), ['O4 → H2O', 'O4 → C4H8O2']);
      assert.equal(await panel.locator('[data-map-hit="4"].rx-traced').count(), 2);
      await panel.locator('.rx-score summary').click();
      assert.match(await panel.locator('.rx-terms').innerText(), /12.*12.*10.*34/s);
      await panel.locator('.rx-simulate').click();
      assert.match(await trial.inputValue(), /\[18OH2\]$/);
      assert.equal(await input.inputValue(), ester);
      await choice.focus();
      await choice.press('ArrowDown');
      assert.equal(await choice.inputValue(), '1');
      assert.ok(await choice.evaluate(el => el === document.activeElement));
      const second = await esterView(zh);
      assert.match((await trial.inputValue()).split('>>')[1], /\[18O\]/);
      assert.equal(await trace.inputValue(), '4');
      assert.ok(await panel.locator('.rx-score').evaluate(el => el.open));
      assert.notEqual(first.smiles, second.smiles);
      assert.notDeepEqual(first.highlights, second.highlights);
      if (isApp) {
        await page.locator('#lang-btn').click();
        assert.equal(await choice.inputValue(), '1');
        assert.equal(await trace.inputValue(), '4');
        assert.match((await trial.inputValue()).split('>>')[1], /\[18O\]/);
        assert.equal(/[\u3400-\u9fff]/.test(await panel.locator('.rx-inspector').innerText()), !zh);
        assert.deepEqual(await esterView(!zh), second);
        await page.locator('#lang-btn').click();
      }
      await routes.first().click();
      assert.equal(await choice.inputValue(), '0');
      assert.deepEqual(await esterView(zh), first);
      await panel.locator('.rx-side').first().locator('[data-map-hit="5"]').click();
      assert.equal(await trace.inputValue(), '5');
      assert.equal(await panel.locator('[data-map-hit="5"].rx-traced').count(), 2);
      assert.deepEqual(await routes.locator('b').allTextContents(), ['O5 → C4H8O2', 'O5 → H2O']);
      await routes.last().click();
      const downloading = page.waitForEvent('download');
      await panel.locator('.rx-export').click();
      const download = await downloading;
      const report = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
      assert.equal(report.reaction, ester);
      assert.deepEqual([report.schema, report.tracedMap, report.selectedIndex], ['ocg-mapping/1', 5, 1]);
      assert.equal(report.mapping.analysis.probe.reaction, await trial.inputValue());
      assert.equal(report.mapping.analysis.probe.center.mapping.ambiguous, false);
      await examples.filter({ hasText: '¹⁸O' }).click();
      assert.equal(await trace.inputValue(), '4');
      assert.equal(await panel.locator('.rx-traced[data-map-hit="4"]').count(), 2);
      assert.equal(await panel.locator('.rx-simulate').count(), 0);
      assert.equal(await choice.count(), 0);
      await examples.filter({ hasText: zh ? '多环缩环' : 'Ring contraction' }).click();
      assert.match(await text(), zh ? /环片段匹配/ : /Ring projection/);
      assert.equal(await choice.locator('option').count(), 2);
      assert.equal(await trial.count(), 0);
      await trace.selectOption('12');
      assert.equal(await panel.locator('[data-map-hit="12"].rx-traced').count(), 2);
      await choice.selectOption('1');
      await input.fill('C.C.C.C>>C.C.C.C');
      assert.equal(await choice.count(), 0);
      await input.fill(manyTies);
      assert.equal(await panel.locator('.rx-limited').count(), 1);
      assert.equal(await choice.inputValue(), '0');
      assert.equal(await choice.locator('option').count(), 4);
      assert.match(await text(), zh ? /还可能有其他得分相同/ : /Other mappings may share/);
      const rings = '.c1ccccc1'.repeat(6);
      await input.fill('CCBr.[OH-]' + rings + '>>CCO.[Br-]' + rings);
      assert.match(await text(), /C2–Br3/);
      assert.match(await text(), /C2–O4/);
      assert.equal(await panel.locator('.rx-symmetry').count(), 1);
      assert.equal(await choice.count(), 0);
      assert.equal(await halos.count(), 6);
      await input.fill('C'.repeat(40) + '>>' + 'C'.repeat(19) + '(C)' + 'C'.repeat(20));
      assert.match(await text(), zh ? /匹配 40 个原子/ : /40 matched atoms/);
      assert.equal(await choice.locator('option').count(), 4);
      const rearranged = await output.inputValue();
      await choice.selectOption('2');
      assert.notEqual(await output.inputValue(), rearranged);
      await checkChain(zh);
      await examples.filter({ hasText: zh ? '2048 原子' : '2,048 atoms' }).click();
      assert.match(await text(), zh ? /匹配 2048 个原子/ : /2048 matched atoms/);
      assert.match(await text(), /C2046–O2048/);
      assert.equal(await panel.locator('svg[data-local-view="2048"]').count(), 2);
      assert.match(await panel.locator('.rx-local').innerText(), zh ? /局部结构/ : /Local view/);
      assert.equal(await halos.count(), 6);
      assert.equal(((await output.inputValue()).match(/:\d+\]/g) || []).length, 4096);
      const jump = panel.locator('.rx-number');
      await jump.fill('1024');
      await jump.press('Enter');
      assert.equal(await panel.locator('[data-map-hit="1024"].rx-traced').count(), 2);
      assert.equal(await halos.count(), 0);
      await trace.selectOption('2048');
      assert.equal(await jump.inputValue(), '2048');
      assert.equal(await panel.locator('[data-map-hit="2048"].rx-traced').count(), 2);
      assert.equal(await halos.count(), 6);
      await page.evaluate(() => document.activeElement.blur());
      if (isApp && process.env.OCG_SCREENSHOTS) {
        await page.locator('#toasts .toast').first().waitFor({ state: 'detached' });
        await page.mouse.move(1, 1);
        await page.locator('#main').evaluate(el => { el.scrollTop = 0; });
        const box = await panel.boundingBox();
        const height = Math.ceil(box.y + box.height + 16);
        assert.ok(height <= desktop.height, 'The reaction panel no longer fits the capture');
        await page.screenshot({ path: process.env.OCG_SCREENSHOTS + '/mapping-2100-' + lang + '.png', animations: 'disabled',
          clip: { x: 0, y: 0, width: desktop.width, height } });
      }
      await panel.locator('.rx-simulate').click();
      assert.match(await trial.inputValue(), /\[18OH-\]/);
      const downloadLarge = page.waitForEvent('download');
      await panel.locator('.rx-export').click();
      const exported = JSON.parse(fs.readFileSync(await (await downloadLarge).path(), 'utf8'));
      assert.equal(exported.mapping.pairs.length, 2048);
      assert.equal(exported.mapping.analysis.probe.center.matched, 2048);
      assert.equal(exported.tracedMap, 2048);
      await input.fill('CC(=O)O.' + 'C'.repeat(300) + 'O>>CC(=O)O' + 'C'.repeat(300) + '.O');
      await trace.selectOption('260');
      await choice.selectOption('1');
      assert.equal(await panel.locator('[data-map-hit="260"].rx-traced').count(), 2);
      assert.equal(await trace.inputValue(), '260');
      for (const [rxn, msg] of [
        ['CCO>>CC', zh ? /请先配平/ : /Balance the reaction first/],
        ['[H]O[H]>>O', zh ? /氢原子/ : /hydrogen atoms/],
        [large + '>>' + large, zh ? /2048 个显式原子/ : /2048 explicit atoms/],
        ['[CH4:1]>>[CH4:2]', zh ? /没有可匹配/ : /No map numbers match/],
      ]) {
        await input.fill(rxn);
        assert.match(await text(), msg, rxn);
        assert.equal(await output.count(), 0);
        assert.equal(await halos.count(), 0);
      }
    }
    await page.setViewportSize({ width: 375, height: 812 });
    await checkChain(!isApp);
    await trace.selectOption('2');
    assert.deepEqual(await panel.locator('.rx-side').evaluateAll(sides => sides.map(side => {
      const box = side.getBoundingClientRect(), dot = side.querySelector('.rx-traced').getBoundingClientRect();
      return dot.left >= box.left - 1 && dot.right <= box.right + 1;
    })), [true, true]);
    await input.fill(ester);
    await choice.selectOption('1');
    await panel.locator('.rx-simulate').click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill(sn2);
    assert.equal(await output.count(), 1);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill('C'.repeat(2046) + 'Br.[OH-]>>' + 'C'.repeat(2046) + 'O.[Br-]');
    await trace.selectOption('1536');
    assert.equal(await panel.locator('[data-map-hit="1536"].rx-traced').count(), 2);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await input.fill('[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-]');
    assert.equal(await trace.count(), 0);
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
  console.log('Offline app and playground passed for maps, ring projection, atom tracing, isotope assumptions, export and mobile views.');
} finally {
  await browser.close();
}
