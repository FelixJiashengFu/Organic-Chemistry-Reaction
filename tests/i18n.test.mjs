// 界面中英切换：漏译、占位符、目录与示例规格的英文版、模型提示词的语言、macOS 外壳的文字。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as core from '../core/index.js';
import { specInEnglish } from '../app/catalog-en.mjs';
import { buildAppHTML } from '../tools/build-app.mjs';
import { specTopics } from '../tools/topic-facts.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n?/g, '\n');
const ctx = vm.createContext({});
for (const f of ['app/i18n.js', 'app/online.js']) vm.runInContext(read(f), ctx);
const I18 = ctx.OCGI18N, O = ctx.OCGOnline, EN = I18.EN;
const CJK = /[\u3400-\u9fff]/;
const own = k => Object.prototype.hasOwnProperty.call(EN, k);
const decode = s => s.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&');

function templateKeys() {
  let body = read('app/template.html').replace(/^[\s\S]*<body>/, '').replace(/<script[\s\S]*?<\/script>/g, '').replace(/<!--[\s\S]*?-->/g, '').replace(/__[A-Z_]+__/g, '<i></i>');
  const keys = [];
  body = body.replace(/<(\w+)([^>]*)\sdata-i18n>([\s\S]*?)<\/\1>/g, (m, tag, attrs, inner) => { keys.push(inner.trim()); return `<${tag}${attrs}></${tag}>`; });
  for (const m of body.matchAll(/\s(?:placeholder|title|aria-label)="([^"]*)"/g)) if (CJK.test(m[1])) keys.push(decode(m[1]));
  for (const m of body.matchAll(/>([^<]+)(?=<)/g)) if (CJK.test(m[1])) keys.push(decode(m[1].trim()));
  return keys;
}
// 去掉注释，再找单引号字符串
const code = [read('app/app.js'), read('app/editor.js'), read('app/mapping-inspector.js')].join('\n').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
const literals = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'/g)].map(m => ({ text: m[1], marked: /\b[TN]\($/.test(code.slice(Math.max(0, m.index - 3), m.index)) }));

test('模板与 app.js 里的中文都有英文，字典里没有多余的键', () => {
  const tpl = templateKeys(), marked = literals.filter(l => l.marked).map(l => l.text);
  assert.ok(tpl.length > 100 && marked.length > 150, '确实扫到了文字');
  assert.deepEqual(literals.filter(l => !l.marked && CJK.test(l.text)).map(l => l.text), [], 'app.js 里的中文都要经过 T() 或 N()');
  const used = new Set([...tpl, ...marked]);
  assert.deepEqual([...used].filter(k => !own(k)), [], '漏译');
  assert.deepEqual(Object.keys(EN).filter(k => !used.has(k)), [], '没有用到的键');
});

test('英文不夹中文，占位符与原文一致', () => {
  const slots = s => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map(m => m[1]))].sort().join();
  for (const [zh, en] of Object.entries(EN)) for (const v of [].concat(en)) {
    assert.doesNotMatch(v, /[\u3000-\u9fff\uff00-\uffef]/, zh);
    assert.equal(slots(v), slots(zh), zh);
  }
});

test('T 与 resolve：参数、单复数、跟随系统', () => {
  I18.set('en');
  assert.equal(I18.T('{n} 个专题', { n: 1 }), '1 topic');
  assert.equal(I18.T('{n} 个专题', { n: 8 }), '8 topics');
  assert.equal(I18.T('没有登记的文字'), '没有登记的文字');
  I18.set('zh');
  assert.equal(I18.T('{n} 个专题', { n: 8 }), '8 个专题');
  assert.equal(I18.resolve('auto', 'zh-Hans-CN'), 'zh');
  assert.equal(I18.resolve('auto', 'fr-FR'), 'en');
  assert.equal(I18.resolve('en', 'zh-CN'), 'en');
  assert.equal(I18.resolve('zh', 'en-US'), 'zh');
});

