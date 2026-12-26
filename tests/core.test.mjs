import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as core from '../core/index.js';
import { analyze, checkReaction, checkBalance, parseSmiles, normalizeMol, atomElectrons, valenceElectrons, ChemError, renderMolecule, verifyMechanism, buildPage, externalResources } from '../core/index.js';
import { reactionCenter, renderReactionSide } from '../core/index.js';

test('整图电子账与逐个原子复算一致，多组分共振、式量与电荷不串到相邻分子', () => {
  const pieces = ['[CH2+]C=C(C)O', 'C[C+]=O', '[NH4+]', 'C1CC1', '[13CH3][18OH]', '[CH3]', '[Fe](=C=O)(=C=O)', '[Cl-]'];
  const mol = parseSmiles(pieces.join('.'));
  assert.deepEqual(core.checkAtoms(mol).atoms, mol.atoms.map((_, i) => atomElectrons(mol, i)));
  const combined = analyze(mol), reports = pieces.map(s => analyze(s));
  assert.deepEqual(combined.species, reports.flatMap(a => a.species));
  for (const key of ['charge', 'electrons', 'unsaturation', 'rings', 'piBonds']) {
    assert.equal(combined[key], reports.reduce((s, a) => s + a[key], 0), key);
  }
  assert.equal(checkBalance(pieces, [mol]).balanced, true);
});

test('反应示意图按实际连通分量插入加号，标出变化位点并保留编号', () => {
  const raw = '[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]';
  const c = reactionCenter(raw);
  for (const side of raw.split('>>')) {
    const svg = renderReactionSide(side, c);
    assert.equal((svg.match(/--t-fill/g) || []).length, 3);
    assert.match(svg, />\+<\/text>/);
    assert.match(svg, />C<\/text>/);
  }
  const joined = checkReaction('C1.C1>>CC');
  assert.deepEqual([joined.reactants, joined.products], [1, 1]);
  assert.doesNotMatch(renderReactionSide('C1.C1', joined.center), />\+<\/text>/);
});

test('反应中心按映射号比较，忽略中间试剂、分子顺序和不变的旁观离子', () => {
  const first = '[CH3:1][Br:2].[18OH-:3].[Na+:9]>O>[CH3:1][18OH:3].[Br-:2].[Na+:9]';
  const reverseOrder = '[Na+:9].[18OH-:3].[Br:2][CH3:1]>>[Br-:2].[Na+:9].[18OH:3][CH3:1]';
  const c = reactionCenter(first);
  const { mapping, ...edits } = c;
  const { mapping: reversedMapping, ...reversedEdits } = checkReaction(reverseOrder).center;
  assert.deepEqual(edits, reversedEdits);
  assert.equal(mapping.reaction, first);
  assert.equal(reversedMapping.reaction, reverseOrder);
  assert.deepEqual([c.status, c.matched, c.maps], ['complete', 4, [1, 2, 3]]);
  assert.deepEqual(c.bonds, [
    { kind: 'broken', maps: [1, 2], elements: ['C', 'Br'], before: 1, after: 0 },
    { kind: 'formed', maps: [1, 3], elements: ['C', 'O'], before: 0, after: 1 },
  ]);
  assert.deepEqual(c.atoms.map(x => [x.map, x.before.charge, x.after.charge, x.before.nonbonding, x.after.nonbonding]),
    [[2, 0, -1, 6, 8], [3, -1, 0, 6, 4]]);
  assert.equal(c.atoms[1].isotope, 18);
});

test('键级、自由基、转移的显式 H 与附带氢分开比较，不猜测金属的未配对电子数', () => {
  const h = reactionCenter('[CH2:3]=[CH2:4].[H:1][H:2]>>[H:1][CH2:3][CH2:4][H:2]');
  assert.deepEqual(h.bonds.map(b => [b.kind, b.before, b.after]), [['broken', 1, 0], ['formed', 0, 1], ['formed', 0, 1], ['order', 2, 1]]);
  assert.deepEqual(h.atoms, []);
  const homolysis = reactionCenter('[Br:1][Br:2]>>[Br:1].[Br:2]');
  assert.deepEqual(homolysis.atoms.map(a => [a.before.unpaired, a.after.unpaired]), [[0, 1], [0, 1]]);
  const hMove = reactionCenter('[OH2:1].[NH3:2]>>[OH-:1].[NH4+:2]');
  assert.deepEqual(hMove.atoms.map(a => [a.before.h, a.after.h]), [[2, 1], [3, 4]]);
  assert.deepEqual(hMove.bonds, []);
  const fe = reactionCenter('[Fe+2:0].[Fe+3:9]>>[Fe+3:0].[Fe+2:9]');
  assert.equal(fe.atoms[0].before.nonbonding, null);
  assert.equal(fe.atoms[0].after.unpaired, null);
  assert.deepEqual(fe.maps, [0, 9]);
});

