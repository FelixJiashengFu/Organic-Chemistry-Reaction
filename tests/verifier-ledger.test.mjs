// 机理核验 v2.5.0：单电子（鱼钩）箭头的半键账、金属 d 电子、没有编号的部分、最后一帧的箭头、一步成环、跳过的核验与 coverage。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyMechanism, buildPage, analyze, checkReaction, atomElectrons, toMol, writeSmiles, sssr, ChemError } from '../core/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const load = id => JSON.parse(fs.readFileSync(path.join(here, '..', 'topics', id, 'spec.json'), 'utf8'));
const TOPICS = ['fischer-esterification', 'aldol-condensation', 'eas-bromination', 'diels-alder', 'alkene-hbr-addition'];

const p = (from, to) => ({ from, to });
const h = (from, to, more = {}) => ({ from, to, kind: 'single', ...more });
const frame = (species, arrows, more = {}) => ({ species: Object.entries(species).map(([id, s]) => (typeof s === 'string' ? { id, smiles: s } : { id, mol: s })), ...(arrows && { arrows }), ...more });
const spec = (...frames) => ({ title: 't', frames });
const at = (r, level) => r.checks.filter(c => !c.ok && c.level === level);
const why = r => JSON.stringify(r.checks.filter(c => !c.ok), null, 1);
const ledger = r => r.checks.find(c => /弯箭头电子账/.test(c.name));
const clean = (s, what) => { const r = verifyMechanism(s); assert.ok(r.ok && !r.summary.warnings && !r.summary.skipped, `${what}：${why(r)}`); assert.equal(r.coverage.complete, true, what); return r; };

test('隔帧重新使用的映射号仍须保持元素和同位素，关闭守恒不能让示踪原子互换', () => {
  const a = frame({ x: '[13CH4:1].[CH4:2].[OH2:3]' }), gap = frame({ x: 'O.C.[13CH4]' });
  const swapped = '[13CH4:2].[CH4:1].[OH2:3]';
  clean(spec(a, gap, frame({ x: '[OH2:3].[CH4:2].[13CH4:1]' })), '中途省略编号、重新排序');
  for (const s of [
    spec(a, gap, frame({ x: swapped })),
    spec(a, gap, frame({ x: '[OH2:1].[CH4:2].[13CH4:3]' })),
    spec(a, frame({ x: swapped }, null, { conserve: false })),
  ]) {
    const r = verifyMechanism(s);
    assert.equal(r.ok, false);
    assert.ok(at(r, 'error').some(c => c.code === 'map_identity' && c.name === '映射号 1' && /13C/.test(c.detail)), why(r));
  }
});

test('隐藏和进出场物种同样核对价层与编号，不让重复编号覆盖已画原子的账', () => {
  const water = frame({ w: '[OH2:1]' });
  for (const role of ['hidden', 'enter', 'exit']) {
    const verify = value => {
      const f = frame({ w: '[OH2:1]' }, null, { [role]: [value], conserve: false });
      return verifyMechanism(role === 'hidden' ? spec(f) : spec(water, f));
    };
    assert.ok(at(verify('[CH5]'), 'error').some(c => /电子账/.test(c.name)), role);
    const duplicate = verify('[OH2:1]');
    assert.ok(at(duplicate, 'error').some(c => /映射号 1/.test(c.detail)), role);
    if (role !== 'hidden') assert.ok(duplicate.coverage.skipped.some(x => x.reason === 'duplicate_maps'));
  }
  clean(spec(water, frame({ w: '[OH2:1]', c: '[13CH4:2]' }, null, { enter: ['[13CH4:2]'] }),
    frame({ w: '[OH2:1]' }, null, { exit: ['[13CH4:2]'] })), '正常进出场');
  const changed = verifyMechanism(spec(frame({ w: 'O', c: '[CH4:2]' }),
    frame({ w: 'O' }, null, { exit: ['[CH4:2]'] }),
    frame({ w: 'O', c: '[13CH4:2]' }, null, { enter: ['[13CH4:2]'] })));
  const issue = at(changed, 'error').find(c => c.code === 'map_identity');
  assert.equal(issue.frame, 2);
  assert.match(issue.detail, /第 2 帧 exit.*第 3 帧 enter/);
});

test('隐藏或离场的同种离子不能互换电子去向，即使总电荷和所有分子式仍守恒', () => {
  const split = frame({ b: '[Br:1][Br:2]', w: 'O' }, [p(['b:1', 'b:2'], 'b:1')]);
  for (const role of ['hidden', 'exit']) {
    const step = products => spec(split, frame({ w: 'O' }, null, { [role]: products }));
    clean(step(['[Br+:2]', '[Br-:1]']), role);
    const wrong = verifyMechanism(step(['[Br+:1]', '[Br-:2]']));
    assert.ok(wrong.checks.some(c => /守恒/.test(c.name) && c.ok));
    assert.equal(ledger(wrong).level, 'error');
    assert.match(ledger(wrong).detail, /Br1.*非键电子.*Br2.*箭头应指向 b:2/);
  }
});

