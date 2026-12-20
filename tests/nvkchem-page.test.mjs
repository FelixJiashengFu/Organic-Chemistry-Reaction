import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { buildPage, externalResources, verifyMechanism } from '../core/index.js';

const spec = JSON.parse(fs.readFileSync(new URL('../topics/alkene-hbr-addition/spec.json', import.meta.url), 'utf8'));
const report = verifyMechanism(spec);
const wrap = body => '<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">' + body + '</svg>';
const nvkchem = spec.frames.map((f, i) => wrap('<defs><marker id="nvk-arrow"/></defs><path d="M0 0 L20 20" marker-end="url(#nvk-arrow)"/><text>' + i + ' · 电子 &amp; Br⁻</text>'));

test('机理页默认只含原图，NVKChem 图层按需加入且原图不变', () => {
  assert.ok(report.ok);
  const plain = buildPage(spec, { report });
  const html = buildPage(spec, { report, nvkchem });
  assert.doesNotMatch(plain, /NVKChem|view-mode|nvk-fig/);
  assert.match(html, /type="radio" name="view" id="view-ocg" checked/);
  assert.match(html, /<label for="view-nvkchem">精绘<\/label>/);
  assert.match(html, /#view-nvkchem:checked~\.frame \.nvk-fig\{display:block/);
  for (const frame of report.frames) assert.ok(html.includes(frame.svg));
  assert.deepEqual(externalResources(html), []);
  assert.doesNotMatch(html, /<marker id="nvk-arrow"/);
  assert.equal(html.match(/data:image\/svg\+xml/g).length, nvkchem.length);
});

test('离线下载复用本帧图像，文件名和局部提醒不会插入 HTML', () => {
  const html = buildPage({ ...spec, id: '../path/"<bad>' }, {
    report, nvkchem, nvkchemWarnings: ['', 'Br⁺ <script> & "注意"', ''],
  });
  const frames = [...html.matchAll(/<section class="frame"[^>]*>([\s\S]*?)<\/section>/g)];
  assert.equal(frames.length, nvkchem.length);
  const links = frames.map(([, content], i) => {
    const src = content.match(/src="(data:image\/svg\+xml;charset=utf-8,[^"]+)"/)[1];
    assert.equal(decodeURIComponent(src.split(',')[1]), nvkchem[i]);
    assert.equal(content.match(/download="([^"]+)"/)[1], 'path-bad-detail-' + (i + 1) + '.svg');
    assert.equal(content.includes('Br⁺ &lt;script&gt; &amp; &quot;注意&quot;'), i === 1);
    return { hidden: true, previousElementSibling: { src } };
  });
  const document = {
    documentElement: { classList: { add() {} } }, addEventListener() {}, getElementById: () => ({}),
    querySelectorAll: selector => selector === '.nvk-fig a' ? links : [],
  };
  vm.runInNewContext(html.match(/<script>([\s\S]*?)<\/script>/)[1], { document, location: { hash: '' } });
  for (const link of links) {
    assert.equal(link.hidden, false);
    assert.equal(link.href, link.previousElementSibling.src);
  }
});

test('核验失败、帧数不一致、图形缺失或非静态时拒绝嵌入', () => {
  assert.throws(() => buildPage(spec, { report: { ...report, ok: false }, nvkchem }), /核验通过后/);
  assert.throws(() => buildPage(spec, { report, nvkchem: nvkchem.slice(1) }), /数量/);
  assert.throws(() => buildPage(spec, { report, nvkchem, nvkchemWarnings: ['only one'] }), /提醒数量/);
  for (const bad of [null, '', '<svg>', wrap('<line x1="NaN"/>'), wrap('<circle cy="-inf"/>'),
    wrap('<script>alert(1)</script>'), wrap('<path onclick="alert(1)"/>'), wrap('<image href="https://example.org"/>'),
    wrap('<path fill="url(https://example.org/#p)"/>')]) {
    assert.throws(() => buildPage(spec, { report, nvkchem: [nvkchem[0], bad, nvkchem[2]] }), /第 2 帧的 NVKChem SVG/);
  }
});
