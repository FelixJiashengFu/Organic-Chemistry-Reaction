// OCB-08：Ertl 表里查不到的 N / O 环境以前悄悄按 0 计，返回的数字看不出少算了。
// 基准值全部取自 RDKit 2026.09.3 的 rdMolDescriptors._CalcTPSAContribs 逐原子贡献
// （探针按电荷 / 氢数 / 单双三键 / 芳香键 / 单电子数枚举环境，脚本见笔记 oc-perception.md）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { ertlTPSA, descriptors } from '../core/index.js';

test('补上的 O⁺ / N⁺ / N⁻ / 自由基环境不再按 0 计', () => {
  const cases = {
    'c1cc[o+]cc1': 11.30,                 // 吡喃鎓（原来 0）
    'C[O+](C)C': 2.70,                    // 氧鎓（原来 0）
    'CC#[O+]': 19.90,                     // 酰基鎓（原来 0）
    '[NH2-]': 33.50,                      // 酰胺负离子（原来 0）
    'CC#[NH+]': 23.80,                    // 腈鎓（原来 0）
    'CC(C)(C)[O]': 19.90,                 // 烷氧自由基（原来 0）
    '[NH2]': 33.50,                       // 氨基自由基（原来 0）
    'C[N]C': 14.10,                       // 二甲氨基自由基（原来 0）
    'CC1(C)CCCC(C)(C)N1[O]': 23.14,       // TEMPO：N 3.24 + O 19.90（原来只有 3.24）
  };
  for (const [smi, want] of Object.entries(cases)) assert.equal(ertlTPSA(smi), want, smi);
});

test('改正的行：质子化的羰基与醚、水合氢离子、氢氧根、氨与铵、叠氮两端', () => {
  const cases = {
    'CC(C)=[OH+]': 21.40,   // 原来 23.06
    'C[O+]=C': 11.30,       // 氧鎓离子，原来 13.97
    'C[OH+]C': 12.80,       // 原来 16.61
    'C[OH2+]': 22.90,       // 原来 25.58
    '[OH3+]': 33.00,        // 原来 31.50
    '[OH-]': 30.00,         // 原来 23.06（按烷氧负离子算）
    N: 35.00,               // 原来 35.25
    '[NH4+]': 36.50,        // 原来 35.25
    'C=[N+]=[N-]': 36.40,   // 重氮甲烷：N⁺ 14.10 + N⁻ 22.30（原来 3.01 + 12.36 = 15.37）
    'CN=[N+]=[N-]': 48.76,  // 叠氮甲烷：12.36 + 14.10 + 22.30（原来少 21.03，审计里 16 个分子的那一类）
  };
  for (const [smi, want] of Object.entries(cases)) assert.equal(ertlTPSA(smi), want, smi);
});

test('查不到的环境会报出来，而不是悄悄少算', () => {
  // 季铵的 0.00 是表里真有的行，不算“查不到”
  const quat = ertlTPSA('C[N+](C)(C)C', { details: true });
  assert.equal(quat.tpsa, 0);
  assert.deepEqual(quat.unmatched, []);
  // 五配位的氮（画错的结构）表里没有这一行
  const odd = ertlTPSA('C[N](C)(C)(C)C', { details: true });
  assert.deepEqual(odd.unmatched, [1]);
  assert.match(descriptors('C[N](C)(C)(C)C').tpsaNote, /不在 Ertl 表里/);
  // 正常分子的 tpsaUnmatched 是空数组，且不带 tpsaNote
  const asp = descriptors('CC(=O)Oc1ccccc1C(=O)O');
  assert.deepEqual(asp.tpsaUnmatched, []);
  assert.equal(asp.tpsaNote, undefined);
  assert.equal(asp.tpsa, 63.6);
});

test('既有的文献值不受影响', () => {
  const same = {
    'CC(=O)Oc1ccccc1C(=O)O': 63.6,
    'Cn1cnc2c1c(=O)n(C)c(=O)n2C': 58.44,
    '[O-][N+](=O)c1ccccc1': 43.14,
    'CC#N': 23.79,
    C1OC1: 12.53,
    NCCO: 46.25,
    'CC(=O)N': 43.09,
    'C[N+](C)(C)CCO': 20.23,
  };
  for (const [smi, want] of Object.entries(same)) assert.equal(ertlTPSA(smi), want, smi);
});