test('显式三线态卡宾的两个单电子不能用一根孤对箭头给出', () => {
  const carbene = radical => ({ atoms: [{ el: 'C', h: 2, map: 1, radical }], bonds: [] });
  const donate = n => spec(frame({ c: carbene(n), acid: '[H+:2]' }, [p('c:1', 'acid:2')]), frame({ x: '[CH2+:1][H:2]' }));
  clean(donate(0), '单线态卡宾');
  assert.ok(at(verifyMechanism(donate(2)), 'error').some(c => /2 个单电子、0 对孤对电子/.test(c.detail)));
  clean(spec(frame({ c: carbene(2), x: '[H:2]', y: '[H:3]' }, [
    h('c:1', 'x:2'), h('x:2', 'c:1'), h('c:1', 'y:3'), h('y:3', 'c:1'),
  ]), frame({ x: '[H:2][CH2:1][H:3]' })), '单电子可以分别参与成键');
});

// ───────── 单电子箭头 ─────────
const ME = { me: '[CH3:1][H:2]', cl: '[Cl:3]' };
const ABSTRACT = [h('cl:3', ['cl:3', 'me:2']), h(['me:1', 'me:2'], ['me:2', 'cl:3']), h(['me:1', 'me:2'], 'me:1')];
const BR2 = { b: '[Br:1][Br:2]' };
const HOMOLYSIS = [h(['b:1', 'b:2'], 'b:1'), h(['b:1', 'b:2'], 'b:2')];
const PROPENE = { br: '[Br:1]', p: '[CH2:2]=[CH:3]C' };
const ADDITION = [h('br:1', ['br:1', 'p:2']), h(['p:2', 'p:3'], ['p:2', 'br:1']), h(['p:2', 'p:3'], 'p:3')];

test('单电子箭头：正确的均裂、夺氢、加成、偶合、烯丙基共振全部核对通过', () => {
  for (const [what, s] of Object.entries({
    均裂: spec(frame(BR2, HOMOLYSIS), frame({ x: '[Br:1]', y: '[Br:2]' })),
    夺氢: spec(frame(ME, ABSTRACT), frame({ r: '[CH3:1]', h: '[H:2][Cl:3]' })),
    加成: spec(frame(PROPENE, ADDITION), frame({ r: '[Br:1][CH2:2][CH:3]C' })),
    偶合: spec(frame({ a: '[CH3:1]', b: '[CH3:2]' }, [h('a:1', ['a:1', 'b:2']), h('b:2', ['b:2', 'a:1'])]), frame({ e: '[CH3:1][CH3:2]' })),
    烯丙基共振: spec(frame({ a: '[CH2:1][CH:2]=[CH2:3]' }, [h('a:1', ['a:1', 'a:2']), h(['a:2', 'a:3'], ['a:2', 'a:1']), h(['a:2', 'a:3'], 'a:3')]), frame({ a: '[CH2:1]=[CH:2][CH2:3]' })),
  })) assert.match(ledger(clean(s, what)).detail, /单电子箭头已逐个电子推算/, what);
});

test('单电子箭头：产物、位置、电荷或箭头数不对的步骤一律报错', () => {
  const cases = {
    '夺氢箭头，却画成 CH₃Cl + H·': spec(frame(ME, ABSTRACT), frame({ r: '[CH3:1][Cl:3]', h: '[H:2]' })),
    '夺氢少一根鱼钩': spec(frame(ME, ABSTRACT.slice(0, 2)), frame({ r: '[CH3:1]', h: '[H:2][Cl:3]' })),
    '夺氢没有 Cl· 的箭头': spec(frame(ME, ABSTRACT.slice(1)), frame({ r: '[CH3:1]', h: '[H:2][Cl:3]' })),
    '均裂箭头，却画成离子': spec(frame(BR2, HOMOLYSIS), frame({ x: '[Br+:1]', y: '[Br-:2]' })),
    '均裂只画一根': spec(frame(BR2, HOMOLYSIS.slice(1)), frame({ x: '[Br:1]', y: '[Br:2]' })),
    '两个电子都给了一端': spec(frame(BR2, [HOMOLYSIS[0], HOMOLYSIS[0]]), frame({ x: '[Br:1]', y: '[Br:2]' })),
    '自由基画错了碳': spec(frame(PROPENE, ADDITION), frame({ r: '[CH2:2][CH:3]([Br:1])C' })),
    '同时悄悄加了水': spec(frame({ ...BR2, e: '[CH2:3]=[CH2:4]', w: '[H:6][OH:5]' }, HOMOLYSIS), frame({ x: '[Br:1]', y: '[Br:2]', z: '[H:6][CH2:3][CH2:4][OH:5]' })),
  };
  for (const [what, s] of Object.entries(cases)) {
    const r = verifyMechanism(s);
    assert.equal(r.ok, false, what);
    assert.equal(ledger(r).level, 'error', `${what}：${why(r)}`);
  }
  const one = verifyMechanism(cases['均裂只画一根']);
  assert.match(ledger(one).detail, /Br1–Br2：单电子箭头只移动了 1 个电子.*还缺一根单电子箭头/);
  // 已经在用单电子箭头，就不再提示“均裂请用单电子箭头”
  assert.doesNotMatch(ledger(one).detail, /均裂请画两根/);
});

