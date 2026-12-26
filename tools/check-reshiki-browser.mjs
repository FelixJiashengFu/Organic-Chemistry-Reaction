// Optional end-to-end smoke test. Install Playwright and its Chromium binary first.
// node tools/check-reshiki-browser.mjs dist/Organic-Chemistry-Studio-2.10.0/app.html
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import fs from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const href = pathToFileURL(process.argv[2]).href;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
});
const context = await browser.newContext({ offline: true, locale: 'zh-CN', viewport: { width: 1440, height: 960 } });
const page = await context.newPage();
page.setDefaultTimeout(120000);
const requests = [], errors = [];
page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
page.on('pageerror', error => errors.push(error.message));
page.on('console', msg => { if (msg.type() === 'error') console.error(msg.text().slice(0, 300)); });
const click = id => page.locator('#' + id).click();
const waitReady = async () => {
  await page.waitForFunction(() => !document.querySelector('#rs-save').disabled || document.querySelector('#rs-note.rs-error'));
  assert(await page.locator('#rs-save').isEnabled(), await page.locator('#rs-note').textContent());
};
async function save(format) {
  await page.selectOption('#rs-output', format);
  const download = page.waitForEvent('download');
  await click('rs-save');
  const file = await download;
  assert.equal(file.suggestedFilename(), 'drawing.' + format);
  return fs.readFile(await file.path());
}
async function closeAfter(id) {
  await click(id);
  await page.waitForFunction(() => !document.querySelector('#rs-dialog').open || document.querySelector('#rs-note.rs-error'));
  assert(!await page.locator('#rs-dialog').isVisible(), await page.locator('#rs-note').textContent());
}

try {
  await page.goto(href + '#reaction');
  const visible = await page.locator('body').innerText();
  assert.doesNotMatch(visible, /ReShiki|ChemDraw|NVKChem|RDKit|Chython/);
  await click('r-draw');
  await waitReady();
  assert.doesNotMatch(await page.locator('#rs-dialog').innerText(), /ReShiki|ChemDraw|NVKChem/);
  await page.waitForFunction(() => document.querySelector('#rs-analysis').textContent.includes('酯化'));
  const native = await save('rsk');
  assert.ok(JSON.parse(native.toString()).drawing_style);
  assert.match((await save('svg')).toString(), /<svg/);
  assert.match((await save('rsmi')).toString(), />>/);
  console.log('ReShiki exported RSK, SVG and reaction SMILES');
  const canvas = page.frameLocator('#rs-frame').locator('canvas').first();
  await canvas.click({ position: { x: 575, y: 215 } });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await page.waitForFunction(() => !document.querySelector('#rs-dirty').hidden);
  await page.waitForFunction(() => {
    const text = document.querySelector('#rs-analysis').textContent;
    return text && !text.includes('酯化');
  });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelector('#rs-analysis').textContent.includes('酯化'));
  console.log('Edit and undo updated the OCG preview');
  await closeAfter('rs-use-rsmi');
  assert.equal(await page.locator('#r-family').textContent(), '酯化');
  await page.goto(href + '#molecule');
  await click('m-draw');
  await waitReady();
  await page.waitForFunction(() => document.querySelector('#rs-analysis').textContent.includes('g/mol'));
  await closeAfter('rs-use-smiles');
  assert(await page.inputValue('#m-smi'));
  await click('m-draw');
  await page.setInputFiles('#rs-file', { name: 'reaction.rsk', mimeType: 'application/json', buffer: native });
  await waitReady();
  await page.waitForFunction(() => document.querySelector('#rs-analysis').textContent.includes('酯化'));
  await closeAfter('rs-use-rsmi');
  assert.equal(await page.locator('#r-family').textContent(), '酯化');
  console.log('Molecule, native file import and return to reaction passed');
  if (await page.evaluate(() => JSON.parse(document.querySelector('#ocg-data').textContent).kit)) {
    await page.goto(href + '#reaction/diels-alder');
    await page.waitForFunction(() => document.querySelector('#rs-analysis').textContent.includes('Diels'));
    await closeAfter('rs-use-rsmi');
    assert.match(await page.locator('#r-family').textContent(), /Diels/);
    console.log('Opened the embedded Diels–Alder scheme');
  }
  // Run the naming worker's actual initialization handshake with no network.
  const message = await page.locator('#rs-frame').evaluate(el => {
    const w = el.contentWindow;
    return new Promise((resolve, reject) => {
      const worker = new w.Worker(w.ocgWorkerURL());
      const timer = setTimeout(() => { worker.terminate(); reject(new Error('Worker timeout')); }, 45000);
      worker.onmessage = e => { clearTimeout(timer); worker.terminate(); resolve(e.data); };
      worker.onerror = e => { clearTimeout(timer); worker.terminate(); reject(new Error(e.message || 'Could not load worker')); };
    });
  });
  assert.equal(message, null);
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log('Offline worker initialized. No remote requests or page errors.');
} catch (error) {
  console.error('Status:', await page.locator('#rs-note').textContent({ timeout: 5000 }).catch(() => 'unavailable'));
  console.error('Preview:', await page.locator('#rs-analysis').textContent({ timeout: 5000 }).catch(() => 'unavailable'));
  console.error('Page errors:', errors);
  throw error;
} finally {
  await browser.close();
}
