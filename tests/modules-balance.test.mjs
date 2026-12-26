// core/balance.js：自动配平。配平结果一律用 checkReaction 或独立的元素 / 电荷加和再核对一遍。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, balanceReaction, checkReaction, compareMolecules, formatEquation, toMol, toReactionSmiles, SMALL_SPECIES, ChemError } from '../core/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reactions = fs.readFileSync(path.join(root, 'data/reaction-families.csv'), 'utf8').trim().split(/\r?\n/).slice(1).map(l => l.split(',')[2]);
const equations = (rxn, opt) => balanceReaction(rxn, opt).solutions.map(s => s.equation);
const sameMolecule = (a, b) => toMol(a).atoms.length === toMol(b).atoms.length && compareMolecules(a, b).sameConnectivity;

// 不借用 checkReaction：逐物种加总元素、同位素、电荷（电子按 −1 价计）
function residue(solution) {
  const sum = {};
  for (const [side, sign] of [[solution.left, 1], [solution.right, -1]]) for (const x of side) {
    const a = x.smiles === 'e-' ? { charge: -1, elements: {}, isotopes: {} } : analyze(x.smiles);
    for (const [k, n] of [['q', a.charge], ...Object.entries(a.elements), ...Object.entries(a.isotopes)]) sum[k] = (sum[k] || 0) + sign * x.n * n;
  }
  return Object.entries(sum).filter(([, n]) => n);
}
function assertBalanced(r, what) {
  assert.ok(r.solutions.length, `${what}：${r.status} ${r.detail || ''}`);
  for (const s of [...r.solutions, ...(r.examples || [])]) {
    assert.deepEqual(residue(s), [], `${what}：${s.equation}`);
    for (const x of [...s.left, ...s.right]) assert.ok(Number.isSafeInteger(x.n) && x.n > 0, s.equation);
    if (s.reactionSmiles) assert.equal(checkReaction(s.reactionSmiles).balanced, true, s.reactionSmiles);
  }
}

test('已配平、只差系数、要补副产物', () => {
  assert.equal(balanceReaction('CC(=O)O.CCO>>CC(=O)OCC.O').status, 'already_balanced');
  assert.deepEqual([balanceReaction('CCO.O=O>>O=C=O.O').status, equations('CCO.O=O>>O=C=O.O')], ['balanced', ['C2H6O + 3 O2 → 2 CO2 + 3 H2O']]);
  assert.deepEqual(equations('N#N.[H][H]>>N'), ['N2 + 3 H2 → 2 NH3']);
  const r = balanceReaction('CC(=O)O.OCC>>CC(=O)OCC');
  assert.equal(r.status, 'completed');
  assert.deepEqual(r.solutions[0], {
    left: [{ smiles: 'CC(=O)O', n: 1, formula: 'C2H4O2', added: false }, { smiles: 'OCC', n: 1, formula: 'C2H6O', added: false }],
    right: [{ smiles: 'CC(=O)OCC', n: 1, formula: 'C4H8O2', added: false }, { smiles: 'O', n: 1, formula: 'H2O', added: true }],
    equation: 'C2H4O2 + C2H6O → C4H8O2 + H2O*', reactionSmiles: 'CC(=O)O.OCC>>CC(=O)OCC.O',
  });
  assert.match(r.note, /只是提议/);
  assert.equal(equations('OCC(O)CO.CC(=O)O>>CC(=O)OCC(OC(C)=O)COC(C)=O')[0], 'C3H8O3 + 3 C2H4O2 → C9H14O6 + 3 H2O*');
});