test('少一根鱼钩：产物画进 hidden、丢了映射号或根本没编号，照样报错', () => {
  const one = [HOMOLYSIS[0]], split = [p(['b:1', 'b:2'], 'b:1')];
  for (const [what, s] of Object.entries({
    '下一帧不写映射号': spec(frame(BR2, one), frame({ x: '[Br]', y: '[Br]' })),
    '两个产物都在 hidden 里': spec(frame({ ...BR2, w: 'O' }, one), frame({ w: 'O' }, null, { hidden: ['[Br:1]', '[Br:2]'] })),
    '全程没有映射号': spec(frame({ b: '[Br][Br]' }, [h(['b#0', 'b#1'], 'b#0')]), frame({ x: '[Br]', y: '[Br]' })),
  })) {
    const r = verifyMechanism(s);
    assert.equal(r.ok, false, what);
    assert.match(ledger(r).detail, /Br\S+–Br\S+：单电子箭头只移动了 1 个电子.*还缺一根/, what);
    assert.doesNotMatch(why(r), /与下一帧一致/, what);
    assert.equal(r.coverage.complete, false, what);
  }
  // 对照：同样的写法，箭头画全就通过
  clean(spec(frame(BR2, HOMOLYSIS), frame({ x: '[Br]', y: '[Br]' })), '均裂、不写映射号');
  clean(spec(frame({ ...BR2, w: 'O' }, split), frame({ w: 'O' }, null, { hidden: ['[Br-:1]', '[Br+:2]'] })), '异裂、产物隐藏');
});

test('单电子转移 transfer：原子 → 原子不成键；写法不对就报错', () => {
  const K = { na: '[Na:1]', k: 'C[C:2](=[O:3])C' }, KETYL = { na: '[Na+:1]', k: 'C[C:2]([O-:3])C' }, push = p(['k:2', 'k:3'], 'k:3');
  clean(spec(frame(K, [h('na:1', 'k:2', { transfer: true }), push]), frame(KETYL)), 'Na → 酮');
  assert.equal(verifyMechanism(spec(frame(K, [h('na:1', 'k:2'), push]), frame(KETYL))).ok, false, '不写 transfer 就是在成键');
  // 从 π 键拿走一个电子（单电子氧化）：键 → 别处的原子，另一个电子留在碳上
  clean(spec(frame({ a: '[CH2:1]=[CH:2]OC', ce: '[Ce+4:3]' }, [h(['a:1', 'a:2'], 'ce:3', { transfer: true }), h(['a:1', 'a:2'], 'a:1')]), frame({ a: '[CH2:1][CH+:2]OC', ce: '[Ce+3:3]' })), 'π 键 → Ce(IV)');
  for (const [bad, re] of [
    [{ from: 'na:1', to: 'k:2', transfer: true }, /只用于 kind: "single"/],
    [h('na:1', 'k:2', { transfer: 'yes' }), /transfer 只能是 true \/ false/],
    [h('na:1', ['na:1', 'k:2'], { transfer: true }), /to 必须是一个原子/],
    [h('na:1', 'na:1', { transfer: true }), /to 必须是一个原子/],
  ]) assert.ok(at(verifyMechanism(spec(frame(K, [bad, push]), frame(KETYL))), 'error').some(c => re.test(c.detail)), String(re));
});