test('映射残缺时不凭空造键，守恒与映射覆盖是独立结论', () => {
  const c = reactionCenter('[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:8]');
  assert.deepEqual([c.status, c.missingLeft, c.missingRight], ['partial', [8], [2]]);
  assert.deepEqual(c.bonds.map(b => b.kind), ['formed']);
  assert.equal(reactionCenter('CCO>>COC', { autoMap: false }).status, 'unmapped');
  assert.equal(reactionCenter('[CH4:1]>>[CH4:2]').reason, 'no_shared_maps');
  assert.equal(reactionCenter('[CH3:1]CO>>[CH3:1]OC').reason, 'incomplete_mapping');
  assert.equal(reactionCenter('[CH4:1]>>[CH3:1]').reason, 'not_conserved');
  for (const [s, reason] of [
    ['[CH4:1].[CH4:1]>>[CH4:1].[CH4:2]', 'duplicate_map'],
    ['[13CH4:1].[CH4:2]>>[CH4:1].[13CH4:2]', 'identity_mismatch'],
    ['[CH5:1]>>[CH5:1]', 'invalid_valence'],
  ]) {
    const x = reactionCenter(s);
    assert.deepEqual([x.status, x.reason, x.maps, x.atoms, x.bonds], ['invalid', reason, [], [], []]);
  }
  assert.throws(() => checkReaction('[CH4:9007199254740992]>>[CH4:9007199254740993]'), /映射号/);
  for (const map of [1.5, -1, 'NaN', '', false]) assert.throws(() => normalizeMol({ atoms: [{ el: 'C', map }] }), /映射号/);
});

test('苯环等价交替键不算反应中心，芳环加成与开链共轭变化仍然保留', () => {
  const benzene = '[CH:1]1=[CH:2][CH:3]=[CH:4][CH:5]=[CH:6]1';
  const other = '[CH:1]1[CH:2]=[CH:3][CH:4]=[CH:5][CH:6]=1';
  const c = reactionCenter(benzene + '>>' + other);
  assert.deepEqual([c.ignoredKekuleBonds, c.maps], [6, []]);
  const mixed = reactionCenter(benzene + '.[Br:7][Br:8]>>' + other + '.[Br:7].[Br:8]');
  assert.deepEqual([mixed.ignoredKekuleBonds, mixed.maps], [6, [7, 8]]);
  const add = reactionCenter(benzene + '.[H:7][H:8]>>[CH:1]1([H:7])[CH:2]([H:8])[CH:3]=[CH:4][CH:5]=[CH:6]1');
  assert.deepEqual([add.ignoredKekuleBonds, add.maps], [0, [1, 2, 7, 8]]);
  const enol = reactionCenter('[CH2-:1][CH:2]=[O:3]>>[CH2:1]=[CH:2][O-:3]');
  assert.deepEqual(enol.bonds.map(b => [b.before, b.after]), [[1, 2], [2, 1]]);
});

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fischer = JSON.parse(fs.readFileSync(path.join(repo, 'topics/fischer-esterification/spec.json'), 'utf8'));
const clone = o => JSON.parse(JSON.stringify(o));

test('分子式与分子量', () => {
  const cases = { 'c1ccccc1': ['C6H6', 78.114], 'CC(=O)O': ['C2H4O2', 60.052], 'COc1ccccc1C(=O)O': ['C8H8O3', 152.149], 'c1cc[nH]c1': ['C4H5N', 67.091], '[O-][N+](=O)c1ccccc1': ['C6H5NO2', 123.111], 'OC(=O)C1CCCCC1': ['C7H12O2', 128.171] };
  for (const [s, [f, mw]] of Object.entries(cases)) { const a = analyze(s); assert.equal(a.formula, f, s); assert.ok(Math.abs(a.molecularWeight - mw) < 0.01, s + ' ' + a.molecularWeight); assert.ok(a.ok, s); }
});

test('不饱和度、电荷、自由基', () => {
  assert.equal(analyze('c1ccc2ccccc2c1').unsaturation, 7);
  assert.equal(analyze('[NH4+]').charge, 1);
  assert.deepEqual(analyze('[CH3]').radicalAtoms, [0]);
  assert.equal(analyze('[CH3-]').atoms[0].lonePairs, 1);
  assert.equal(analyze('[OH3+]').atoms[0].lonePairs, 1);
});

test('价键错误被抓出', () => {
  assert.equal(analyze('C(C)(C)(C)(C)C').ok, false);
  const oh3 = analyze('[OH3]'); // O 上 3 个 H：价层 9 个电子（超八隅体，error），还剩 1 个没声明的单电子（warning）
  assert.equal(oh3.ok, false);
  assert.equal(oh3.issues.some(x => x.level === 'warning' && /没有声明自由基/.test(x.msg)), true);
  assert.equal(analyze('[NH4]').ok, false);
  assert.throws(() => parseSmiles('c1cccc1'), /凯库勒/);
  assert.throws(() => parseSmiles('C1CC'), /没有配对/);
  assert.throws(() => parseSmiles('CC(C'), /括号/);
});

test('反应守恒', () => {
  assert.equal(checkReaction('CC(=O)O.OCC>>CC(=O)OCC.O').balanced, true);
  const r = checkReaction('CC(=O)O.OCC>>CC(=O)OCC');
  assert.equal(r.balanced, false);
  assert.deepEqual(r.difference, { H: -2, O: -1 });
  assert.equal(checkReaction('[CH3:1]O>>[OH:1]C').balanced, false); // 映射号改了元素
});

test('SVG：离线、可解析', () => {
  const svg = renderMolecule('COc1ccccc1C(=O)O', { highlight: { 1: 'purple' } });
  assert.match(svg, /^<svg[^>]+viewBox=/);
  assert.equal(externalResources(svg).length, 0);
  assert.ok(!/NaN|undefined/.test(svg));
});

test('Fischer 酯化：全部核验通过', () => {
  const r = verifyMechanism(fischer);
  assert.equal(r.ok, true, JSON.stringify(r.checks.filter(c => !c.ok), null, 1));
  assert.equal(r.summary.warnings, 0);
  assert.equal(r.checks.filter(c => /弯箭头电子账/.test(c.name)).length, 6);
});

test('箭头方向反了会被抓出', () => {
  const s = clone(fischer);
  s.frames[0].arrows[0] = { from: 'h3o:9', to: 'acid:2' }; // H 没有孤对
  const r = verifyMechanism(s);
  assert.equal(r.ok, false);
  assert.ok(r.checks.some(c => !c.ok && /出发的电子/.test(c.name)));
});