test('酸性 / 碱性介质与半反应', () => {
  assert.deepEqual(equations('CCO.[O-][Cr](=O)(=O)O[Cr]([O-])(=O)=O>>CC(=O)O.[Cr+3]', { medium: 'acid' }), ['3 C2H6O + 2 Cr2O7(2−) + 16 H+* → 3 C2H4O2 + 4 Cr(3+) + 11 H2O*']);
  assert.deepEqual(equations('Cc1ccccc1.[O-][Mn](=O)(=O)=O>>O=C([O-])c1ccccc1.O=[Mn]=O', { medium: 'base' }), ['C7H8 + 2 MnO4− → C7H5O2− + 2 MnO2 + H2O* + HO−*']);
  // 用户自己把水写在了错的一侧：介质里的物种按符号归边
  assert.deepEqual(equations('O.CCO.[O-][Cr](=O)(=O)O[Cr]([O-])(=O)=O>>CC(=O)O.[Cr+3]', { medium: 'acid' }), ['3 C2H6O + 2 Cr2O7(2−) + 16 H+* → 3 C2H4O2 + 4 Cr(3+) + 11 H2O*']);
  const half = balanceReaction('CCO>>CC=O', { medium: 'acid' });
  assert.deepEqual([half.status, half.medium, half.solutions[0].equation, half.solutions[0].halfReaction, half.solutions[0].reactionSmiles], ['completed', 'acid', 'C2H6O → C2H4O + 2 H+* + 2 e−*', true, null]);
  assertBalanced(half, '半反应');
});

test('藏掉最小的产物：清单里有的全部补回为第一个答案，清单里没有的说明还差什么', () => {
  let restored = 0, isomer = 0, told = 0;
  for (const rxn of reactions) {
    const [left, right] = rxn.split('>>'), products = right.split('.');
    if (products.length < 2) continue;
    const size = products.map(s => toMol(s).atoms.length), k = size.indexOf(Math.min(...size)), rest = products.filter((_, i) => i !== k).join('.');
    const r = balanceReaction(`${left}>>${rest}`), s = r.solutions[0], added = [...(s?.left || []), ...(s?.right || [])].filter(x => x.added);
    assertBalanced(r, `${left}>>${rest}`);
    if (SMALL_SPECIES.some(x => sameMolecule(x, products[k]))) {
      restored++;
      assert.ok(added.length === 1 && s.right.includes(added[0]) && sameMolecule(added[0].smiles, products[k]), `${left}>>${rest} 应补 ${products[k]}，得到 ${s?.equation}`);
    } else if (added.length === 1 && added[0].formula === analyze(products[k]).formula) { // 丁烯：清单里只有异丁烯，组成对、异构体不一定对
      isomer++;
    } else { // Wittig 的烯烃、Cannizzaro 的醇
      told++;
      assert.ok(r.detail?.includes(`产物一侧还差 ${analyze(products[k]).formula}；`), `${left}>>${rest}：${r.detail}`);
    }
  }
  assert.deepEqual([restored, isomer, told], [112, 2, 16]);
  assert.equal(balanceReaction('CC(C)C(=O)OCC.CC(=O)OCC>>CC(C)C(=O)CC(=O)OCC').solutions[0].equation, 'C6H12O2 + C4H8O2 → C8H14O3 + C2H6O*');
  assert.equal(balanceReaction('C.O=O>>O=C=O').detail, undefined);
});

test('分类数据里的教学反应按原样都是 already_balanced', () => {
  assert.equal(reactions.length, 210);
  for (const rxn of reactions) assert.equal(balanceReaction(rxn).status, 'already_balanced', rxn);
});

test('催化剂与旁观者：不当反应物消耗，也不挡住配平', () => {
  for (const [rxn, eq, idle] of [
    ['CC(=O)O.CCO.[H+]>>CC(=O)OCC', 'C2H4O2 + C2H6O → C4H8O2 + H2O*', ['[H+]']],
    ['CC(=O)O.CCO.c1ccncc1.[Li+]>>CC(=O)OCC', 'C2H4O2 + C2H6O → C4H8O2 + H2O*', ['c1ccncc1', '[Li+]']],
    ['CC(=O)O.CCO.[H+]>>CC(=O)OCC.O.[H+].[H+]', null, null],
    ['CC(=O)OCC.[OH-].[Na+]>>CC(=O)[O-].[Na+]', 'C4H8O2 + HO− → C2H3O2− + C2H6O*', ['[Na+]']],
    ['CC(C)(C)OC(=O)NC.[H+]>>CN', 'C6H13NO2 → CH5N + CO2* + C4H8*', ['[H+]']],
  ]) {
    const r = balanceReaction(rxn);
    assertBalanced(r, rxn);
    if (eq) assert.deepEqual([r.solutions[0].equation, r.solutions[0].spectators.map(x => x.smiles)], [eq, idle], rxn);
  }
  assert.equal(balanceReaction('CC(=O)O.CCO.[H+]>>CC(=O)OCC').solutions[0].reactionSmiles, 'CC(=O)O.CCO>[H+]>CC(=O)OCC.O');
  assert.equal(balanceReaction('CC(=O)O.CCO>OS(=O)(=O)O>CC(=O)OCC').solutions[0].reactionSmiles, 'CC(=O)O.CCO>OS(=O)(=O)O>CC(=O)OCC.O');
});