test('有来历的自由基原样留到只有成对箭头的帧里，不再提醒；凭空出现的照样提醒', () => {
  const s = spec(
    frame({ ...BR2, oh: '[OH-:5]', m: '[CH3:6][Cl:7]' }, HOMOLYSIS),
    frame({ x: '[Br:1]', y: '[Br:2]', oh: '[OH-:5]', m: '[CH3:6][Cl:7]' }),
    frame({ x: '[Br:1]', y: '[Br:2]', oh: '[OH-:5]', m: '[CH3:6][Cl:7]' }, [p('oh:5', 'm:6'), p(['m:6', 'm:7'], 'm:7')]),
    frame({ x: '[Br:1]', y: '[Br:2]', p: '[OH:5][CH3:6]', c: '[Cl-:7]' }),
  );
  clean(s, '旁观的 Br·');
  const loose = verifyMechanism(spec(frame({ x: '[Br:1]', oh: '[OH-:5]', m: '[CH3:6][Cl:7]' }, [p('oh:5', 'm:6'), p(['m:6', 'm:7'], 'm:7')]), frame({ x: '[Br:1]', p: '[OH:5][CH3:6]', c: '[Cl-:7]' })));
  assert.equal(at(loose, 'warning').filter(c => /自由基/.test(c.name)).length, 2);
});

// ───────── 没有编号的部分 ─────────
const SN2 = [p('n:3', 's:1'), p(['s:1', 's:2'], 's:2')];
const rest = r => r.checks.find(c => c.code === 'unmapped_changed');

test('没有编号的骨架悄悄变了 → 错误，并点名物种', () => {
  const iso = verifyMechanism(spec(frame({ s: 'CCC[CH2:1][Br:2]', n: '[OH-:3]' }, SN2), frame({ x: 'CC(C)[CH2:1][OH:3]', y: '[Br-:2]' })));
  assert.equal(iso.ok, false);
  assert.equal(rest(iso).level, 'error');
  assert.match(rest(iso).detail, /物种 s 的 C3H7（连在 1 号原子上）；后一帧画的是 物种 x 的 C3H7/);
  const swap = verifyMechanism(spec(frame({ a: 'C[C:1](=[O:2])Cl', b: 'CC[NH2:3]' }, [p('b:3', 'a:1'), p(['a:1', 'a:2'], 'a:2')]), frame({ x: 'CC[C:1]([O-:2])(Cl)[NH2+:3]C' })));
  assert.equal(rest(swap).level, 'error');
  // WL 着色分不开的一对（十氢萘 / 双环戊基）也要分开
  const wl = verifyMechanism(spec(frame({ s: '[CH3:1][Br:2]', n: '[OH-:3]', z: 'C1CCC2CCCCC2C1' }, SN2), frame({ x: '[CH3:1][OH:3]', y: '[Br-:2]', z: 'C1CCCC1C1CCCC1' })));
  assert.equal(rest(wl).level, 'error');
  clean(spec(frame({ s: 'CCC[CH2:1][Br:2]', n: '[OH-:3]' }, SN2), frame({ x: 'CCC[CH2:1][OH:3]', y: '[Br-:2]' })), '骨架不变');
});

test('没有编号的部分只差氢或电荷 → 提醒；这一步没画箭头时骨架变化也只提醒', () => {
  const pt = verifyMechanism(spec(frame({ s: '[CH3:1][Br:2]', n: '[OH-:3]', a: 'CC(=O)[O-]', b: '[NH4+]' }, SN2), frame({ x: '[CH3:1][OH:3]', y: '[Br-:2]', a: 'CC(=O)O', b: 'N' })));
  assert.equal(pt.ok, true);
  assert.equal(rest(pt).level, 'warning');
  assert.match(rest(pt).detail, /C2H3O2−.*H4N\+.*C2H4O2.*H3N/);
  assert.equal(rest(verifyMechanism(spec(frame({ a: 'CCCO' }), frame({ a: 'CC(C)O' })))).level, 'warning');
  // 离子式与共价式只是两种画法，不算骨架变化
  assert.equal(rest(verifyMechanism(spec(frame({ s: '[CH3:1][Br:2]', n: '[OH-:3]', z: 'CO[Na]' }, SN2), frame({ x: '[CH3:1][OH:3]', y: '[Br-:2]', z: 'C[O-]', w: '[Na+]' })))).level, 'warning');
});

