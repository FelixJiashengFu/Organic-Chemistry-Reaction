// core/molfile.js：MOL / SDF / RXN（V2000、V3000）读入。
// fixtures/modules-rdkit.sdf 由 RDKit 写出，数据字段 atoms / mass / charge 也是 RDKit 算的，所以是独立对照。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, balanceReaction, checkReaction, compareMolecules, parseMolfile, parseRXN, parseSDF, readStructure, renderMolecule, tidySmiles, verifyMechanism, ChemError } from '../core/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixture = f => fs.readFileSync(path.join(here, 'fixtures', f), 'utf8').replace(/\r\n/g, '\n');
const atom = (el, { x = 0, y = 0, z = 0, dd = 0, chg = 0, val = 0, map = 0 } = {}) =>
  [x, y, z].map(v => v.toFixed(4).padStart(10)).join('') + ` ${el.padEnd(3)}${String(dd).padStart(2)}${String(chg).padStart(3)}  0  0  0${String(val).padStart(3)}  0  0  0${String(map).padStart(3)}  0  0`;
const bond = (a, b, order = 1, stereo = 0) => [a, b, order, stereo].map(v => String(v).padStart(3)).join('');
const v2000 = (atoms, bonds = [], props = [], name = 't') =>
  [name, '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`, ...atoms, ...bonds, ...props, 'M  END', ''].join('\n');
const display = (text, opt) => analyze(parseMolfile(text, opt).mol).display;

test('RDKit 写出的 84 条记录（V2000 与 V3000 混排）：质量、电荷、原子数、连接方式都对得上', () => {
  const records = parseSDF(fixture('modules-rdkit.sdf'));
  assert.equal(records.length, 84);
  for (const r of records) {
    const a = analyze(r.mol);
    assert.ok(Math.abs(a.monoisotopicMass - r.data.mass) < 0.002, `${r.name}：${a.monoisotopicMass} ≠ ${r.data.mass}`);
    assert.equal(a.charge, +r.data.charge, r.name);
    assert.equal(Object.values(a.elements).reduce((t, n) => t + n, 0), +r.data.atoms, r.name);
    assert.ok(compareMolecules(tidySmiles(r.mol), r.name).sameConnectivity, `${r.name} → ${tidySmiles(r.mol)}`);
  }
});

test('ChemDraw 风格：第 2 行程序名、坐标按键长缩放、y 轴翻成向下、M  CHG 覆盖原子块', () => {
  // 手写的醋酸根：原子块里故意留了一个旧式电荷代码（3 = +1），M  CHG 出现后作废
  const text = ['', '  ChemDraw12242610302D', '', '  4  3  0  0  0  0  0  0  0  0999 V2000',
    atom('C', { x: -1.0717, y: 0.2062, chg: 3 }), atom('C', { x: -0.3572, y: -0.2062 }), atom('O', { x: 0.3572, y: 0.2062 }), atom('O', { x: -0.3572, y: -1.0312 }),
    `${bond(1, 2)}      `, `${bond(2, 3)}      `, `${bond(2, 4, 2)}      `, 'M  CHG  1   3  -1', 'M  END', ''].join('\r\n');
  const { name, mol, notes } = parseMolfile(text);
  assert.equal(name, '');
  assert.deepEqual(notes, []);
  assert.equal(analyze(mol).display, 'C2H3O2−');
  for (const b of mol.bonds) assert.ok(Math.abs(Math.hypot(mol.atoms[b.a].x - mol.atoms[b.b].x, mol.atoms[b.a].y - mol.atoms[b.b].y) - 1) < 1e-3);
  assert.ok(mol.atoms[3].y > mol.atoms[1].y, 'MDL 的 y 向上，引擎的 y 向下');
  assert.match(renderMolecule(mol).svg ?? renderMolecule(mol), /<svg/);
});

test('PubChem 风格：计数行留空格、氢全部显式写出、数据字段', () => {
  const H = (x, y) => atom('H', { x, y });
  const text = ['702', '  -OEChem-12242610302D', '', '  9  8  0     0  0  0  0  0  0999 V2000',
    atom('O', { x: 2.5369, y: -0.25 }), atom('C', { x: 3.403, y: 0.25 }), atom('C', { x: 4.269, y: -0.25 }),
    H(3.8015, 0.7249), H(3.0044, 0.7249), H(3.959, -0.7869), H(4.8059, -0.56), H(4.579, 0.2869), H(2, 0.06),
    bond(1, 2) + '  0  0  0', bond(1, 9), bond(2, 3), bond(2, 4), bond(2, 5), bond(3, 6), bond(3, 7), bond(3, 8), 'M  END',
    '> <PUBCHEM_COMPOUND_CID>', '702', '', '> <PUBCHEM_IUPAC_NAME>', 'ethanol', '', '> <TWO LINES>', 'a', 'b', '', '$$$$', ''].join('\n');
  const [r] = parseSDF(text);
  assert.equal(r.name, '702');
  assert.deepEqual(r.data, { PUBCHEM_COMPOUND_CID: '702', PUBCHEM_IUPAC_NAME: 'ethanol', 'TWO LINES': 'a\nb' });
  assert.equal(r.mol.atoms.length, 3, '普通的显式氢并进所连原子');
  assert.equal(analyze(r.mol).formula, 'C2H6O');
  const kept = parseSDF(text, { keepHydrogens: true })[0];
  assert.equal(kept.mol.atoms.length, 9);
  assert.equal(analyze(kept.mol).formula, 'C2H6O');
  assert.equal(readStructure(text).records[0].smiles, 'OCC');
});

test('带映射号的氢、D / T、H2、质子都原样保留', () => {
  const water = parseMolfile(v2000([atom('O'), atom('H', { x: 1, map: 7 }), atom('H', { x: -1 })], [bond(1, 2), bond(1, 3)])).mol;
  assert.deepEqual(water.atoms.map(a => [a.el, a.h, a.map]), [['O', 1, undefined], ['H', 0, 7]]);
  assert.equal(display(v2000([atom('H'), atom('H', { x: 1 })], [bond(1, 2)])), 'H2');
  assert.equal(display(v2000([atom('H')], [], ['M  CHG  1   1   1'])), 'H+');
  assert.equal(display(v2000([atom('O'), atom('D', { x: 1 }), atom('T', { x: -1 })], [bond(1, 2), bond(1, 3)])), '[2H][3H]O');
});

test('隐含氢：价态字段优先，否则按 MDL 惯例；主族金属补了氢就说明', () => {
  assert.equal(display(v2000([atom('C')])), 'CH4');
  assert.equal(display(v2000([atom('C', { val: 15 })])), 'C');
  assert.equal(display(v2000([atom('N')], [], ['M  CHG  1   1   1'])), 'H4N+');
  assert.equal(display(v2000([atom('S'), atom('O', { x: 1 }), atom('O', { x: -1 }), atom('C', { y: 1 }), atom('C', { y: -1 })], [bond(1, 2, 2), bond(1, 3, 2), bond(1, 4), bond(1, 5)])), 'C2H6O2S');
  // Bu3SnH 一类：三根键的 Sn 还有一个氢；SnCl2、Sn²⁺ 没有
  const cl = n => [[atom('Sn'), ...Array.from({ length: n }, (_, i) => atom('Cl', { x: Math.cos(i), y: Math.sin(i) }))], Array.from({ length: n }, (_, i) => bond(1, i + 2))];
  assert.equal(display(v2000(...cl(3))), 'Cl3HSn');
  assert.equal(display(v2000(...cl(2))), 'Cl2Sn');
  assert.equal(display(v2000([atom('Sn')], [], ['M  CHG  1   1   2'])), 'Sn2+');
  const hydride = parseMolfile(v2000([atom('Al')], [], ['M  CHG  1   1  -1']));
  assert.equal(analyze(hydride.mol).display, 'AlH4−');
  assert.match(hydride.notes.join(), /金属补了氢/);
});

test('自由基：单线态、二重态、三线态分得开；旧式电荷代码 4 是二重态', () => {
  const rad = v => parseMolfile(v2000([atom('C')], [], [`M  RAD  1   1   ${v}`])).mol;
  assert.deepEqual([1, 2, 3].map(v => { const a = analyze(rad(v)); return [a.formula, a.atoms[0].unpaired]; }), [['CH2', 0], ['CH3', 1], ['CH2', 2]]);
  assert.equal(analyze(parseMolfile(v2000([atom('C', { chg: 4 })])).mol).atoms[0].unpaired, 1);
});

test('同位素：M  ISO 用质量数；质量差按最丰同位素，基准有歧义的元素给提示', () => {
  assert.equal(display(v2000([atom('C')], [], ['M  ISO  1   1  13'])), '[13C]H4');
  assert.equal(display(v2000([atom('C', { dd: 1 })])), '[13C]H4');
  assert.equal(display(v2000([atom('C', { dd: 1 }), atom('C', { x: 1 })], [bond(1, 2)], ['M  ISO  1   2  14'])), 'C[14C]H6', 'M  ISO 出现后质量差作废');
  assert.match(parseMolfile(v2000([atom('Br', { dd: 2 })])).notes.join(), /质量差/);
});

test('没读入的内容都写进 notes：楔形键、未展开的缩写、三维坐标', () => {
  const chiral = parseMolfile(v2000([atom('C'), atom('F', { x: 1 }), atom('Cl', { x: -1 }), atom('Br', { y: 1 })], [bond(1, 2, 1, 1), bond(1, 3), bond(1, 4)]));
  assert.match(chiral.notes.join(), /1 根楔形/);
  const alias = parseMolfile(v2000([atom('C')], [], ['A    1', 'OMe']));
  assert.match(alias.notes.join(), /“OMe” 没有展开/);
  assert.deepEqual(parseMolfile(v2000([atom('N')], [], ['A    1', 'NH3'])).notes, []);
  const flat = parseMolfile(v2000([atom('C', { z: 1 }), atom('O', { x: 1, z: -1 })], [bond(1, 2)]));
  assert.match(flat.notes.join(), /三维坐标/);
  assert.equal(flat.mol.atoms[0].x, undefined);
});

test('坐标全在一点（没有坐标的文件）时交给引擎排版', () => {
  const { mol } = parseMolfile(v2000([atom('C'), atom('O')], [bond(1, 2)]));
  assert.equal(mol.atoms[0].x, undefined);
  assert.ok(!/NaN/.test(JSON.stringify(renderMolecule(mol))));
});

test('粘贴时丢了开头空行、没写版本号的老文件也认得', () => {
  assert.equal(display(v2000([atom('C')]).split('\n').slice(2).join('\n')), 'CH4');
  assert.equal(display(v2000([atom('C')]).replace('999 V2000', '')), 'CH4');
  assert.equal(parseMolfile(v2000([atom('C')], [], [], 'Sample V2000')).name, 'Sample V2000', '名称里带 V2000 不会被当成计数行');
});

const V3 = (atoms, bonds, counts = `${atoms.length} ${bonds.length} 0 0 0`) => ['v3', '  test', '', '  0  0  0     0  0            999 V3000', 'M  V30 BEGIN CTAB', `M  V30 COUNTS ${counts}`,
  'M  V30 BEGIN ATOM', ...atoms.map(a => 'M  V30 ' + a), 'M  V30 END ATOM', 'M  V30 BEGIN BOND', ...bonds.map(b => 'M  V30 ' + b), 'M  V30 END BOND', 'M  V30 END CTAB', 'M  END', ''].join('\n');
test('V3000：不连续的原子序号、续行、CHG / RAD / MASS / VAL', () => {
  const r = parseMolfile(V3(['10 N 0 0 0 1 CHG=1 -\nM  V30 MASS=15', '25 C 1.5 0 0 2', '7 O 3 0 0 0 CHG=-1'], ['1 1 10 25', '2 1 25 7']));
  assert.equal(analyze(r.mol).display, 'CH5[15N]O');
  assert.deepEqual(r.mol.atoms.map(a => a.map), [1, 2, undefined]);
  assert.equal(display(V3(['1 C 0 0 0 0 RAD=2'], [])), 'CH3');
  assert.equal(display(V3(['1 Na 0 0 0 0 VAL=-1'], [])), 'Na');
});

test('读不准的内容报错并指出位置，不猜', () => {
  const two = [atom('C'), atom('C', { x: 1 })];
  const bad = [
    [v2000([atom('R#')]), /第 5 行：原子 1 是 “R#”.*不支持/], [v2000([atom('A')]), /不支持/], [v2000([atom('Zz')]), /不在元素表里/],
    [v2000(two, [bond(1, 2, 4)]), /第 7 行：芳香键（4）不支持.*凯库勒/], [v2000(two, [bond(1, 2, 8)]), /任意键/], [v2000(two, [bond(1, 5)]), /第 7 行：键引用了不存在的原子 5（共 2 个）/],
    [v2000(two, [bond(1, 1)]), /不能和自己成键/], [v2000(two, [bond(1, 2), bond(2, 1)]), /重复成键/],
    [v2000(two, [bond(1, 2)], ['M  CHG  1   9   1']), /第 8 行：M  CHG 引用了不存在的原子 9/], [v2000(two, [bond(1, 2)], ['M  CHG  2   1   1']), /声明了 2 项/],
    [v2000(two, [bond(1, 2)], [' M  CHG  1   1   1']), /列没有对齐/], [v2000(two, [bond(1, 2)], ['M  RGP  1   1   1']), /R 基/], [v2000(two, [bond(1, 2)], ['M  ALS   1  2 F C   N   ']), /原子列表/],
    [v2000([atom('C').replace('0.0000', 'abcdef')]), /第 5 行：x 坐标 “abcdef” 不是数字/], [v2000([]), /没有原子/],
    [v2000(two, [bond(1, 2)]).replace('M  END\n', ''), /缺少 M  END/], ['x\n\n\n  5  4  0  0  0  0  0  0  0  0999 V2000\n' + atom('C') + '\nM  END\n', /计数行说有 5 个原子/],
    [V3(['1 C 0 0 0 0'], ['1 1 1 2']), /不存在的原子 2/], [V3(['1 C 0 0 0 0'], [], '2 0 0 0 0'), /COUNTS 行说有 2 个原子/], [V3(['1 [C,N] 0 0 0 0'], []), /原子列表/], [V3(['1 C 0 0 0 0', '2 Pd 1 0 0 0'], ['1 9 1 2']), /配位键/],
    ['hello', /不是 molfile/], ['', /为空/], [null, /为空/], ['<?xml version="1.0"?>\n<CDXML/>', /CDXML/], ['$RDFILE 1\n', /RDF/], ['$RXN\n', /没有分子|整数|\$MOL/],
  ];
  for (const [text, re] of bad) assert.throws(() => readStructure(text), e => e instanceof ChemError && re.test(e.message), JSON.stringify(text)?.slice(0, 200));
  assert.throws(() => readStructure(v2000([atom('C')]), { format: 'pdb' }), /format 只能是/);
});

test('SDF 里的坏记录：默认报出是第几条，tolerant 时只标记那一条', () => {
  const text = [v2000([atom('C')], [], [], 'good'), '$$$$\n', v2000([atom('R1')], [], [], 'bad'), '> <id>\n2\n\n$$$$\n', v2000([atom('O')], [], [], 'last'), '$$$$\n'].join('');
  assert.throws(() => parseSDF(text), /SDF 第 2 条记录（bad）：第 12 行/);
  const r = readStructure(text, { tolerant: true });
  assert.equal(r.format, 'sdf');
  assert.deepEqual(r.records.map(x => [x.name, x.smiles, !!x.error]), [['good', 'C', false], ['bad', null, true], ['last', 'O', false]]);
  assert.equal(r.records[1].data.id, '2');
});

test('RXN（V2000 与 V3000）→ 带映射号的反应 SMILES，可以直接核对守恒与配平', () => {
  for (const f of ['modules-sn2.rxn', 'modules-sn2-v3000.rxn']) {
    const r = parseRXN(fixture(f));
    assert.equal(r.reaction, '[CH3:1][Br:2].[OH-:3]>CO.[Na+]>[CH3:1][OH:3].[Br-:2]', f);
    assert.equal(checkReaction(r.reaction).balanced, true);
    assert.equal(balanceReaction(r.reaction).status, 'already_balanced');
    assert.deepEqual(readStructure(fixture(f)).records.map(x => x.role), ['reactant', 'reactant', 'product', 'product', 'agent', 'agent']);
  }
  assert.throws(() => parseRXN(fixture('modules-sn2.rxn').replace(/^ {2}2 {2}2 {2}2/m, '  3  2  2')), /计数行说有 3 个反应物/);
  assert.throws(() => parseRXN(fixture('modules-sn2.rxn').replace(' Br ', ' R# ')), /反应物 1：第 \d+ 行.*R 基/);
});

test('读入的 mol 可以直接当机理规格的 species[].mol', () => {
  const r = readStructure(fixture('modules-sn2.rxn')).records, sp = (role, ids) => r.filter(x => x.role === role).map((x, i) => ({ id: ids[i], mol: x.mol }));
  const v = verifyMechanism({ title: 'SN2', frames: [{ species: sp('reactant', ['me', 'oh']), arrows: [{ from: 'oh:3', to: 'me:1' }, { from: ['me:1', 'me:2'], to: 'me:2' }] }, { species: sp('product', ['p', 'br']) }] });
  assert.deepEqual([v.ok, v.summary.warnings], [true, 0]);
});

test('tidySmiles：能省的方括号都省掉，读回来是同一个分子', () => {
  assert.equal(tidySmiles('[CH3][CH2][OH]'), 'CCO');
  assert.equal(tidySmiles('[CH3:1][CH2]Br'), '[CH3:1]CBr');
  for (const s of ['[CH3]', '[Na+].[Cl-]', '[13CH4]', 'CS(C)(=O)=O', 'C[N+](=O)[O-]', 'c1ccc2[nH]ccc2c1', '[H][H]', '[CH2]', 'C1CC2CCC1C2', '[SH4]', 'ClC(Cl)(Cl)Cl']) assert.ok(compareMolecules(s, tidySmiles(s)).sameConnectivity, `${s} → ${tidySmiles(s)}`);
});