test('目录、封面与示例规格的英文版：没有中文，核验结果与中文版相同', async () => {
  const { html } = await buildAppHTML();
  const data = JSON.parse(html.match(/<script type="application\/json"[^>]*>([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(data.catsEn), Object.keys(data.cats));
  for (const t of data.topics) {
    for (const k of ['short', 'title', 'subtitle', 'kind']) { assert.ok(t.en[k], `${t.id}.${k}`); assert.doesNotMatch(t.en[k], CJK); }
    assert.doesNotMatch(t.en.cover || t.cover, CJK, `${t.id} 封面`);
  }
  const bare = s => s.frames.map(f => [f.species.map(x => [x.id, x.smiles, x.mol]), f.arrows, f.hidden]);
  // 按原始规格选专题，英文版漏掉整份规格时也要报错。
  const topics = data.topics.filter(t => t.spec);
  assert.deepEqual(topics.map(t => t.id).sort(), specTopics(root));
  for (const x of [...data.demos, ...topics]) {
    assert.ok(x.en.spec, x.id);
    for (const k of ['title', 'summary', 'notes']) if (x.spec[k]) {
      assert.ok(x.en.spec[k], `${x.id}.${k}`);
      assert.doesNotMatch(x.en.spec[k], CJK, `${x.id}.${k}`);
    }
    assert.ok(x.en.spec.frames.every(f => f.title && f.caption), x.id);
    assert.doesNotMatch(JSON.stringify(x.en.spec.frames), CJK, x.id);
    assert.deepEqual(bare(x.en.spec), bare(x.spec), x.id);
    const a = core.verifyMechanism(x.spec), b = core.verifyMechanism(x.en.spec);
    assert.deepEqual([b.ok, b.summary], [a.ok, a.summary], x.id);
  }
});

test('专题中英文说明的总电子数与每帧分子图和离子电荷一致', () => {
  for (const id of ['aldol-condensation', 'diels-alder', 'alkene-hbr-addition']) {
    const spec = JSON.parse(read(`topics/${id}/spec.json`));
    const en = specInEnglish(spec);
    const html = read(`topics/${id}/index.html`);
    for (const frame of spec.frames) {
      const electrons = frame.species.reduce((n, s) => n + core.analyze(s.smiles ?? s.mol).electrons, 0);
      assert.ok(spec.notes.includes(`（${electrons} 个电子）`), id);
      assert.ok(html.includes(`（${electrons} 个电子）`), id);
      assert.ok(en.notes.includes(`(${electrons} electrons)`), id);
    }
  }
});

test('模型提示词与报错跟着语言走', () => {
  const spec = { title: 'SN2', frames: [{ title: 'Attack', caption: 'c', species: [{ id: 'a', smiles: '[OH-:1]', label: 'hydroxide' }], hidden: [{ smiles: '[Na+]', label: 'sodium' }], arrows: [{ from: ['a:1', 'a:2'], to: 'a:1', kind: 'single' }] }, { title: 'Product', species: [] }] };
  const texts = () => [
    O.draftSystem('GUIDE', [spec]), O.draftUser('x'), O.fixUser('x', '{}', { parse: 'bad', truncated: true }),
    O.fixUser('x', '{}', { report: { checks: [{ ok: false, level: 'error', frame: 0, name: 'n', detail: 'd' }, { ok: false, level: 'warning', frame: null, name: 'n', detail: 'd' }] } }),
    O.explainSystem(), O.explainUser(spec, { checks: [{ ok: false, frame: 0, name: 'n', detail: 'd' }] }, 0), O.explainUser(spec, null, 1),
    O.httpError(401, '{"error":{"message":"m"}}'), O.refusalText({ stopDetails: { category: 'bio' } }),
  ];
  assert.ok(texts().every(s => CJK.test(s)), '默认中文');
  O.setLang('en');
  try {
    for (const s of texts()) assert.doesNotMatch(s, /[\u3000-\u9fff\uff00-\uffef]/);
    assert.match(O.draftSystem('GUIDE', []), /title, caption and label in English/);
    assert.throws(() => O.extractSpec('nothing'), /No JSON/);
    for (const p of O.PRESETS) assert.doesNotMatch(p.labelEn || p.label, CJK);
  } finally { O.setLang('zh'); }
});

test('macOS 外壳：给人看的中文都有英文', () => {
  const swift = read('app/macos/main.swift').replace(/^\s*\/\/.*$/gm, '');
  const left = [...swift.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)].filter(m => CJK.test(m[1]) && m[1] !== '中文' && !/tr\($/.test(swift.slice(0, m.index))).map(m => m[1]);
  assert.deepEqual(left, []);
  for (const m of swift.matchAll(/\btr\("((?:[^"\\\n]|\\.)*)", "((?:[^"\\\n]|\\.)*)"\)/g)) assert.doesNotMatch(m[2], CJK);
  assert.match(read('app/macos/Info.plist'), /<key>CFBundleLocalizations<\/key><array><string>zh_CN<\/string><string>en<\/string><\/array>/);
});