test('同一套结构换写法不算变化：原子顺序、芳环的单双键排法、丢掉的映射号、显式氢、画出与隐藏', () => {
  let seed = 11;
  const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  const rewrite = s => {
    const m = toMol(s.smiles ?? s.mol), n = m.atoms.length, order = [...Array(n).keys()];
    // 全部未编号的六元芳环换另一种凯库勒式
    if (rnd(2)) for (const r of sssr(m)) if (r.length === 6 && r.every(i => m.atoms[i].map == null)) {
      const ring = r.map((a, k) => m.bonds.find(b => (b.a === a && b.b === r[(k + 1) % 6]) || (b.b === a && b.a === r[(k + 1) % 6])));
      if (ring.every((b, k) => b.order === (k % 2 ? 2 : 1)) || ring.every((b, k) => b.order === (k % 2 ? 1 : 2))) ring.forEach(b => { b.order = 3 - b.order; });
    }
    for (let i = n - 1; i > 0; i--) { const j = rnd(i + 1); [order[i], order[j]] = [order[j], order[i]]; }
    const inv = []; order.forEach((o, k) => { inv[o] = k; });
    return { ...s, mol: undefined, smiles: writeSmiles({ atoms: order.map((o, idx) => ({ ...m.atoms[o], idx })), bonds: m.bonds.map(b => ({ ...b, a: inv[b.a], b: inv[b.b] })) }) };
  };
  for (const id of TOPICS) {
    const s = load(id), total = verifyMechanism(s).summary.total;
    for (let k = 0; k < 6; k++) {
      const t = structuredClone(s);
      for (const f of t.frames) f.species = f.species.map(rewrite);
      assert.equal(clean(t, `${id} 改写 ${k}`).summary.total, total, id);
    }
  }
  const PH = { s: 'c1ccc(C)cc1[CH2:1][Br:2]', n: '[OH-:3]' };
  clean(spec(frame(PH, SN2), frame({ x: 'C1(C)=CC=CC(=C1)[CH2:1][OH:3]', y: '[Br-:2]' })), '芳香 / 凯库勒');
  clean(spec(frame(PH, SN2), frame({ x: 'c1ccc(C)cc1CO', y: '[Br-]' })), '下一帧不再写映射号');
  clean(spec(frame({ ...PH, w: '[H]O[H]' }, SN2), frame({ x: 'c1ccc(C)cc1[CH2:1][OH:3]' }, null, { hidden: ['[Br-]', 'O'] })), '显式氢、隐藏物种');
  // 映射号丢了，产物又画错：以前没有可对照的原子就放过了
  assert.equal(verifyMechanism(spec(frame({ s: '[CH3:1][CH2:4][Br:2]', n: '[OH-:3]' }, SN2.map(a => structuredClone(a))), frame({ x: 'COC', y: '[Br-]' }))).ok, false);
});

test('箭头涉及没有映射号的原子：仍提醒去编号，但整帧的分子图照样比对', () => {
  const s = prod => verifyMechanism(spec(frame({ a: 'CC[Br]', b: '[OH-:1]' }, [p('b:1', 'a#1'), p(['a#1', 'a#2'], 'a#2')]), frame({ x: prod, y: '[Br-]' })));
  const note = r => at(r, 'warning').find(c => /没有映射号/.test(c.detail)).detail;
  assert.match(note(s('CC[OH:1]')), /按箭头推出的结构与下一帧一致/);
  assert.match(note(s('C[OH+:1][CH2-]')), /按箭头推出的结构与下一帧对不上，.*C2H6O/);
  assert.equal(s('C[OH+:1][CH2-]').coverage.complete, false);
});

test('一根箭头碰到没有编号的原子时，它对有编号的键的作用照样计入', () => {
  // OH⁻ 夺 α-H：C1–H3 → C1=C2，C2 没有编号。以前整根箭头作废，C1–H3 断开就成了“箭头没有交代”，正确的步骤报错
  const s = (from, prod) => verifyMechanism(spec(frame({ oh: '[OH-:4]', k: '[H:3][CH2:1]C(C)=[O:5]' }, [p('oh:4', 'k:3'), p(['k:1', 'k:3'], ['k:1', 'k#2']), p(['k#2', from], from)]), frame({ w: '[H:3][OH:4]', e: prod })));
  const good = s('k:5', '[CH2:1]=C(C)[O-:5]');
  assert.deepEqual([good.ok, good.summary.errors, good.summary.warnings], [true, 0, 1], why(good));
  assert.match(at(good, 'warning')[0].detail, /按箭头推出的结构与下一帧一致/);
  assert.equal(s('k:5', '[CH3:1]C(=[CH-])[O:5]').ok, false, 'C1–H3 与 C1 的氢数对不上');
});

// ───────── 最后一帧的箭头 ─────────
test('最后一帧的箭头：推出的结构价层不成立 → 错误；成立也记作没有核对', () => {
  const five = verifyMechanism(spec(frame({ s: '[CH4:1]', n: '[OH-:2]' }, [p('n:2', ['n:2', 's:1'])])));
  assert.equal(five.ok, false);
  assert.match(at(five, 'error')[0].detail, /物种 s 的 C1：价层 10 个电子，超过 8/);
  const fine = verifyMechanism(spec(frame({ s: '[CH3:1][Br:2]', n: '[OH-:3]' }, SN2)));
  assert.equal(fine.ok, true);
  assert.equal(fine.summary.skipped, 1);
  assert.match(at(fine, 'skipped')[0].detail, /没有下一帧可对照：按箭头推出 .*CH4O.*Br−/);
  assert.deepEqual(fine.coverage.steps, [{ from: 1, to: null, parse: 'checked', atoms: 'checked', arrowBonds: 'skipped', arrowElectrons: 'skipped' }]);
  assert.equal(verifyMechanism(spec(frame(BR2, HOMOLYSIS.slice(1)))).ok, false, '半根键');
});

