// 机理核验的回归测试：箭头语义与几何无关、电子对去向、自由基、绘图失败时页面不能显示“核验通过”。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyMechanism, validateSpec, buildPage, externalResources } from '../core/index.js';
import { specTopics } from '../tools/topic-facts.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fischer = JSON.parse(fs.readFileSync(path.join(here, '..', 'topics', 'fischer-esterification', 'spec.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));
const errors = r => r.checks.filter(c => !c.ok && c.level === 'error');
const warnings = r => r.checks.filter(c => !c.ok && c.level === 'warning');
const ledgerCheck = r => r.checks.find(c => /弯箭头电子账/.test(c.name));
const two = (f1, f2) => ({ title: 't', frames: [f1, f2] });
// 与几何无关的结论：全部核验项（名称、结论、级别、说明），去掉“绘制”项
const verdict = spec => { const r = verifyMechanism(spec); return { ok: r.ok, checks: r.checks.filter(c => c.name !== '绘制').map(c => [c.name, c.ok, c.level, c.detail, c.frame]) }; };

// 给每一帧的每个物种套同一种版面变换
const LAYOUTS = [
  {}, { flipX: true }, { flipY: true }, { flipX: true, flipY: true }, { rotate: 90 }, { rotate: 180 }, { rotate: 37 },
  { rotate: 250, flipX: true }, { at: 'spread' }, { at: 'reverse' },
];
function relayout(spec, t) {
  const s = clone(spec);
  for (const f of s.frames) f.species.forEach((sp, k) => {
    for (const p of ['flipX', 'flipY', 'rotate']) if (t[p] != null) sp[p] = t[p];
    if (t.at === 'spread') sp.at = [k * 6, k % 2 ? 3 : -3];
    if (t.at === 'reverse') sp.at = [(f.species.length - k) * 5, 0];
  });
  return s;
}
function assertLayoutFree(spec, label) {
  const base = verdict(spec);
  for (const t of LAYOUTS) {
    const s = relayout(spec, t);
    assert.deepEqual(verdict(s), base, `${label}：版面 ${JSON.stringify(t)} 改变了核验结论`);
    assert.ok(!verifyMechanism(s).checks.some(c => c.name === '绘制'), `${label}：版面 ${JSON.stringify(t)} 画不出来`);
  }
  return base;
}

// ───────── 机理样例 ─────────
const markov = (ene, product, to = ['ene:1', 'hbr:3']) => two(
  { species: [{ id: 'ene', smiles: ene }, { id: 'hbr', smiles: '[H:3][Br:4]' }], arrows: [{ from: ['ene:1', 'ene:2'], to }, { from: ['hbr:3', 'hbr:4'], to: 'hbr:4' }] },
  { species: product },
);
const MARKOV_OK = [{ id: 'cat', smiles: '[H:3][CH2:1][CH+:2]C' }, { id: 'br', smiles: '[Br-:4]' }];
const MARKOV_OK_REORDERED = [{ id: 'br', smiles: '[Br-:4]' }, { id: 'cat', smiles: 'C[CH+:2][CH2:1][H:3]' }];
const ANTI = [{ id: 'cat', smiles: '[H:3][CH:2](C)[CH2+:1]' }, { id: 'br', smiles: '[Br-:4]' }];
const sn1 = (to, product = [{ id: 'c', smiles: 'C[C+:1](C)C' }, { id: 'b', smiles: '[Br-:2]' }]) => two(
  { species: [{ id: 'a', smiles: 'C[C:1](C)(C)[Br:2]' }], arrows: [{ from: ['a:1', 'a:2'], to }] },
  { species: product },
);
const sn2 = leaveTo => two(
  { species: [{ id: 'oh', smiles: '[OH-:1]' }, { id: 'mebr', smiles: '[CH3:2][Br:3]' }], arrows: [{ from: 'oh:1', to: 'mebr:2' }, { from: ['mebr:2', 'mebr:3'], to: leaveTo }] },
  { species: [{ id: 'p', smiles: '[CH3:2][OH:1]' }, { id: 'br', smiles: '[Br-:3]' }] },
);
const hshift = (to, product) => two(
  { species: [{ id: 'c', smiles: 'C[C:1](C)([H:3])[CH2+:2]' }], arrows: [{ from: ['c:1', 'c:3'], to }] },
  { species: product },
);
const peroxide = (arrows, product) => two({ species: [{ id: 'p', smiles: 'C[O:1][O:2]C' }], arrows }, { species: product });
const RADICALS = [{ id: 'a', smiles: 'C[O:1]' }, { id: 'b', smiles: 'C[O:2]' }];

