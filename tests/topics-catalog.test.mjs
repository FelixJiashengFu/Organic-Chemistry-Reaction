// 专题目录的一致性：首页、README、核验报告、页面与规格是否同一版本；图中的弯箭头与立体关系是否画对。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkReaction, externalResources, verifyMechanism } from '../core/index.js';
import { homeWithCounts, listTopics, onlyStereoLost, readmeWithCounts, specTopics, topicFacts } from '../tools/topic-facts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = p => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n?/g, '\n');
const load = id => JSON.parse(read(`topics/${id}/spec.json`));
const TOPICS = listTopics(root), SPECS = specTopics(root);
const REBUILD = '数字或页面过时：先 npm run sync，再 npm run build:topics（或 build:topics:nvkchem）';

test('每个专题的文件齐全，首页各有一张卡片，数字都与核验报告一致', () => {
  assert.ok(TOPICS.length >= 22, `只有 ${TOPICS.length} 个专题`);
  const facts = TOPICS.map(t => topicFacts(root, t.id)), home = read('index.html');
  assert.equal(homeWithCounts(home, facts), home, 'index.html ' + REBUILD);
  assert.ok(home.includes(`<span data-count="topics">${TOPICS.length}</span> 个反应专题`));
  assert.deepEqual([...home.matchAll(/href="\.\/topics\/([\w-]+)\/index\.html">\s*<span class="tag">/g)].map(m => m[1]).sort(), TOPICS.map(t => t.id));
  const cats = [...home.matchAll(/<button type="button" data-cat="(\w+)"/g)].map(m => m[1]);
  for (const [, cat] of home.matchAll(/<a class="card" data-cat="(\w+)"/g)) assert.ok(cats.includes(cat), `首页没有分类 ${cat} 的筛选按钮`);
  for (const f of facts) {
    const readme = read(`topics/${f.id}/README.md`);
    assert.equal(readmeWithCounts(readme, f), readme, `${f.id}/README.md ${REBUILD}`);
    assert.ok(readme.includes(`/topics/${f.id}/>`), `${f.id} README 的在线地址`);
    if (!f.frames) continue;
    // 导语里手写的帧数与箭头数
    const intro = readme.split('\n\n')[1];
    for (const [, n] of intro.matchAll(/(?<!第 )(\d+) 帧/g)) assert.equal(+n, f.frames, `${f.id} 导语的帧数`);
    for (const [, n] of intro.matchAll(/(\d+) 根(?=成对|弯| \*\*单)/g)) assert.equal(+n, f.arrows, `${f.id} 导语的箭头数`);
    assert.ok(fs.existsSync(path.join(root, `topics/${f.id}/${f.id}.cdxml`)), `${f.id}.cdxml`);
  }
});

test('首页与工作台能进入推电子练习，分类只链接到有规格的同类专题', () => {
  const home = read('index.html'), workbench = read('playground/index.html');
  assert.match(home, /href="\.\/practice\/index\.html">推电子练习<\/a>/);
  assert.match(home, /<a class="card" data-cat="tools"[^>]+href="\.\/practice\/index\.html">/);
  assert.match(workbench, /href="\.\.\/practice\/index\.html">推电子练习<\/a>/);
  const ids = [...home.matchAll(/href="\.\/practice\/index\.html#([^"]+)"/g)].map(m => m[1]);
  assert.ok(ids.length);
  for (const [, , id] of Object.values(JSON.parse(read('app/reaction-labels.json')))) if (id) ids.push(id);
  for (const id of ids) assert.ok(SPECS.includes(id), id);

  const els = {};
  const el = id => els[id] ??= { value: '', addEventListener(event, fn) { this[event] = fn; } };
  el('rx').value = 'CC(=O)O.OCC>>CC(=O)OCC.O';
  vm.runInNewContext(workbench.slice(workbench.indexOf('<script>') + 8, workbench.lastIndexOf('</script>')), {
    document: { getElementById: el }, location: { hash: '#reactions' },
  });
  assert.equal(el('family').hidden, false);
  assert.equal(el('rx-practice').hidden, false);
  assert.equal(el('rx-practice').href, '../practice/index.html#fischer-esterification');
  el('rx').value = 'CC>>CC';
  el('rx').input();
  assert.equal(el('rx-practice').hidden, true, '无法分类时不能继续推荐前一题');
});