// ───────── 金属 ─────────
test('金属按 d 电子数查：d⁰ 给不出孤对，形式电荷不能高过最高氧化态，氧化加成 / 还原消除照样通过', () => {
  const ti = verifyMechanism(spec(frame({ m: '[Ti+4:1]', s: '[CH3:2][Br:3]' }, [p('m:1', 's:2'), p(['s:2', 's:3'], 's:3')]), frame({ m: '[Ti+5:1][CH3:2]', y: '[Br-:3]' })));
  assert.ok(at(ti, 'error').some(c => /箭头 1 出发的电子/.test(c.name) && /只剩 0 个 d 电子/.test(c.detail)), why(ti));
  assert.ok(at(ti, 'error').some(c => /\+5 超过了 Ti 已知的最高氧化态 \+4/.test(c.detail)));
  assert.equal(analyze('[Zn+5]').ok, false);
  const PD = { m: '[Pd:1]', a: 'C[C:2](=C)[Br:3]' }, OA = [p('m:1', 'a:2'), p(['a:2', 'a:3'], ['a:3', 'm:1'])];
  clean(spec(frame(PD, OA), frame({ x: 'C[C:2](=C)[Pd:1][Br:3]' })), '氧化加成');
  clean(spec(frame({ m: '[CH3:1][Pd:2][CH3:3]' }, [p(['m:1', 'm:2'], ['m:1', 'm:3']), p(['m:2', 'm:3'], 'm:2')]), frame({ m: '[Pd:2]', x: '[CH3:1][CH3:3]' })), '还原消除');
  // 金属的电子去向也要对：Cr–O 电子对归了 Cr，它就得带负电荷
  const CR = { m: 'C[C:1](C)([H:5])[O:2][Cr:3](=O)(=O)O', w: '[OH2:4]' }, EL = [p('w:4', 'm:5'), p(['m:5', 'm:1'], ['m:1', 'm:2']), p(['m:2', 'm:3'], 'm:3')];
  clean(spec(frame(CR, EL), frame({ k: 'C[C:1](C)=[O:2]', h: '[H:5][OH2+:4]', m: '[Cr-:3](=O)(=O)O' })), '铬酸酯消除');
  const wrong = verifyMechanism(spec(frame(CR, EL), frame({ k: 'C[C:1](C)=[O:2]', h: '[H:5][OH2+:4]', m: '[Cr:3](=O)(=O)O' }, null, { conserve: false })));
  assert.match(ledger(wrong).detail, /Cr3（金属）/);
});

test('d 电子数：羰基、异腈、Fischer / N-杂环卡宾按 L 型配体计；常见配合物没有误报', () => {
  const d = s => { const m = toMol(s), i = m.atoms.findIndex((_, k) => atomElectrons(m, k).metal); return atomElectrons(m, i).dElectrons; };
  for (const [s, n] of [['[Pd]', 10], ['[Cu+]', 10], ['[Fe+3]', 5], ['[O-][Mn](=O)(=O)=O', 0], ['O=C=[Fe](=C=O)(=C=O)(=C=O)=C=O', 8], ['[O+]#C[Cr-6](C#[O+])(C#[O+])(C#[O+])(C#[O+])C#[O+]', 6],
    ['Cl[Ru](Cl)(=Cc1ccccc1)=C1N(C)CCN1C', 4], ['Cl[Pt-2](Cl)([NH3+])[NH3+]', 8], ['C[Cu-]C', 10], ['CC#[W](OC)(OC)OC', 0]]) {
    assert.equal(d(s), n, s);
    assert.deepEqual(analyze(s).issues.filter(x => x.level !== 'info'), [], s);
  }
  assert.ok(analyze('O=[Cr](=O)(=O)=O').issues.some(x => x.level === 'warning' && /超过了 Cr 的 6 个价层电子/.test(x.msg)));
});