// ───────── Fischer 示例 ─────────
test('Fischer 酯化：0 错误、0 提醒，6 步电子账都核对了电子对去向', () => {
  const r = verifyMechanism(fischer);
  assert.equal(r.ok, true, JSON.stringify(errors(r), null, 1));
  assert.equal(r.summary.errors, 0);
  assert.equal(r.summary.warnings, 0, JSON.stringify(warnings(r), null, 1));
  const steps = r.checks.filter(c => /弯箭头电子账/.test(c.name));
  assert.equal(steps.length, 6);
  for (const c of steps) { assert.ok(c.ok, c.detail); assert.match(c.detail, /电子对去向一致/); }
  assert.match(steps[0].detail, /O2 -2/);
  assert.match(steps[0].detail, /O5 \+2/);
});

// ───────── (1) 不按几何猜成键对象 ─────────
test('键 → 别的原子：报歧义错误，并提示写成 to: [端, X]', () => {
  for (const ene of ['C[CH:2]=[CH2:1]', '[CH2:1]=[CH:2]C']) {
    const r = verifyMechanism(markov(ene, MARKOV_OK, 'hbr:3'));
    assert.equal(r.ok, false);
    const e = errors(r).find(c => c.name === '箭头 1 的去向');
    assert.ok(e, JSON.stringify(errors(r)));
    assert.match(e.detail, /歧义/);
    assert.match(e.detail, /to: \["ene:1", "hbr:3"\]/);
    assert.match(e.detail, /to: \["ene:2", "hbr:3"\]/);
  }
});

test('Markovnikov：to: [ene:1, hbr:3] 只接受正确产物，与 SMILES 写法无关', () => {
  for (const ene of ['C[CH:2]=[CH2:1]', '[CH2:1]=[CH:2]C', '[CH:2](C)=[CH2:1]']) {
    assert.equal(verifyMechanism(markov(ene, MARKOV_OK)).ok, true, ene);
    assert.equal(verifyMechanism(markov(ene, MARKOV_OK_REORDERED)).ok, true, ene + '（产物换写法）');
    assert.equal(verifyMechanism(markov(ene, ANTI)).ok, false, ene + '（反马氏产物）');
    // 写成 [hbr:3, ene:1] 也一样：公共端由集合决定，不看先后
    assert.equal(verifyMechanism(markov(ene, MARKOV_OK, ['hbr:3', 'ene:1'])).ok, true, ene);
  }
  // 写法不同，核验项与说明完全一致（只差物种 id 不变时）
  const a = verdict(markov('C[CH:2]=[CH2:1]', MARKOV_OK)), b = verdict(markov('[CH2:1]=[CH:2]C', MARKOV_OK));
  assert.deepEqual(a, b);
});

