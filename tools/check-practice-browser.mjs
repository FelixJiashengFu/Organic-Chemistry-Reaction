// Optional offline UI regression: install Playwright, npm run build:app, then
// node tools/check-practice-browser.mjs [dist/app/Organic-Chemistry-Graph-VERSION.html]
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs';
import { createDeck, createQuestion } from '../practice/model.js';
import * as lib from '../core/index.js';

const { chromium } = createRequire(import.meta.url)('playwright');
const version = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url))).version;
const standalone = new URL('../practice/index.html', import.meta.url);
const app = process.argv[2] ? pathToFileURL(process.argv[2]) : new URL('../dist/app/Organic-Chemistry-Graph-' + version + '.html', import.meta.url);
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const context = await browser.newContext({ offline: true, locale: 'zh-CN', viewport: { width: 1360, height: 940 } });
const page = await context.newPage(), errors = [];
page.setDefaultTimeout(10000);
page.on('pageerror', e => errors.push(e.message));
page.on('request', r => { if (/^https?:/.test(r.url())) errors.push(r.url()); });
const act = action => page.locator('.ocgp [data-act="' + action + '"]').click();
const pick = id => page.locator('.ocgp circle[data-pick="' + id + '"]').click();
const topic = () => page.locator('.ocgp select');
const shot = async name => {
  if (process.env.OCG_SCREENSHOTS) await page.screenshot({ path: process.env.OCG_SCREENSHOTS + '/' + name + '.png', fullPage: true, animations: 'disabled' });
};
const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
  [...document.querySelectorAll('.ocgp,.op-panel,.op-sheet')].every(el => el.scrollWidth <= el.clientWidth + 1)));
try {
  await page.goto(standalone.href + '#sn2-azide-inversion');
  await shot('start');
  await pick('1');
  assert.match(await page.innerText('.op-feedback'), /孤对/);
  await act('hint');
  await pick('5');
  await page.click('#language');
  assert.equal(await page.innerText('.op-source'), 'N5 → ?');
  await pick('1');
  await act('undo');
  assert.equal(await page.locator('.op-flow').count(), 0);
  await act('reveal');
  await page.reload();
  await act('review');
  for (const id of ['1-2', '2', '5', '1']) await pick(id);
  assert.equal(await page.locator('progress').getAttribute('value'), '1');
  assert.match(await page.innerText('.op-panel'), /Review complete/);
  await page.click('#language');
  await shot('solved');
  await page.locator('button[data-index="1"]').click();
  assert.equal(await page.locator('.op-sheet .arrow').count(), 1);
  assert.match(await page.innerText('.op-explain'), /N5.*孤对.*C1–N5/);
  await act('all');
  assert.equal(await page.locator('.op-sheet .arrow').count(), 2);
  await act('next');
  await act('clear');
  await act('clear');
  assert.equal(await page.locator('progress').getAttribute('value'), '0');

  // Exercise every map-to-map route through the actual DOM buttons. For a bond
  // donation to a new bonding partner we must explicitly choose the retained end.
  const topics = JSON.parse(await page.textContent('#topics'));
  const deck = createDeck(lib, topics);
  const cases = deck.flatMap(e => createQuestion(lib, e).paths.map(path => ({ id: e.id, topic: e.topic.id, path })));
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.click('#language');
  for (const { id, topic: value, path } of cases) {
    await page.evaluate(({ id, value, path }) => {
      const select = document.querySelector('.ocgp select');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('[data-id="' + id + '"]').click();
      const click = key => {
        const button = document.querySelector('button[data-pick="' + key + '"]');
        if (!button) throw new Error(id + ' missing pick ' + key);
        button.click();
      };
      for (const { from, to } of path) {
        click(from);
        if (!to.includes('-')) click(to);
        else {
          const ends = from.split('-');
          click(to.split('-').find(x => !ends.includes(x)));
          if (ends.length === 2) click(to.split('-').find(x => ends.includes(x)));
        }
      }
      if (!document.querySelector('.op-solved') || document.querySelectorAll('.op-flow').length !== path.length) throw new Error(id + ' incomplete');
      if (/[\u3400-\u9fff]/.test(document.querySelector('.ocgp').innerText)) throw new Error(id + ' untranslated');
    }, { id, value, path });
    await fits();
    if (id === 'radical-bromination/1') await shot('mobile');
  }
  assert.equal(await page.locator('progress').getAttribute('value'), String(deck.length));
  await page.reload();
  assert.equal(await page.locator('progress').getAttribute('value'), String(deck.length));
  await topic().selectOption('e2-anti-elimination');
  await act('zoom');
  await fits();
  await act('shuffle');
  assert.notEqual(await topic().inputValue(), 'e2-anti-elimination');
  console.log(deck.length + ' exercises, ' + cases.length + ' paths solved offline');

  await page.setViewportSize({ width: 1360, height: 940 });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto(app.href + '#practice/diels-alder');
  await page.waitForSelector('.ocgp button[data-pick]');
  await shot('app');
  await pick('1-2');
  await page.click('#lang-btn');
  assert.equal(await page.innerText('.op-source'), 'C1–C2 → ?');
  await act('reveal');
  await act('topic');
  await page.waitForURL('**#topic/diels-alder/s2');
  const frame = page.frameLocator('#rd-frame');
  await frame.locator('.pills button:nth-child(2)[aria-current="step"]').waitFor();
  await page.click('#rd-practice');
  await page.waitForURL('**#practice/diels-alder/s2');
  assert.equal(await topic().inputValue(), 'diels-alder');
  await topic().selectOption('fischer-esterification');
  await page.locator('[data-id="fischer-esterification/4"]').click();
  await act('reveal');
  await act('topic');
  await frame.locator('.pills button:nth-child(4)[aria-current="step"]').waitFor();
  await frame.locator('.pills button').nth(2).click();
  await page.click('#rd-practice');
  await page.locator('[data-id="fischer-esterification/3"][aria-current="step"]').waitFor();
  await page.setViewportSize({ width: 375, height: 812 });
  await fits();
  await shot('app-mobile');
  assert.deepEqual(errors, []);
  console.log('App language, reader links and mobile layouts OK. No network requests.');
} finally {
  await browser.close();
}