// ───────── 偶数对电子一步绕成一圈 ─────────
test('一步成环的偶数对电子 → 提醒 forbidden_loop；允许的过程不提醒', () => {
  const loop = f => verifyMechanism(spec(f)).checks.find(c => c.code === 'forbidden_loop');
  const ENE = { a: '[CH2:1]=[CH2:2]', b: '[CH2:3]=[CH2:4]' }, TWO = [p(['a:1', 'a:2'], ['a:2', 'b:3']), p(['b:3', 'b:4'], ['b:4', 'a:1'])];
  for (const [what, f] of Object.entries({
    '[2+2]': frame(ENE, TWO),
    一步酯化: frame({ a: 'C[C:1](=[O:2])[O:3][H:7]', b: 'CC[O:4][H:6]' }, [p(['a:1', 'a:3'], ['a:3', 'b:6']), p(['b:4', 'b:6'], ['b:4', 'a:1'])]),
    'H₂ 直接加成': frame({ a: '[CH2:1]=[CH2:2]', b: '[H:3][H:4]' }, [p(['a:1', 'a:2'], ['a:1', 'b:3']), p(['b:3', 'b:4'], ['b:4', 'a:2'])]),
    '1,3-H 迁移': frame({ a: '[H:4][CH2:1][C:2](C)=[O:3]' }, [p(['a:1', 'a:4'], ['a:1', 'a:2']), p(['a:2', 'a:3'], ['a:3', 'a:4'])]),
  })) { const c = loop(f); assert.equal(c?.level, 'warning', what); assert.match(c.detail, /^2 对电子在 /, what); }
  for (const [what, f] of Object.entries({
    光化学: frame(ENE, TWO, { photochemical: true }),
    环丁烯开环: frame({ a: '[CH:1]1=[CH:2][CH2:3][CH2:4]1' }, [p(['a:3', 'a:4'], ['a:3', 'a:2']), p(['a:1', 'a:2'], ['a:1', 'a:4'])]),
    戊二烯正离子共振: frame({ a: '[CH2+:1][CH:2]=[CH:3][CH:4]=[CH2:5]' }, [p(['a:2', 'a:3'], ['a:2', 'a:1']), p(['a:4', 'a:5'], ['a:4', 'a:3'])]),
    '[1,7]-H': frame({ a: '[H:9][CH2:1][CH:2]=[CH:3][CH:4]=[CH:5][CH:6]=[CH2:7]' }, [p(['a:1', 'a:9'], ['a:1', 'a:2']), p(['a:2', 'a:3'], ['a:3', 'a:4']), p(['a:4', 'a:5'], ['a:5', 'a:6']), p(['a:6', 'a:7'], ['a:7', 'a:9'])]),
    '烯酮 [2+2]': frame({ a: '[CH2:1]=[C:2]=[O:5]', b: '[CH2:3]=[CH2:4]' }, [p(['a:1', 'a:2'], ['a:1', 'b:3']), p(['b:3', 'b:4'], ['b:4', 'a:2'])]),
    羧酸二聚体的双质子转移: frame({ a: 'C[C:1](=[O:2])[O:3][H:4]', b: 'C[C:5](=[O:6])[O:7][H:8]' }, [p(['a:1', 'a:2'], ['a:2', 'b:8']), p(['b:7', 'b:8'], ['b:7', 'b:5']), p(['b:5', 'b:6'], ['b:6', 'a:4']), p(['a:3', 'a:4'], ['a:3', 'a:1'])]),
    'Criegee 中间体的协同重排（Baeyer–Villiger）': frame({ c: 'C[C:1]([CH3:2])([O:3][H:4])[O:5][O:6][C:7](C)=[O:8]' }, [p(['c:3', 'c:4'], ['c:3', 'c:1']), p(['c:1', 'c:2'], ['c:2', 'c:5']), p(['c:5', 'c:6'], ['c:6', 'c:7']), p(['c:7', 'c:8'], ['c:8', 'c:4'])]),
    吡啶酮催化半缩醛开环: frame({ g: '[O:1]([H:2])[CH:3]1CCC[O:4]1', y: '[H:5][N:6]1C=CC=C[C:7]1=[O:8]' }, [p(['g:1', 'g:2'], ['g:1', 'g:3']), p(['g:3', 'g:4'], ['g:4', 'y:5']), p(['y:5', 'y:6'], ['y:6', 'y:7']), p(['y:7', 'y:8'], ['y:8', 'g:2'])]),
    '过氧酸环氧化（蝴蝶形过渡态）': frame({ a: 'C[C:1](=[O:2])[O:3][O:4][H:5]', b: '[CH2:6]=[CH2:7]' }, [p(['b:6', 'b:7'], ['b:6', 'a:4']), p(['a:3', 'a:4'], ['a:3', 'a:1']), p(['a:1', 'a:2'], ['a:2', 'a:5']), p(['a:4', 'a:5'], ['a:4', 'b:7'])]),
    硼氢化: frame({ b: '[H:1][BH2:2]', k: '[CH2:3]=[CH:4]C' }, [p(['k:3', 'k:4'], ['k:3', 'b:2']), p(['b:2', 'b:1'], ['b:1', 'k:4'])]),
  })) { assert.equal(loop(f), undefined, what); assert.equal(verifyMechanism(spec(f)).ok, true, what); }
});