test('补的物种不把主角晾在一边：燃烧、水解、酰化', () => {
  assert.equal(equations('CCO.O=O>>O=C=O')[0], 'C2H6O + 3 O2 → 2 CO2 + 3 H2O*');
  assert.equal(equations(`${'C'.repeat(18)}.O=O>>O=C=O`)[0], '2 C18H38 + 55 O2 → 36 CO2 + 38 H2O*');
  assert.equal(equations('CC(=O)OCC.O>>CC(=O)O')[0], 'C4H8O2 + H2O → C2H4O2 + C2H6O*');
  assert.equal(equations('CC(C)(Cl)C.[OH-]>>O.[Cl-]')[0], 'C4H9Cl + HO− → H2O + Cl− + C4H8*');
  // 数学上唯一的 1 + 11 → 9 不是想要的答案：按写出的份数补乙酸的式子排第一，唯一解仍列在后面
  const aspirin = balanceReaction('CC(=O)OC(=O)C.OC(=O)c1ccccc1O>>CC(=O)Oc1ccccc1C(=O)O');
  assert.deepEqual([aspirin.status, aspirin.solutions.map(s => s.equation)], ['completed', ['C4H6O3 + C7H6O3 → C9H8O4 + C2H4O2*', 'C4H6O3 + 11 C7H6O3 → 9 C9H8O4']]);
  assert.deepEqual([balanceReaction('CC(=O)OC(=O)C.OC(=O)c1ccccc1O>>CC(=O)Oc1ccccc1C(=O)O', { extra: false }).status], ['balanced']);
});

test('系数不唯一时不替用户挑，给出例子', () => {
  const nitration = balanceReaction('Cc1ccccc1.O[N+](=O)[O-]>>Cc1ccccc1[N+](=O)[O-].Cc1ccc([N+](=O)[O-])cc1.O');
  assert.deepEqual([nitration.status, nitration.nullity, nitration.solutions], ['not_unique', 2, []]);
  assert.match(nitration.detail, /比例只能靠实验定/);
  assert.ok(nitration.examples.length >= 2);
  for (const e of nitration.examples) assert.deepEqual(residue(e), []);
  assert.equal(balanceReaction('OO.[O-][Mn](=O)(=O)=O>>O=[Mn]=O.O=O', { medium: 'base' }).status, 'not_unique');
});

test('有多个线性无关的守恒向量，不一定能把每种产物都放在右边', () => {
  for (const rxn of [
    'C.CC.CCC>>O=C=O.O',       // 缺氧源
    'C.CC>>C=C.C#C',           // 元素都在，但反应物的 H/C 均比产物高
    'CCO.CC(O)C.O=O>>CC=O.CC(C)=O.O.[Na+]',
  ]) {
    const r = balanceReaction(rxn, { extra: false });
    assert.deepEqual([r.status, r.solutions, r.examples], ['impossible', [], undefined], rxn);
  }
  // N₂ 和 NH₃ 的系数必须同为零，剩下的乙醇燃烧只有一组比例。
  const r = balanceReaction('N#N.N.CCO.O=O>>O=C=O.O');
  assert.equal(r.status, 'balanced');
  assert.equal(r.solutions[0].equation, 'C2H6O + 3 O2 → 2 CO2 + 3 H2O');
  assert.deepEqual(r.solutions[0].spectators.map(s => s.smiles), ['N#N', 'N']);
  assertBalanced(r, '忽略被迫取零的物种');
});