test('翻转 / 旋转 / at 不改变结论：正确与错误机理各一套', () => {
  const good = assertLayoutFree(fischer, 'Fischer');
  assert.equal(good.ok, true);
  const bad = clone(fischer);
  bad.frames[0].arrows[1].to = 'h3o:9'; // O5–H9 键电子给了 H9：方向反了
  const vb = assertLayoutFree(bad, 'Fischer（异裂箭头指反）');
  assert.equal(vb.ok, false);
  assert.equal(assertLayoutFree(markov('C[CH:2]=[CH2:1]', MARKOV_OK), 'Markovnikov').ok, true);
  assert.equal(assertLayoutFree(markov('C[CH:2]=[CH2:1]', ANTI), '反马氏').ok, false);
  assert.equal(assertLayoutFree(markov('C[CH:2]=[CH2:1]', MARKOV_OK, 'hbr:3'), '歧义写法').ok, false);
  assert.equal(assertLayoutFree(hshift(['c:3', 'c:2'], [{ id: 'd', smiles: 'C[C+:1](C)[CH2:2][H:3]' }]), '1,2-氢迁移').ok, true);
  assert.equal(assertLayoutFree(sn1('a:1'), 'SN1 指反').ok, false);
});

test('物种顺序与 SMILES 原子顺序不改变结论', () => {
  const s = clone(fischer);
  s.frames[0].species.reverse();
  s.frames[2].species[0].smiles = 'CC[O+:4]([H:6])[C:1](C)([OH:3])[O:2][H:9]';
  s.frames[6].species[0].smiles = 'CC[O:4][C:1](C)=[O:2]';
  const r = verifyMechanism(s);
  assert.equal(r.ok, true, JSON.stringify(errors(r)));
  assert.equal(r.summary.warnings, 0);
  assert.equal(r.summary.total, verifyMechanism(fischer).summary.total);
});

test('1,2-氢迁移：to: [c:3, c:2] 正确；旧写法 to: "c:2" 报歧义；错误产物不通过', () => {
  const right = [{ id: 'd', smiles: 'C[C+:1](C)[CH2:2][H:3]' }];
  const alkene = [{ id: 'd', smiles: 'C[C:1](C)=[CH2:2]' }, { id: 'h', smiles: '[H+:3]' }];
  assert.equal(verifyMechanism(hshift(['c:3', 'c:2'], right)).ok, true);
  assert.equal(verifyMechanism(hshift(['c:2', 'c:3'], right)).ok, true);
  assert.equal(verifyMechanism(hshift(['c:3', 'c:2'], alkene)).ok, false);
  const old = verifyMechanism(hshift('c:2', right));
  assert.equal(old.ok, false);
  assert.ok(errors(old).some(c => c.name === '箭头 1 的去向' && /歧义/.test(c.detail)));
  assert.equal(verifyMechanism(hshift('c:2', alkene)).ok, false);
});

test('键 → 键：必须与源键共用一个原子', () => {
  const e2 = to => two(
    { species: [{ id: 'oh', smiles: '[OH-:1]' }, { id: 'et', smiles: '[H:4][CH2:3][CH2:2][Br:5]' }], arrows: [{ from: 'oh:1', to: 'et:4' }, { from: ['et:4', 'et:3'], to }, { from: ['et:2', 'et:5'], to: 'et:5' }] },
    { species: [{ id: 'w', smiles: '[OH:1][H:4]' }, { id: 'ene', smiles: '[CH2:3]=[CH2:2]' }, { id: 'br', smiles: '[Br-:5]' }] },
  );
  assert.equal(verifyMechanism(e2(['et:3', 'et:2'])).ok, true);
  const far = verifyMechanism(e2(['et:2', 'et:5']));
  assert.ok(errors(far).some(c => c.name === '箭头 2 的去向' && /公共原子/.test(c.detail)));
  const sameBond = verifyMechanism(e2(['et:3', 'et:4']));
  assert.ok(errors(sameBond).some(c => c.name === '箭头 2 的去向' && /同一根键/.test(c.detail)));
});