// ───────── 跳过的核验与 coverage ─────────
test('checkArrows / conserve: false 不再悄悄少一项：记作 skipped，写明差在哪', () => {
  const r = verifyMechanism(spec(frame({ s: '[CH4:1]' }, null, { checkArrows: false }), frame({ x: '[Fe:9]' }, null, { conserve: false, caption: '换了话题' })));
  assert.deepEqual(r.summary, { total: 4, passed: 2, errors: 0, warnings: 0, skipped: 2 });
  assert.deepEqual(at(r, 'skipped').map(c => c.code), ['conserve_false', 'check_arrows_false']);
  assert.match(at(r, 'skipped')[0].detail, /少 1 个 C.*多 1 个 Fe；本帧说明：换了话题/);
  assert.equal(r.coverage.complete, false);
  assert.deepEqual(r.coverage.skipped.map(x => [x.check, x.reason]), [['conservation', 'conserve_false'], ['unmapped', 'conserve_false'], ['arrowBonds', 'check_arrows_false'], ['arrowElectrons', 'check_arrows_false']]);
  // 换共振式：开关仍然有效（不算提醒），但报告里看得见
  const res = verifyMechanism(spec(frame({ a: 'C[N+:1]([O-:2])=[O:3]' }, null, { checkArrows: false }), frame({ a: 'C[N+:1](=[O:2])[O-:3]' })));
  assert.deepEqual([res.ok, res.summary.warnings, res.summary.skipped], [true, 0, 1]);
  assert.match(at(res, 'skipped')[0].detail, /N1–O2.*caption 里没有说明理由/);
  // 页面徽章与汇总写出跳过的项数
  const html = buildPage(spec(...[frame({ s: '[CH4:1]' }, null, { checkArrows: false }), frame({ x: '[Fe:9]' }, null, { conserve: false })]));
  assert.match(html, /✓ 核验通过 · 2\/4 · 跳过 2 项/);
  assert.match(html, /<li class="skipped">/);
});

test('coverage：没有核对的步骤都写明原因；仓库里的专题全部核对完整、项数不变', () => {
  for (const [id, n] of [['fischer-esterification', 42], ['aldol-condensation', 39], ['eas-bromination', 21], ['diels-alder', 11], ['alkene-hbr-addition', 12]]) assert.equal(clean(load(id), id).summary.total, n, id);
  const reasons = s => { const c = verifyMechanism(s).coverage; return [c.complete, [...new Set(c.skipped.map(x => x.reason))].join()]; };
  assert.deepEqual(reasons(spec(frame({ a: 'C[Br]', b: '[OH-:1]' }, [p('b:1', 'a#0'), p(['a#0', 'a#1'], 'a#1')]), frame({ x: 'C[OH:1]', y: '[Br-]' }))), [false, 'unmapped_arrow_atoms']);
  assert.deepEqual(reasons(spec(frame({ a: '[CH3:1][Br:2]' }, [p(['a:1', 'a:2'], 'a:9')]), frame({ a: '[CH3:1][Br:2]' }))), [false, 'arrow_error']);
  assert.deepEqual(reasons(spec(frame({ a: '[CH3:1][CH3:1]' }), frame({ a: '[CH3:1][CH3:2]' }))), [false, 'duplicate_maps']);
  assert.deepEqual(reasons(spec(frame({ a: 'C(' }), frame({ a: 'C' }))), [false, 'parse_error']);
  assert.deepEqual(reasons(spec(frame({ a: 'CC' }), frame({ a: 'C' }))), [false, 'not_conserved']);
  assert.deepEqual(reasons(spec(frame({ a: 'C(' }))), [false, 'parse_error'], '只有一帧、又读不出来');
  // 构型不在核验范围里：写了 @ 就说出来
  const sn2 = verifyMechanism(spec(frame({ s: 'C[C@H:1](CC)[Br:2]', n: '[OH-:3]' }, SN2), frame({ x: 'C[C@H:1](CC)[OH:3]', y: '[Br-:2]' })));
  assert.equal(sn2.coverage.stereo, 'not_checked');
  assert.equal(verifyMechanism(load('fischer-esterification')).coverage.stereo, 'none');
  for (const more of [{ hidden: ['C[C@H](O)F'] }, { hidden: [null] }]) assert.equal(verifyMechanism(spec(frame({ a: 'C' }, null, more))).coverage.stereo, more.hidden[0] ? 'not_checked' : 'none');
});

// ───────── 空反应 ─────────
test('空反应不算守恒：抛 ChemError；只空一侧仍报不守恒', () => {
  for (const s of ['>>', ' >> ', '>O>', '.>>.', '>>.']) assert.throws(() => checkReaction(s), e => e instanceof ChemError && /两侧都是空的/.test(e.message), s);
  assert.equal(checkReaction('CC>>').balanced, false);
  assert.equal(checkReaction('>>CC').balanced, false);
  assert.equal(checkReaction('CC>>CC').balanced, true);
});