test('少画一根箭头会被抓出', () => {
  const s = clone(fischer);
  s.frames[1].arrows.pop(); // 去掉 C=O π 电子回到 O 的箭头
  const r = verifyMechanism(s);
  assert.ok(r.checks.some(c => !c.ok && /弯箭头电子账/.test(c.name) && /C1–O2/.test(c.detail)));
});

test('下一帧电荷写错会被抓出', () => {
  const s = clone(fischer);
  s.frames[1].species[0].smiles = 'C[C:1](=[O:2][H:9])[OH:3]'; // 漏了 O2 的正电荷
  const r = verifyMechanism(s);
  assert.equal(r.ok, false);
});

test('不守恒会被抓出，enter 可以补上', () => {
  const s = clone(fischer);
  s.frames[1].species = s.frames[1].species.filter(x => x.id !== 'w');
  assert.ok(verifyMechanism(s).checks.some(c => !c.ok && /守恒/.test(c.name)));
  s.frames[1].exit = ['O'];
  assert.ok(!verifyMechanism(s).checks.some(c => !c.ok && c.name === '第 1 → 2 帧守恒'));
});

test('页面：单文件、无在线资源、脚本可解析', () => {
  const html = buildPage(fischer);
  assert.equal(externalResources(html).length, 0);
  assert.match(html, /核验通过/);
  const js = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(js));
  JSON.parse(html.match(/<script type="application\/json" id="ocg-data">([\s\S]*?)<\/script>/)[1]);
});