// ───────── (2) 电子对去向 ─────────
test('异裂箭头指反（SN1 / SN2 / 酸碱）不再通过，并提示应指向哪一端', () => {
  assert.equal(verifyMechanism(sn1('a:2')).ok, true);
  const r1 = verifyMechanism(sn1('a:1'));
  assert.equal(r1.ok, false);
  assert.match(ledgerCheck(r1).detail, /C1：箭头推出非键电子 \+2，下一帧是 \+0/);
  assert.match(ledgerCheck(r1).detail, /箭头应指向 a:2/);
  assert.equal(verifyMechanism(sn2('mebr:3')).ok, true);
  assert.equal(verifyMechanism(sn2('mebr:2')).ok, false);
  const ab = leave => two(
    { species: [{ id: 'n', smiles: '[NH3:1]' }, { id: 'h3o', smiles: '[H:2][OH2+:3]' }], arrows: [{ from: 'n:1', to: 'h3o:2' }, { from: ['h3o:2', 'h3o:3'], to: leave }] },
    { species: [{ id: 'nh4', smiles: '[H:2][NH3+:1]' }, { id: 'w', smiles: '[OH2:3]' }] },
  );
  assert.equal(verifyMechanism(ab('h3o:3')).ok, true);
  assert.equal(verifyMechanism(ab('h3o:2')).ok, false);
});

test('成对箭头画出两个自由基：电子账报错，自由基报提醒', () => {
  const r = verifyMechanism(peroxide([{ from: ['p:1', 'p:2'], to: 'p:1' }], RADICALS));
  assert.equal(r.ok, false);
  assert.match(ledgerCheck(r).detail, /O1：箭头推出非键电子 \+2，下一帧是 \+1/);
  assert.match(ledgerCheck(r).detail, /kind: "single"/);
  assert.equal(warnings(r).filter(c => /自由基/.test(c.name)).length, 2);
  // 同样的箭头画成离子：通过
  assert.equal(verifyMechanism(peroxide([{ from: ['p:1', 'p:2'], to: 'p:1' }], [{ id: 'a', smiles: 'C[O-:1]' }, { id: 'b', smiles: 'C[O+:2]' }])).ok, true);
  // 用两根单电子箭头画均裂：通过，且不报自由基
  const homo = verifyMechanism(peroxide([{ from: ['p:1', 'p:2'], to: 'p:1', kind: 'single' }, { from: ['p:1', 'p:2'], to: 'p:2', kind: 'single' }], RADICALS));
  assert.equal(homo.ok, true, JSON.stringify(errors(homo)));
  assert.equal(homo.summary.warnings, 0, JSON.stringify(warnings(homo)));
});

test('没被箭头碰到的原子不许变：隐含氢悄悄挪位会被抓出', () => {
  const spec = two(
    { species: [{ id: 'c', smiles: 'C[CH:1](C)[CH2+:2]' }, { id: 'w', smiles: '[OH2:5]' }, { id: 'h3o', smiles: '[H:9][OH2+:6]' }], arrows: [{ from: 'w:5', to: 'h3o:9' }, { from: ['h3o:9', 'h3o:6'], to: 'h3o:6' }] },
    { species: [{ id: 'c', smiles: 'C[C+:1](C)[CH3:2]' }, { id: 'h3o', smiles: '[H:9][OH2+:5]' }, { id: 'w', smiles: '[OH2:6]' }] },
  );
  const r = verifyMechanism(spec);
  assert.equal(r.ok, false);
  assert.ok(r.checks.some(c => /守恒/.test(c.name) && c.ok), '守恒应通过，问题只在箭头');
  const d = ledgerCheck(r).detail;
  assert.match(d, /C1：与未编号原子 \/ 隐含氢之间的键级和变了 -1（氢数 1 → 0）/);
  assert.match(d, /C2：与未编号原子 \/ 隐含氢之间的键级和变了 \+1（氢数 2 → 3）/);
});

test('一帧没画箭头、下一帧却变了：提醒；checkArrows: false 可关掉', () => {
  const spec = two({ species: [{ id: 'c', smiles: 'C[CH:1](C)[CH2+:2]' }] }, { species: [{ id: 'c', smiles: 'C[C+:1](C)[CH3:2]' }] });
  const r = verifyMechanism(spec);
  assert.equal(r.ok, true);
  assert.ok(warnings(r).some(c => /弯箭头电子账/.test(c.name) && /没有画弯箭头/.test(c.detail)));
  spec.frames[0].checkArrows = false;
  assert.equal(verifyMechanism(spec).summary.warnings, 0);
});