test('核验报告、页面与规格是同一版本', () => {
  for (const id of SPECS) {
    const spec = load(id), r = verifyMechanism(spec), saved = JSON.parse(read(`topics/${id}/verification.json`));
    assert.deepEqual([r.ok, r.summary.errors, r.summary.warnings], [true, 0, 0], id);
    assert.deepEqual([saved.summary.passed, saved.summary.total], [r.summary.passed, r.summary.total], `${id}/verification.json ${REBUILD}`);
    const html = read(`topics/${id}/index.html`);
    const embedded = JSON.parse(html.match(/<script type="application\/json" id="ocg-data">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(embedded.spec, spec, `${id}/index.html ${REBUILD}`);
    assert.match(html, /✓ 核验通过/, id);
    assert.deepEqual(externalResources(html), [], id);
  }
});

test('README 里的总组成与电子数和核验报告的守恒项一致', () => {
  const sub = f => f.replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);
  for (const id of SPECS) {
    const steps = JSON.parse(read(`topics/${id}/verification.json`)).checks.filter(c => /帧守恒$/.test(c.name));
    const totals = steps.map(c => {
      const [, formula, q, n] = c.detail.match(/^(\w+)，电荷 ([+−-]?\d+)，电子 (\d+)/);
      const z = parseInt(q.replace('−', '-'), 10);
      return `${sub(formula)}${z ? (Math.abs(z) > 1 ? sub(String(Math.abs(z))) : '') + (z > 0 ? '⁺' : '⁻') : ''}（${n} 个电子）`;
    });
    assert.ok(totals.length, id);
    const claims = read(`topics/${id}/README.md`).match(/[A-Z][A-Za-z₀-₉]*[⁺⁻]?（\d+ 个电子）/g) || [];
    for (const c of claims) assert.ok(totals.includes(c), `${id}/README.md 写的是 ${c}，核验报告是 ${[...new Set(totals)].join('、')}`);
  }
});

test('README 里的 stereo 命令写的是配平的反应（不配平时退出码是 2）', () => {
  let n = 0;
  for (const { id } of TOPICS) {
    for (const [, rxn] of read(`topics/${id}/README.md`).matchAll(/ochem\.mjs stereo "([^"]+)"/g)) { n++; assert.equal(checkReaction(rxn).balanced, true, `${id}：${rxn}`); }
  }
  assert.ok(n >= 1);
});

test('长 DOI 链接在手机宽度下换行，不把页面撑宽', () => {
  for (const id of SPECS) {
    const long = (load(id).references || []).some(r => (r.url || '').length > 45);
    if (long) assert.match(read(`topics/${id}/index.html`), /ol\.refs\{[^}]*overflow-wrap:anywhere/, `${id}/index.html ${REBUILD}`);
  }
});

// ───────── 画面 ─────────
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const angle = (p, o, q) => { const u = sub(p, o), v = sub(q, o); return Math.acos((u.x * v.x + u.y * v.y) / Math.hypot(u.x, u.y) / Math.hypot(v.x, v.y)) * 180 / Math.PI; };
const turn = (p, q, r) => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
const crosses = (p, q, a, b) => turn(p, q, a) * turn(p, q, b) < 0 && turn(a, b, p) * turn(a, b, q) < 0;
const entries = species => (species instanceof Map ? [...species] : Object.entries(species));
const reports = new Map();
function drawn(id, frame) {
  if (!reports.has(id)) reports.set(id, verifyMechanism(load(id), { includeScene: true }));
  const { scene } = reports.get(id).frames[frame - 1], mols = new Map(entries(scene.species));
  return { scene, mols, atom: ref => { const [s, m] = ref.split(':'); return mols.get(s).atoms.find(a => String(a.map) === m); } };
}

test('弯箭头不穿过与它无关的键和原子，成对箭头落在目标旁', () => {
  for (const id of SPECS) {
    load(id).frames.forEach((_, i) => {
      const { scene, mols, atom } = drawn(id, i + 1);
      for (const c of scene.geometry?.curves || []) {
        const ends = new Set([c.from, c.to].flat()), where = `${id} 第 ${i + 1} 帧 ${JSON.stringify(c.from)} → ${JSON.stringify(c.to)}`;
        const pts = Array.from({ length: 41 }, (_, k) => { const t = k / 40; return { x: (1 - t) ** 2 * c.p0.x + 2 * (1 - t) * t * c.c.x + t * t * c.p2.x, y: (1 - t) ** 2 * c.p0.y + 2 * (1 - t) * t * c.c.y + t * t * c.p2.y }; });
        for (const [sid, m] of mols) {
          const mine = a => a.map != null && ends.has(`${sid}:${a.map}`);
          for (const b of m.bonds) {
            const A = m.atoms[b.a], B = m.atoms[b.b];
            if (!mine(A) && !mine(B)) assert.ok(!pts.some((p, k) => k && crosses(pts[k - 1], p, A, B)), `${where} 穿过 ${sid} 的 ${A.el}–${B.el} 键`);
          }
          for (const a of m.atoms) if (a.showLabel && !mine(a)) assert.ok(!pts.some(p => Math.hypot(p.x - a.x, p.y - a.y) < 8), `${where} 压住 ${sid} 的 ${a.el}`);
        }
        // 汇到同一根新键的单电子箭头停在两个分子之间，不看落点
        if (c.kind !== 'single') assert.ok(Math.min(...[c.to].flat().map(r => Math.hypot(c.p2.x - atom(r).x, c.p2.y - atom(r).y))) < 26, `${where} 落在空处`);
      }
    });
  }
});

test('立体关系画对：背面进攻来自离去基团的对侧，肟与烯烃画成 E', () => {
  const sn2 = drawn('sn2-azide-inversion', 1), epo = drawn('epoxide-opening-acid', 2);
  assert.ok(angle(sn2.atom('az:5'), sn2.atom('rbr:1'), sn2.atom('rbr:2')) > 120, 'SN2：N 应在 Br 的背面');
  assert.ok(angle(epo.atom('nuc:6'), epo.atom('epoH:1'), epo.atom('epoH:3')) > 120, '环氧开环：甲醇应在离去氧的背面');
  const sameSide = (d, a, b, p, q) => turn(d.atom(a), d.atom(b), d.atom(p)) * turn(d.atom(a), d.atom(b), d.atom(q)) > 0;
  for (const [n, s] of [[1, 'oxm'], [2, 'oxH']]) assert.equal(sameSide(drawn('beckmann-rearrangement', n), `${s}:1`, `${s}:2`, `${s}:3`, `${s}:4`), false, `第 ${n} 帧：–OH 与苯基应分列 C=N 两侧`);
  const e2 = drawn('e2-anti-elimination', 1), ene = drawn('e2-anti-elimination', 2);
  assert.equal(sameSide(e2, 'sub:3', 'sub:2', 'sub:4', 'sub:1'), false, 'H4 与 Br1 应分列 C–C 两侧');
  assert.equal(sameSide(ene, 'ene:2', 'ene:3', 'ene:7', 'ene:5'), true, 'E 型产物的 H7 与 Br5 在同侧');
});

test('onlyStereoLost：只放过没有立体层的读回，不放过错误的构型、连接或电荷', () => {
  const R = 'UPSXAPQYNGXVBF-SCSAIBSYSA-N', S = 'UPSXAPQYNGXVBF-BYPYZUCNSA-N', flat = 'UPSXAPQYNGXVBF-UHFFFAOYSA-N';
  const c = (a, b, smiles = 'CC[C@@H](C)Br') => ({ ok: a === b, expected: { smiles, inchikey: a }, readback: { inchikey: b } });
  assert.equal(onlyStereoLost(c(R, flat)), true);
  assert.equal(onlyStereoLost(c(R, S)), false, '另一种构型');
  assert.equal(onlyStereoLost(c(R, 'WOAFFPVHLXPFEG-UHFFFAOYSA-N')), false, '另一种连接');
  assert.equal(onlyStereoLost(c(R, 'UPSXAPQYNGXVBF-UHFFFAOYSA-O')), false, '另一种电荷');
  assert.equal(onlyStereoLost(c('JHNRZXQVBKRYKN-VQHVLOKHSA-N', 'JHNRZXQVBKRYKN-UHFFFAOYSA-N', 'C/C(=N\\O)c1ccccc1')), false, 'E/Z 由坐标决定，不能丢');
  assert.equal(onlyStereoLost({ ok: false, expected: { smiles: 'C[C@H](O)F', inchikey: R }, readback: null }), false);
});

test('build-topics：不认识的专题与参数给出用法，退出码 1', () => {
  const run = (...args) => spawnSync(process.execPath, [path.join(root, 'tools/build-topics.mjs'), ...args], { encoding: 'utf8' });
  for (const args of [['no-such-topic'], ['--bogus'], ['--counts', 'diels-alder'], ['ruo4-phenyl-to-cooh']]) {
    const r = run(...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /用法：node tools\/build-topics\.mjs/);
  }
});