// ───────── 回归：chem 组修复 ─────────
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg ?? ''} ${a} ≠ ${b}`);

test('同位素：分子式写成 [13C]H4，质量按标记同位素算', () => {
  const m = analyze('[13CH4]');
  assert.equal(m.formula, '[13C]H4');
  assert.equal(m.elementalFormula, 'CH4');
  assert.deepEqual(m.isotopes, { '13C': 1 });
  assert.deepEqual(m.elements, { C: 1, H: 4 });
  near(m.molecularWeight, 17.035, 0.001, 'MW');
  near(m.monoisotopicMass, 17.03465, 0.00002, 'mono');
  assert.ok(m.notes.some(x => /同位素/.test(x)));
  const d = analyze('[2H]C(Cl)(Cl)Cl'); // CDCl3
  assert.equal(d.formula, 'C[2H]Cl3');
  near(d.molecularWeight, 120.375, 0.002, 'CDCl3 MW');
  near(d.monoisotopicMass, 118.92066, 0.00002, 'CDCl3 mono');
  assert.equal(analyze('CC[18OH]').formula, 'C2H6[18O]');
  near(analyze('CC[18OH]').molecularWeight - analyze('CCO').molecularWeight, 2.0, 0.01);
  assert.equal(analyze('[2H]C([2H])([2H])O').formula, 'CH[2H]3O');
  assert.equal(analyze('[2H]O[2H]').formula, '[2H]2O');
  assert.equal(analyze('C[13CH3]').formula, 'C[13C]H6');
  // 最丰同位素显式标出时，单同位素质量与不标一致
  assert.equal(analyze('[12CH4]').monoisotopicMass, analyze('C').monoisotopicMass);
  // 对象格式也能带同位素
  assert.equal(analyze({ atoms: [{ el: 'C', h: 4, isotope: 13 }], bonds: [] }).formula, '[13C]H4');
  // 没收录精确质量的同位素：按质量数近似并给 warning
  const c9 = analyze('[9CH4]');
  assert.ok(c9.issues.some(x => x.level === 'warning' && /质量数 9 近似/.test(x.msg)));
  // 不存在的同位素直接报错
  assert.throws(() => parseSmiles('[1C]'), ChemError);
  assert.throws(() => parseSmiles('[300C]'), ChemError);
  assert.throws(() => normalizeMol({ atoms: [{ el: 'O', isotope: 3 }] }), ChemError);
});

test('同位素：反应守恒按示踪原子记账', () => {
  const r = checkReaction('[18OH2]>>O');
  assert.equal(r.balanced, false);
  assert.deepEqual(r.isotopeDifference, { '18O': -1 });
  assert.ok(r.issues.some(x => /同位素标记不守恒/.test(x.msg)));
  assert.equal(checkReaction('[18OH2]>>[18OH2]').balanced, true);
  // ¹⁸O 标记的乙醇：标记留在酯里（实际结果）与跑到水里，都满足计数守恒；映射号能区分
  assert.equal(checkReaction('CC(=O)O.[18OH:1]CC>>CC(=O)[18O:1]CC.O').balanced, true);
  const wrong = checkReaction('CC(=O)O.[18OH:1]CC>>CC(=O)[O:1]CC.[18OH2]');
  assert.equal(wrong.balanced, false);
  assert.ok(wrong.issues.some(x => /映射号 1 左边是 18O，右边变成了 O/.test(x.msg)));
  assert.equal(checkBalance(['[13CH4]'], ['C']).balanced, false);
  assert.equal(checkBalance(['[13CH4]'], ['[13CH4]']).left.formula, '[13C]H4');
});

test('凯库勒化：芳香原子之间显式写出的双键不再多分一根', () => {
  for (const s of ['c1=cc=cc=c1', 'c1=ccccc1', 'c1-cc-cc-c1']) {
    const m = parseSmiles(s), a = analyze(s);
    assert.equal(a.formula, 'C6H6', s);
    assert.equal(m.bonds.filter(b => b.order === 2).length, 3, s);
    assert.ok(m.atoms.every((_, i) => m.bonds.filter(b => (b.a === i || b.b === i) && b.order === 2).length === 1), s + '：每个碳恰好一根双键');
    assert.equal(a.unsaturation, 4, s);
  }
  assert.equal(analyze('Cc1=cc=ccc1').formula, 'C7H8');
  assert.equal(analyze('O=c1ccocc1').formula, 'C5H4O2'); // 环外 C=O 照旧
  assert.equal(analyze('O=c1cc[nH]cc1').formula, 'C5H5NO');
});

test('不饱和度：与共振式写法无关', () => {
  const pairs = [
    ['CS(C)=O', 'C[S+](C)[O-]', 0],
    ['O=S1(=O)CCCC1', '[O-][S+2]1([O-])CCCC1', 1],
    ['C=P(c1ccccc1)(c1ccccc1)c1ccccc1', '[CH2-][P+](c1ccccc1)(c1ccccc1)c1ccccc1', 12],
    ['CN(=O)=O', 'C[N+](=O)[O-]', 1],
    ['C=O', '[CH2+][O-]', 1],
    ['C=[OH+]', '[CH2+]O', 1],
    ['C[C+]=O', 'CC#[O+]', 2],
    ['[O-]S(=O)(=O)C', '[O-][S+2]([O-])([O-])C', 0],
    ['[O-]Cl(=O)(=O)=O', '[O-][Cl+3]([O-])([O-])[O-]', 0],
  ];
  for (const [x, y, want] of pairs) {
    assert.equal(analyze(x).unsaturation, want, x);
    assert.equal(analyze(y).unsaturation, want, y);
  }
  // 中性分子与课本公式 Ω = 1 + n(C) + ½[n(N) − n(H) − n(X)] 一致，P 同 N
  const textbook = { 'OP(O)(O)=O': 0, 'Cc1ccc(cc1)S(Cl)(=O)=O': 4, 'OS(=O)(=O)O': 0, 'c1ccccc1': 4, 'COc1ccccc1C(=O)O': 5, 'B(O)(O)O': 0, 'C': 0, 'C#C': 2 };
  for (const [s, want] of Object.entries(textbook)) assert.equal(analyze(s).unsaturation, want, s);
  // 离子按结构数，八隅体结构之间的质子转移不改变 Ω；碳正离子的空 p 轨道不计（第一轮按八隅体记账算成 1，现改为 0）
  const ions = { '[NH4+]': 0, '[OH3+]': 0, '[BH4-]': 0, 'F[B-](F)(F)F': 0, 'CC(=O)[O-]': 1, 'CC(=O)O': 1, '[CH3+]': 0, 'C[C+](C)C': 0, 'CC(C)=C': 1, '[Na+].[Cl-]': 0, '[H+]': 0 };
  for (const [s, want] of Object.entries(ions)) assert.equal(analyze(s).unsaturation, want, s);
  assert.equal(analyze('[CH3]').unsaturation, 0.5); // 奇电子物种是半整数
  assert.equal(analyze('CS(C)=O').ringsPlusPi, 1); // 图上直接数的环 + π 另给
  assert.equal(analyze('CC(=O)O.OCC').species.map(x => x.unsaturation).join(','), '1,0');
});

test('自由基：radical 声明按声明记账，未声明的给 warning', () => {
  const carbene = analyze({ atoms: [{ el: 'C', h: 2, radical: 2 }], bonds: [] }); // 三线态卡宾
  assert.equal(carbene.atoms[0].unpaired, 2);
  assert.equal(carbene.atoms[0].lonePairs, 0);
  assert.deepEqual(carbene.radicalAtoms, [0]);
  assert.equal(carbene.issues.length, 0, JSON.stringify(carbene.issues));
  const nitrene = analyze({ atoms: [{ el: 'N', h: 1, radical: 2 }], bonds: [] }); // 三线态氮宾
  assert.equal(nitrene.atoms[0].unpaired, 2);
  assert.equal(nitrene.atoms[0].lonePairs, 1);
  assert.equal(nitrene.issues.length, 0);
  const singlet = analyze({ atoms: [{ el: 'C', h: 2 }], bonds: [] });
  assert.equal(singlet.atoms[0].lonePairs, 1);
  assert.ok(singlet.issues.some(x => x.level === 'info' && /缺电子中心/.test(x.msg)));
  const o2 = analyze({ atoms: [{ el: 'O', radical: 1 }, { el: 'O', radical: 1 }], bonds: [{ a: 0, b: 1 }] }); // 三线态 O₂
  assert.equal(o2.issues.length, 0);
  // 与电子账不符的声明：奇偶不对、或比非键电子还多
  assert.ok(analyze({ atoms: [{ el: 'C', h: 2, radical: 1 }], bonds: [] }).issues.some(x => x.level === 'warning' && /声明 1 个单电子/.test(x.msg)));
  assert.ok(analyze({ atoms: [{ el: 'C', h: 3, radical: 3 }], bonds: [] }).issues.some(x => x.level === 'warning'));
  // 未声明的自由基
  const me = analyze('[CH3]');
  assert.ok(me.issues.some(x => x.level === 'warning' && /没有声明自由基/.test(x.msg)));
  assert.equal(analyze({ atoms: [{ el: 'C', h: 3, radical: 1 }], bonds: [] }).issues.length, 0);
  // 机理核验里声明好的三线态卡宾不再算失败
  const v = verifyMechanism({ title: 't', frames: [{ species: [{ id: 'c', mol: { atoms: [{ el: 'C', h: 2, radical: 2 }], bonds: [] } }] }] });
  assert.equal(v.summary.warnings, 0);
  assert.equal(v.ok, true);
});

test('扩展价层：常规高价结构通过，离谱的仍报错', () => {
  for (const s of ['[O-]Cl(=O)(=O)=O', 'OCl(=O)(=O)=O', '[Na+].[O-]I(=O)(=O)=O', 'OI(=O)(=O)=O', 'FI(F)(F)(F)(F)(F)F', 'F[Xe](F)(F)(F)(F)F', 'FS(F)(F)(F)(F)F', 'ClP(Cl)(Cl)(Cl)Cl', 'F[P-](F)(F)(F)(F)F', 'F[Si-2](F)(F)(F)(F)F', 'O=[Xe](=O)(=O)=O', 'F[I-](F)(F)(F)(F)(F)(F)F', 'CS(C)=O', 'CC(=O)OI1(OC(C)=O)(OC(C)=O)OC(=O)c2ccccc12']) {
    const a = analyze(s);
    assert.ok(a.ok, s + '：' + a.issues.map(x => x.msg).join('；'));
  }
  const bad = {
    'O=[S-2](=O)(=O)=O': /价层 16 个电子，超过 14/, // S 周围 16 个电子
    'FCl(F)(F)(F)(F)(F)F': /最大配位数 6/, // ClF₇
    'F[P-2](F)(F)(F)(F)(F)F': /最大配位数 6/, // PF₇²⁻
    'CN(=O)=O': /八隅体/, // 第 2 周期不能扩展
  };
  for (const [s, re] of Object.entries(bad)) {
    const a = analyze(s);
    assert.equal(a.ok, false, s);
    assert.ok(a.issues.some(x => x.level === 'error' && re.test(x.msg)), s + '：' + a.issues.map(x => x.msg).join('；'));
  }
  const xe = parseSmiles('F[Xe](F)(F)(F)(F)F');
  assert.equal(atomElectrons(xe, 1).shellElectrons, 14);
});

test('氦：价电子 2，单个 He 原子没有问题', () => {
  assert.equal(valenceElectrons('He'), 2);
  assert.equal(valenceElectrons('H'), 1);
  assert.equal(valenceElectrons('Ne'), 8);
  const he = analyze('[He]');
  assert.equal(he.ok, true);
  assert.equal(he.issues.length, 0);
  assert.equal(he.atoms[0].lonePairs, 1);
  const bad = analyze('C[H-]C');
  assert.ok(bad.issues.some(x => x.level === 'error' && /第 1 周期只容纳 2 个/.test(x.msg)));
});

test('写法不合法的 SMILES 抛 ChemError，不猜', () => {
  for (const s of ['[C+-]', '[C-+]', '[N-+]', '[N+-]', '[C++2]', '[O-+-]', 'C==C', 'C=#C', 'C#=C', 'C-=C', 'C=-C', 'C/=C', '=CC', 'CC=', 'C=(C)C', 'C(C=)C', 'C=.C', '.=C'])
    assert.throws(() => parseSmiles(s), ChemError, s);
  const q = { '[C++]': 2, '[O--]': -2, '[Fe+3]': 3, '[N+]': 1, '[O-2]': -2, '[Ca+2]': 2, '[S---]': -3 };
  for (const [s, want] of Object.entries(q)) assert.equal(parseSmiles(s).atoms[0].charge, want, s);
  for (const s of ['C=1CCCCC=1', 'C1CCCCC=1', 'F/C=C/F', 'C/C=C\\C', 'CC(=O)O', '[NH3+][C@@H](C)C(=O)[O-]', 'C%10CCCCC%10', 'c1ccccc1-c1ccccc1', 'CC(C)=O'])
    assert.doesNotThrow(() => parseSmiles(s), s);
  assert.equal(analyze('C=1CCCCC=1').formula, 'C6H10');
});

test('对象格式：整数字段写错就报错', () => {
  assert.throws(() => normalizeMol({ atoms: [{ el: 'C', charge: '1+' }] }), ChemError);
  assert.throws(() => normalizeMol({ atoms: [{ el: 'C', h: -1 }] }), ChemError);
  assert.throws(() => normalizeMol({ atoms: [{ el: 'C', h: 2, radical: 1.5 }] }), ChemError);
  assert.throws(() => normalizeMol({ atoms: [{ el: 'C' }, { el: 'C' }], bonds: [{ a: 0, b: 0 }] }), ChemError);
  assert.throws(() => normalizeMol({ atoms: [{ el: 'C' }, { el: 'C' }], bonds: [{ a: 0, b: 1 }, { a: 1, b: 0 }] }), ChemError);
  assert.equal(normalizeMol({ atoms: [{ el: 'O', charge: '−1', h: 1 }] }).atoms[0].charge, -1);
  assert.equal(normalizeMol({ atoms: [{ el: 'O', charge: '+1', hydrogens: 3 }] }).atoms[0].h, 3);
});

// ───────── 回归：chem 组第二轮 ─────────
const kekuleError = s => {
  try { parseSmiles(s); } catch (e) { return e; }
  assert.fail(`${s} 应当抛 ChemError`);
};
const lab = k => (k < 10 ? String(k) : '%' + k);
const acene = n => { // n 个苯环线性稠合（并苯）
  let s = 'c1ccc2';
  for (let k = 3; k <= n; k++) s += 'cc' + lab(k);
  s += 'ccccc' + lab(n);
  for (let k = n - 1; k >= 2; k--) s += 'cc' + lab(k);
  return s + 'c1';
};
const CORONENE = 'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61';
const HBC = 'c12c3c4c5c6c1c1c7c8c2c(c2c3c(c3c4c(c4c5c(c5c6c(c1ccc7)ccc5)ccc4)ccc3)ccc2)ccc8'; // 六苯并蔻 C42H18
const HEX37 = 'c12c3ccc4c1c1c5c(c4)cc4c6c5c5c7c1c1c2c2c(c3)cc3c8c2c2c1c1c7c7c9c5c5c6c(cc4)cc4c5c5c9c6c9c7c7c1c1c2c2c8c(cc3)cc3c2c2c1c1c7c7c9c8c9c6c6c5c(c4)ccc6cc9cc4c8c5c7c6c1c1c2c(c3)ccc1cc6cc5cc4'; // 37 个六元环的六边形稠环 C96H24
const TRIANGULENE = 'c12c3cccc1cc1c4c2c2c(c3)cccc2cc4ccc1'; // 22 个碳，二分图两侧 12 : 10，没有凯库勒式
const tutte = k => 'c1ccc(cc1)'.repeat(k) + 'c1c(c1)c(c1cc1)c1cc1'; // 偶数个、非二分，但一个原子连着三个奇数块：没有完美匹配

test('凯库勒化：一块无解立即报错，并点名这一块的原子', () => {
  const e = kekuleError('c1ccccc1.'.repeat(19) + 'c1cc1');
  assert.ok(e instanceof ChemError);
  assert.match(e.message, /^芳香体系无法写成凯库勒式：原子 c#114、c#115、c#116（共 3 个，都需要分到一根双键，沿芳香键连成一块）是奇数个/);
  assert.deepEqual(e.detail.atoms, [114, 115, 116]);
  assert.match(kekuleError('c1cc1.' + 'c1ccccc1.'.repeat(20) + 'C').message, /原子 c#0、c#1、c#2（共 3 个/); // 坏的在前面也一样
  assert.match(kekuleError('[c:7]1cccc1').message, /原子 c:7#0、c#1、c#2、c#3、c#4（共 5 个/);
  assert.match(kekuleError('c1cc2cccc3cccc(c1)c23').message, /共 13 个.*是奇数个/); // 非凯库勒的萉基
  assert.match(kekuleError(TRIANGULENE).message, /共 22 个.*两组个数不等/);
  assert.match(kekuleError(tutte(4)).message, /共 34 个.*找不到单双键交替的排法：最多只能配出 16 对，总有 2 个原子落单/);
  assert.match(kekuleError('c1ccccc1.c1ccccc1.c1cccc1').message, /原子 c#12、c#13、c#14、c#15、c#16（共 5 个/);
});

test('凯库勒化：500 字符以内的病态输入都在 100 ms 内给出结果', () => {
  const cases = [
    ['c1ccccc1.'.repeat(55) + 'c1cc1', /奇数个/], // 55 个苯环 + 一个环丙烯基（旧版 19 个苯环就要几秒，24 个要几分钟）
    ['c1ccccc1.'.repeat(24) + 'c1cc1', /奇数个/],
    ['c1cc1.' + 'c1ccccc1.'.repeat(54) + 'C', /奇数个/],
    ['c1ccc2ccccc2c1.'.repeat(33) + 'c1cc1', /奇数个/],
    ['c1ccccc1.'.repeat(50) + 'c1cccc1', /奇数个/],
    [CORONENE, 'C24H12'],
    [HBC, 'C42H18'],
    [HEX37, 'C96H24'],
    [acene(52), 'C210H108'], // 52 个环的并苯，整个是一块
    [acene(52).replace(/c1$/, 'cc1'), /共 211 个.*奇数个/],
    ['c1ccccc1' + '-c1ccccc1'.repeat(54), 'C330H222'], // 显式单键相连的多联苯
    ['c1ccc(cc1)'.repeat(47) + 'c1ccccc1', 'C288H194'], // 环之间是芳香键：整条长链是一块
    ['c1cc1' + 'c1ccc(cc1)'.repeat(46) + 'c1cc1', 'C282H188'],
    ['c1' + 'c'.repeat(496) + 'c1', 'C498H498'], // 498 元环
    ['c1' + 'c'.repeat(97) + 'c1', /共 99 个.*奇数个/],
    ['c1ccc2cccc2cc1.'.repeat(33), 'C330H264'], // 33 个薁（含五元环，非二分）
    [tutte(46), /找不到单双键交替的排法/],
    [TRIANGULENE, /两组个数不等/],
  ];
  for (const [s, want] of cases) {
    assert.ok(s.length <= 500, `${s.slice(0, 30)}… 有 ${s.length} 个字符`);
    let best = Infinity, out;
    for (let k = 0; k < 3; k++) {
      const t = performance.now();
      try { parseSmiles(s); out = null; } catch (e) { out = e; }
      best = Math.min(best, performance.now() - t);
    }
    if (want instanceof RegExp) {
      assert.ok(out instanceof ChemError, `${s.slice(0, 30)}… 应当抛 ChemError`);
      assert.match(out.message, /^芳香体系无法写成凯库勒式/);
      assert.match(out.message, want);
    } else {
      assert.equal(out, null, `${s.slice(0, 30)}…：${out && out.message}`);
      assert.equal(analyze(s).formula, want);
    }
    assert.ok(best < 100, `${s.slice(0, 30)}…（${s.length} 个字符）用了 ${best.toFixed(1)} ms`);
  }
});

test('凯库勒化：超过工作量上限抛 ChemError（芳香体系过于复杂），不会卡住', () => {
  assert.throws(() => parseSmiles(acene(3), { kekuleBudget: 10 }), e => e instanceof ChemError && /^芳香体系过于复杂：原子 c#0/.test(e.message) && Array.isArray(e.detail.atoms));
  assert.equal(parseSmiles(acene(3)).atoms.length, 14); // 默认上限绰绰有余
});

test('凯库勒化：单双键位置与旧版的整体回溯逐键相同', () => {
  // 旧版 kekulize 得到的双键（原子序号对）
  const golden = {
    'c1ccccc1': '0-1 2-3 4-5',
    'c1ccc2ccccc2c1': '0-1 2-3 4-5 6-7 8-9',
    'c1ccc2[nH]ccc2c1': '0-1 2-3 5-6 7-8',
    'Cn1cnc2c1c(=O)n(C)c(=O)n2C': '2-3 4-5 6-7 10-11',
    [CORONENE]: '0-1 2-3 4-5 6-7 8-9 10-11 12-13 14-15 16-17 18-19 20-21 22-23',
    'c1ccc2cc3ccccc3cc2c1': '0-1 2-3 4-5 6-7 8-9 10-11 12-13',
    'COc1ccccc1C(=O)O': '2-3 4-5 6-7 8-9',
    'c1ccc(-c2ccccc2)cc1': '0-1 2-3 4-5 6-7 8-9 10-11',
    'c1ccc2c(c1)ccc1ccccc12': '0-1 2-3 4-5 6-7 8-9 10-11 12-13',
  };
  for (const [s, want] of Object.entries(golden))
    assert.equal(parseSmiles(s).bonds.filter(b => b.order === 2).map(b => `${b.a}-${b.b}`).join(' '), want, s);
  // 每个芳香碳恰好一根双键
  for (const s of [HBC, HEX37, acene(20)]) {
    const m = parseSmiles(s);
    assert.ok(m.atoms.every((_, i) => m.bonds.filter(b => (b.a === i || b.b === i) && b.order === 2).length === 1), s);
  }
});

test('不饱和度：Lewis 加合物、碳正离子、扩展价层', () => {
  const want = {
    'CC[O+](CC)[B-](F)(F)F': 0, '[NH3+][BH3-]': 0, 'C[S+](C)[BH3-]': 0, 'CC[N+](CC)(CC)[BH3-]': 0, '[BH3-][O+]1CCCC1': 1, 'CC(Cl)=[O+][Al-](Cl)(Cl)Cl': 1,
    'C[N+](C)(C)CB(C)C': 0, 'CB(C)C': 0,
    '[CH3+]': 0, 'C[C+](C)C': 0, 'c1cc[cH+]ccc1': 4, 'C1=CC=C[CH+]C=C1': 4, '[CH2+]c1ccccc1': 4, 'c1ccccc1': 4,
    'CS(C)=O': 0, 'C[S+](C)[O-]': 0, 'O=S1(=O)CCCC1': 1, 'Cc1ccc(cc1)S(Cl)(=O)=O': 4, 'OP(O)(O)=O': 0, 'C=P(c1ccccc1)(c1ccccc1)c1ccccc1': 12,
    '[NH4+]': 0, '[BH4-]': 0, 'CC(=O)[O-]': 1, 'F[P-](F)(F)(F)(F)F': -2,
  };
  for (const [s, w] of Object.entries(want)) assert.equal(analyze(s).unsaturation, w, s);
  // 加合物与拆开的酸、碱两个组分之和一致
  for (const [adduct, parts] of [['CC[O+](CC)[B-](F)(F)F', 'CCOCC.FB(F)F'], ['[NH3+][BH3-]', 'N.B'], ['C[S+](C)[BH3-]', 'CSC.B'], ['[BH3-][O+]1CCCC1', 'B.C1CCOC1'], ['CC(Cl)=[O+][Al-](Cl)(Cl)Cl', 'CC(Cl)=O.Cl[Al](Cl)Cl']])
    assert.equal(analyze(adduct).unsaturation, analyze(parts).unsaturation, adduct);
  // 加合物不再得负值，也不再被说成“含扩展价层的高价原子”
  for (const s of ['CC[O+](CC)[B-](F)(F)F', '[NH3+][BH3-]', 'C[S+](C)[BH3-]']) assert.ok(!analyze(s).notes.some(x => /为负|扩展价层/.test(x)), s);
  // 共振式写法不同、数值相同：隔着 C=C、隔着苯环也一样
  for (const [x, y, w] of [['[CH2+]C=C(C)O', 'C=CC(C)=[OH+]', 2], ['COc1ccc(cc1)[CH2+]', 'C[O+]=C1C=CC(=C)C=C1', 5], ['C=[N+]=[N-]', '[CH2-][N+]#N', 2], ['[CH2+][O-]', 'C=O', 1]]) {
    assert.equal(analyze(x).unsaturation, w, x);
    assert.equal(analyze(y).unsaturation, w, y);
  }
  // 原子全是中性时恰好等于课本公式 Ω = 1 + ½Σnᵢ(vᵢ − 2)（含扩展价层的 S、P、自由基、卡宾）
  const V = { C: 4, Si: 4, N: 3, P: 3, B: 3, Al: 3, O: 2, S: 2, H: 1, F: 1, Cl: 1, Br: 1, I: 1 };
  for (const s of ['CS(C)=O', 'CS(C)(=O)=O', 'CS(C)(=O)=C', 'OP(O)(O)=O', 'C=P(C)(C)C', 'FS(F)(F)(F)(F)F', 'ClP(Cl)(Cl)(Cl)Cl', 'OS(=O)(=O)O', 'Cc1ccc(cc1)S(Cl)(=O)=O', 'B(O)(O)O', 'Cl[Al](Cl)Cl', 'C1CC1', 'C#N', '[CH3]', '[O][O]', '[N]=O', 'c1ccc2ccccc2c1', { atoms: [{ el: 'C', h: 2 }], bonds: [] }]) {
    const a = analyze(s), f = 1 + Object.entries(a.elements).reduce((t, [el, k]) => t + k * (V[el] - 2), 0) / 2;
    assert.equal(a.unsaturation, f, JSON.stringify(s));
  }
  // 说明文字
  assert.ok(analyze('CS(C)=O').notes.some(x => /扩展价层/.test(x)));
  assert.ok(analyze('[CH3+]').notes.some(x => /空轨道/.test(x)));
  assert.ok(analyze('C[C+]=O').notes.some(x => /共振/.test(x)));
  assert.ok(analyze('[CH3]').notes.some(x => /半整数/.test(x)));
  assert.ok(!analyze('CCO').notes.length);
  assert.equal(analyze('CC[O+](CC)[B-](F)(F)F').ringsPlusPi, 0);
});

test('不饱和度：正离子的各个共振式数值相同（供体先经 π 键到达也能找到）', () => {
  // 每组是同一个离子的不同共振式；前 3 组的供体 N 在 BFS 里先经 π 键到达，旧版漏掉它而少算 1
  const groups = [
    [['[CH+]1C=NC=C1', 'C1=CC=[N+]=C1', '[CH+]1C=CN=C1', 'C1=C[CH+]N=C1'], 4],
    [['[CH+]1C=CC=C1N', 'C1=CC=CC1=[NH2+]'], 4],
    [['C1=CC=[NH+]C1', '[CH+]1C=CNC1', 'C1=C[CH+]NC1'], 3],
    [['C1=CC=[N+](C)C1', '[CH+]1C=CN(C)C1'], 3],
    [['C1=C[N+](C)=CC1', 'C1=CN(C)[CH+]C1'], 3],
    [['C=C[CH2+]', '[CH2+]C=C'], 1], // 烯丙基：没有孤对
    [['[CH2+]c1ccccc1', 'C=C1C=CC=C[CH+]1', 'C=C1C=C[CH+]C=C1'], 4], // 苄基
    [['C[CH+]OC', 'CC=[O+]C'], 1], // 氧鎓 / 氧碳正离子
    [['C[CH+]N(C)C', 'CC=[N+](C)C'], 1], // 亚胺鎓
    [['C[C+]=O', 'CC#[O+]'], 2], // 酰基正离子
    [['[CH2+]c1ccc(N)cc1', 'C=C1C=CC(=[NH2+])C=C1'], 5],
    [['[CH2+]c1ccc(OC)cc1', 'C=C1C=CC(=[O+]C)C=C1'], 5],
    [['[CH2+]C=CN(C)C', 'C=CC=[N+](C)C'], 2],
    [['N[C+](N)N', 'NC(N)=[NH2+]'], 1], // 胍鎓
    [['CC(O)=[OH+]', 'C[C+](O)O'], 1], // 质子化的羧酸
    [['[CH2+]c1ccc(N)c(N)c1', 'C=C1C=CC(=[NH2+])C(N)=C1'], 5],
  ];
  for (const [forms, w] of groups) for (const s of forms) assert.equal(analyze(s).unsaturation, w, s);
});

test('core/index.js：导出新增的辅助函数，并覆盖仓库里各处从入口导入的名字', () => {
  for (const k of ['isotopeCounts', 'elementCounts', 'standardValence', 'isotopeMass', 'isotopePossible', 'isElement', 'sssr', 'smallRings', 'layout']) assert.equal(typeof core[k], 'function', k);
  assert.equal(core.standardValence('N'), 3);
  assert.equal(core.isotopePossible('C', 13), true);
  assert.equal(core.isotopeMass('C', 13), 13.00335483507);
  assert.deepEqual(core.isotopeCounts(parseSmiles('[13CH3][2H]')), { '13C': 1, '2H': 1 });
  assert.equal(core.sssr(parseSmiles('c1ccc2ccccc2c1')).length, 2);
  const entries = ['mcp/server.mjs', 'skills/organic-chemistry-graph/scripts/ochem.mjs', 'tests/core.test.mjs', 'tests/mechanism.test.mjs', 'tests/render.test.mjs'];
  for (const f of entries) {
    const src = fs.readFileSync(path.join(repo, f), 'utf8');
    for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"][^'"]*\/(?:core|lib)\/index\.js['"]/g))
      for (const name of m[1].split(',').map(x => x.trim().split(/\s+as\s+/)[0]).filter(Boolean)) assert.ok(name in core, `${f} 从入口导入的 ${name}，core/index.js 没有导出`);
  }
});

test('大反应按编号绘制局部邻域，保留跨界键，完整映射不受视图裁剪影响', () => {
  const chain = 'C'.repeat(2046);
  const c = checkReaction(chain + 'Br.[OH-]>>' + chain + 'O.[Br-]').center;
  const original = JSON.stringify(c);
  for (const side of c.mapping.reaction.split('>>')) {
    const svg = renderReactionSide(side, c, { localView: true, atomTargets: true });
    assert.match(svg, /data-local-view="2048"/);
    assert.match(svg, /data-map-hit="2048"/);
    assert.equal((svg.match(/>…<\/text>/g) || []).length, 1);
    const mid = renderReactionSide(side, c, { localView: true, focusMap: 1024, atomTargets: true });
    assert.equal((mid.match(/data-map-hit=/g) || []).length, 9);
    assert.match(mid, /data-map-hit="1024"/);
    assert.doesNotMatch(mid, /data-map-hit="2048"|NaN|Infinity/);
    assert.equal((mid.match(/>…<\/text>/g) || []).length, 2);
  }
  assert.equal(JSON.stringify(c), original);
});