test('箭头涉及没有映射号的原子：保留原来的提醒，跳过电子去向对照', () => {
  const spec = two(
    { species: [{ id: 'oh', smiles: '[OH-]' }, { id: 'mebr', smiles: '[CH3:2][Br:3]' }], arrows: [{ from: 'oh#0', to: 'mebr:2' }, { from: ['mebr:2', 'mebr:3'], to: 'mebr:3' }] },
    { species: [{ id: 'p', smiles: '[CH3:2]O' }, { id: 'br', smiles: '[Br-:3]' }] },
  );
  const r = verifyMechanism(spec);
  assert.equal(r.ok, true, JSON.stringify(errors(r)));
  assert.ok(warnings(r).some(c => /没有映射号/.test(c.detail) && /电子对去向/.test(c.detail)));
});

test('出发点：同一原子的孤对不够分、键不存在、kind 写错', () => {
  const twice = two(
    { species: [{ id: 'n', smiles: '[NH3:1]' }, { id: 'a', smiles: '[H:2][OH2+:3]' }, { id: 'b', smiles: '[H:4][OH2+:5]' }], arrows: [{ from: 'n:1', to: 'a:2' }, { from: 'n:1', to: 'b:4' }] },
    { species: [{ id: 'x', smiles: '[NH3:1]' }] },
  );
  assert.ok(errors(verifyMechanism(twice)).some(c => /出发的电子/.test(c.name) && /要拿走 4 个/.test(c.detail)));
  const kind = clone(fischer);
  kind.frames[0].arrows[0].kind = 'radical';
  assert.ok(errors(verifyMechanism(kind)).some(c => c.name === '箭头 1' && /kind/.test(c.detail)));
  const self = clone(fischer);
  self.frames[0].arrows[0].to = 'acid:2';
  assert.ok(errors(verifyMechanism(self)).some(c => c.name === '箭头 1 的去向'));
});

test('单电子箭头帧：逐个电子推算，不把自由基当问题', () => {
  const spec = { title: 't', frames: [
    { species: [{ id: 'br', smiles: '[Br:1]' }, { id: 'ene', smiles: '[CH2:2]=[CH2:3]' }], arrows: [{ from: 'br:1', to: ['br:1', 'ene:2'], kind: 'single' }, { from: ['ene:2', 'ene:3'], to: ['ene:2', 'br:1'], kind: 'single' }, { from: ['ene:2', 'ene:3'], to: 'ene:3', kind: 'single' }] },
    { species: [{ id: 'r', smiles: '[Br:1][CH2:2][CH2:3]' }] },
  ] };
  const r = verifyMechanism(spec);
  assert.equal(r.ok, true, JSON.stringify(errors(r)));
  assert.equal(r.summary.warnings, 0, JSON.stringify(warnings(r)));
  assert.match(ledgerCheck(r).detail, /单电子箭头已逐个电子推算；键级变化与箭头一致：Br1–C2 \+1，C2–C3 -1；电子去向一致：Br1 -1，C3 \+1/);
});

test('同一帧映射号重复：报错，且不再按第一个匹配去猜', () => {
  const s = clone(fischer);
  s.frames[0].species[0].smiles = 'CC[O:4][H:9]';
  const r = verifyMechanism(s);
  assert.ok(errors(r).some(c => c.name === '第 1 帧映射号' && /映射号 9 出现了 2 次/.test(c.detail)));
});

test('坏的 hidden / enter 不让核验崩溃', () => {
  const s = clone(fischer);
  s.frames[1].hidden = [{ smiles: 'C(' }];
  assert.doesNotThrow(() => verifyMechanism(s));
  assert.ok(errors(verifyMechanism(s)).some(c => /隐藏物种/.test(c.name)));
  const t = clone(fischer);
  t.frames[1].enter = ['C1CC'];
  assert.ok(errors(verifyMechanism(t)).some(c => /守恒/.test(c.name) && /无法解析/.test(c.detail)));
});