test('多解示例覆盖全部可用的反应物，含高维零空间、旁观者和同位素', () => {
  for (const [rxn, dim, used] of [
    ['C.CC.CCC.O=O>>O=C=O.O', 3, 4],
    ['C.CC.CCC.CCCC.CCCCC.O=O.[Na+]>>O=C=O.O', 5, 6],
    ['[13CH4].C.CC.O=O>>O=[13C]=O.O=C=O.O', 3, 4],
  ]) {
    const r = balanceReaction(rxn);
    assert.deepEqual([r.status, r.nullity, r.solutions], ['not_unique', dim, []], rxn);
    assert.ok(new Set(r.examples.map(s => s.equation)).size >= 2, rxn);
    for (const s of r.examples) {
      assert.equal(s.left.length, used, rxn);
      assert.deepEqual(residue(s), [], s.equation);
      assert.ok([...s.left, ...s.right].every(x => Number.isSafeInteger(x.n) && x.n > 0));
    }
  }
  for (const medium of [null, 'acid', 'base']) {
    const lost = balanceReaction('[13CH4].C.CC.CCC.O=O>>O=C=O.O', { medium });
    assert.equal(lost.status, 'impossible');
    assert.match(lost.detail, /\[13C\] 只出现在反应物里/);
    const gained = balanceReaction('C.CC.CCC.O=O>>O=C=O.O.[2H]O', { medium });
    assert.equal(gained.status, 'impossible');
    assert.match(gained.detail, /\[2H\] 只出现在产物里/);
  }
});

test('介质不能取代全部底物，多组可行半反应逐个标明电子', () => {
  for (const medium of ['acid', 'base']) {
    for (const rxn of ['CCO>>O.O=O', 'CCO>>O.O=O.OO']) {
      assert.equal(balanceReaction(rxn, { medium }).status, 'impossible', rxn);
    }
    const r = balanceReaction('[Fe+2].[Sn+2]>>[Fe+3].[Sn+4]', { medium });
    assert.equal(r.status, 'not_unique');
    assert.ok(r.examples.length >= 2);
    for (const s of r.examples) {
      assert.deepEqual([s.halfReaction, s.reactionSmiles, residue(s)], [true, null, []], s.equation);
      assert.ok(s.right.some(x => x.smiles === 'e-' && x.added));
    }
  }
  assert.deepEqual(equations('O>>O=O', { medium: 'base' }), ['4 HO−* → O2 + 2 H2O* + 4 e−*']);
  assert.deepEqual(equations('O=O>>O', { medium: 'acid' }), ['O2 + 4 H+* + 4 e−* → 2 H2O']);
});

test('补全式约去公因数，已配平的输入仍保留原始份数', () => {
  const r = balanceReaction('CC(=O)O.CCO.CC(=O)O.CCO>>CC(=O)OCC.CC(=O)OCC');
  assertBalanced(r, '重复输入的酯化');
  assert.equal(r.solutions[0].equation, 'C2H4O2 + C2H6O → C4H8O2 + H2O*');
  assert.equal(new Set(r.solutions.map(s => s.equation)).size, r.solutions.length);
  const given = balanceReaction('[H][H].[H][H].[H][H].[H][H].O=O.O=O>>O.O.O.O');
  assert.deepEqual([given.status, given.solutions[0].equation], ['already_balanced', '4 H2 + 2 O2 → 4 H2O']);
});

test('同一物种的不同写法算一个：SMILES 次序、凯库勒式、映射号、显式氢、立体标记', () => {
  assert.equal(equations('CCO.OCC.CC(=O)O>>CC(=O)OCC.O')[0], 'C2H6O + C2H4O2 → C4H8O2 + H2O');
  assert.deepEqual(balanceReaction('Cc1ccccc1C.[H][H].BrBr>>CC1=C(C)C=CC=C1.Br').solutions[0].spectators.map(x => x.formula), ['C8H10'], '两侧是同一个邻二甲苯（凯库勒式的两种画法），净变化为 0');
  const r = balanceReaction('[CH3:1][C@@H:2]([OH:3])[H:4].[OH-:5]>>[CH2:1]=[CH2:2].[OH:3][H:4]');
  for (const s of r.solutions) for (const x of [...s.left, ...s.right]) assert.ok(!/[:@]/.test(x.smiles), x.smiles);
  assert.equal(balanceReaction('[CH3:1][CH2:2][OH:3]>>[CH2:1]=[CH2:2]').solutions[0].left[0].smiles, 'CCO');
  assert.equal(balanceReaction('[H][H].O=O>>[H:1][O:2][H:3]').solutions[0].equation, '2 H2 + O2 → 2 H2O');
});