// ───────── (3) 绘图失败 / NaN：报告不通过，页面不显示“核验通过” ─────────
test('空分子、非数值坐标、坏的 at：核验不通过，页面显示“核验未通过”', () => {
  const empty = { title: 't', frames: [{ species: [{ id: 'x', mol: { atoms: [], bonds: [] } }] }] };
  assert.ok(validateSpec(empty).some(e => /没有原子/.test(e)));
  const coord = { title: 't', frames: [{ species: [{ id: 'x', mol: { atoms: [{ el: 'C', h: 3, x: 'left', y: 0 }, { el: 'O', h: 1, x: 1, y: 0 }], bonds: [{ a: 0, b: 1 }] } }] }] };
  const at = { title: 't', frames: [{ species: [{ id: 'x', smiles: 'CCO', at: ['a', 0] }] }] };
  for (const spec of [empty, coord, at]) {
    const r = verifyMechanism(spec);
    assert.equal(r.ok, false);
    const html = buildPage(spec, { report: r });
    assert.doesNotMatch(html, /核验通过/);
    assert.match(html, /核验未通过/);
    const svgs = html.match(/<svg[\s\S]*?<\/svg>/g) || [];
    for (const svg of svgs) assert.doesNotMatch(svg.match(/<svg[^>]*>/)[0], /NaN|Infinity/);
  }
  assert.ok(verifyMechanism(coord).checks.some(c => c.name === '绘制' && /不是有限数/.test(c.detail)));
});

test('页面不只信 report.ok：图里有 NaN 或绘制失败时不显示“核验通过”', () => {
  const r = verifyMechanism(fischer);
  assert.match(buildPage(fischer, { report: r }), /✓ 核验通过/);
  const forged = clone(r);
  forged.frames[2].svg = forged.frames[2].svg.replace(/viewBox="[^"]*"/, 'viewBox="NaN NaN Infinity -Infinity"');
  const html = buildPage(fischer, { report: forged });
  assert.doesNotMatch(html, /核验通过/);
  assert.match(html, /页面检查未通过/);
  assert.doesNotMatch(html, /viewBox="NaN/);
  const broken = clone(r);
  broken.frames[1].error = '画不出来'; broken.frames[1].svg = '';
  assert.doesNotMatch(buildPage(fischer, { report: broken }), /核验通过/);
});

test('标签里的 NaNH₂ / Infinity 不算坏坐标', () => {
  const spec = { title: 'NaNH₂', frames: [{ title: 'NaNH₂ 去质子', species: [{ id: 'nh2', smiles: '[NH2-]', label: 'NaNH₂' }, { id: 'na', smiles: '[Na+]', label: 'Infinity' }] }] };
  const r = verifyMechanism(spec);
  assert.equal(r.ok, true, JSON.stringify(errors(r)));
  assert.match(buildPage(spec, { report: r }), /✓ 核验通过/);
});

test('仓库全部 spec 专题：0 错误 0 提醒、图形有效且页面零在线资源', () => {
  const ids = specTopics(path.join(here, '..'));
  assert.ok(ids.length >= 19, `只找到 ${ids.length} 个带规格的专题`);
  for (const id of ids) {
    const spec = JSON.parse(fs.readFileSync(path.join(here, '..', 'topics', id, 'spec.json'), 'utf8'));
    const r = verifyMechanism(spec);
    assert.equal(r.ok, true, `${id}: ${JSON.stringify(errors(r))}`);
    assert.equal(r.summary.errors, 0, id);
    assert.equal(r.summary.warnings, 0, `${id}: ${JSON.stringify(warnings(r))}`);
    const html = buildPage(spec, { report: r, homeUrl: '../../index.html' });
    assert.deepEqual(externalResources(html), [], id);
    assert.match(html, /✓ 核验通过/, id);
  }
});