test('同位素标记按示踪原子守恒', () => {
  assert.equal(equations('[13CH3]C(=O)O.CO>>[13CH3]C(=O)OC')[0], 'C[13C]H4O2 + CH4O → C2[13C]H6O2 + H2O*');
  const lost = balanceReaction('[13CH3]O.CC(=O)O>>CC(=O)OC');
  assert.equal(lost.status, 'impossible');
  assert.match(lost.detail, /\[13C\] 只出现在反应物里/);
});

test('配不平时说明原因', () => {
  assert.match(balanceReaction('CCO>>CC[Si](C)(C)C').detail, /Si 只出现在产物里/);
  assert.match(balanceReaction('CC(=O)O.CCO.O>>CC(=O)OCC').detail, /H2O 写在另一侧/);
  assert.equal(balanceReaction('CC(=O)O.CCO>>CC(=O)OCC', { extra: false }).status, 'impossible');
  assert.equal(balanceReaction('CC(=O)O.CCO>>CC(=O)OCC', { maxExtra: 0 }).status, 'impossible');
  assert.match(balanceReaction('CC(=O)O.CCO>>CC#N').detail, /补了两种/);
  assert.match(balanceReaction('CN(=O)=O>>C').warnings[0], /配平仍按它的组成计算/);
});

test('输入校验：报 ChemError，不猜', () => {
  for (const [args, re] of [
    [['CCO'], /反应物>>产物/], [['CCO>>'], /产物一侧是空的/], [['>>CCO'], /反应物一侧是空的/], [[''], /需要反应 SMILES/], [[null], /需要反应 SMILES/], [['CCO..C>>C'], /空的物种/],
    [['CC(>>C'], /反应物 “CC\(”/], [['C>>C', { medium: 'neutral' }], /medium 只能是/], [['C>>C', { extra: 'no' }], /extra 应为/], [['C>>C', { maxExtra: 9 }], /maxExtra 只能是/],
    [['[CH9007199254740995]>>C'], /安全整数/], [['C>>[C+100000000000000000000]'], /安全整数/],
    [[`${Array.from({ length: 25 }, (_, i) => 'C'.repeat(i + 1)).join('.')}>>N`], /最多 24 种/], [[`${'C'.repeat(20001)}>>C`], /超过 20000/],
  ]) assert.throws(() => balanceReaction(...args), e => e instanceof ChemError && re.test(e.message), JSON.stringify(args).slice(0, 80));
});

test('搜索有界：物种多而无解时也很快结束', () => {
  const t = Date.now();
  const r = balanceReaction('NC(N)=O.OP(O)(O)=O.CCS.[Na+].[Cl-].[K+].[Br-].BrBr.O=[N+]([O-])O.c1ccccc1I>>O=C(O)c1ccccc1F.[NH4+].S');
  assert.equal(r.status, 'impossible');
  assert.ok(Date.now() - t < 10000);
});

test('formatEquation 与 toReactionSmiles', () => {
  const [s] = balanceReaction('CCO.[O-][Cr](=O)(=O)O[Cr]([O-])(=O)=O>>CC(=O)O.[Cr+3]', { medium: 'acid' }).solutions;
  assert.equal(formatEquation(s, { unicode: true }), '3 C₂H₆O + 2 Cr₂O₇²⁻ + 16 H⁺* → 3 C₂H₄O₂ + 4 Cr³⁺ + 11 H₂O*');
  assert.equal(formatEquation(balanceReaction('[13CH3]O>>C[18OH]', {}).solutions[0] || { left: [{ n: 1, formula: '[13C]H4O' }], right: [{ n: 1, formula: 'CH4[18O]' }] }, { unicode: true }), '¹³CH₄O → CH₄¹⁸O');
  assert.equal(checkReaction(toReactionSmiles(s)).balanced, true);
  assert.equal(toReactionSmiles({ left: [{ smiles: 'C', n: 300 }], right: [{ smiles: 'C', n: 300 }] }), null);
  for (const x of SMALL_SPECIES) assert.equal(analyze(x).ok, true, x);
});
