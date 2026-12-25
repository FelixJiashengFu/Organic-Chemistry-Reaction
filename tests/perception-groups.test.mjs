// OCB-09：官能团识别以前把 “有 C=O 又不是前面几种” 一律当酮（CO₂、烯酮、异氰酸酯、硫酯都成了酮），
// 二硫键两头各报一次硫醚，亚磺酸报成亚砜，酰化 / 脒 / 硫代酰胺的氮报成自由胺，磺酰胺一个硫基团都不报。
// 期望值按审计里用的 SMARTS（见 oc-perception.md 的 fgcmp.py）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectFunctionalGroups, predictIR, estimatePkaSites, descriptors } from '../core/index.js';

const ids = smi => detectFunctionalGroups(smi).map(g => `${g.id}:${g.count}`);

test('羰基家族：累积双键、硫酯、碳酸酯、氨基甲酸酯、脲不再报成酮', () => {
  assert.deepEqual(ids('O=C=O'), ['carbon_dioxide:1']);
  assert.deepEqual(ids('C=C=O'), ['ketene:1', 'alkene:1']); // 烯酮那根 C=C 照旧也算烯烃
  assert.deepEqual(ids('CN=C=O'), ['isocyanate:1']);          // 以前是 ketone + imine
  assert.deepEqual(ids('CN=C=S'), ['isothiocyanate:1']);
  assert.deepEqual(ids('CCSC(C)=O'), ['thioester:1']);        // 以前是 ketone + thioether
  assert.deepEqual(ids('COC(=O)OC'), ['carbonate:1']);
  assert.deepEqual(ids('COC(=O)NC'), ['carbamate:1']);
  assert.deepEqual(ids('NC(N)=O'), ['urea:1']);               // 以前是 amide + amine_primary
  assert.deepEqual(ids('CC(N)=S'), ['thioamide:1']);          // 以前是 amine_primary，还给了一条伯胺 N–H
  assert.deepEqual(ids('CC(=N)N'), ['amidine:1']);
  assert.deepEqual(ids('NC(N)=N'), ['guanidine:1']);
});

test('真正的酮 / 醛 / 酸 / 酯 / 酰胺 / 酰卤照旧', () => {
  assert.deepEqual(ids('CC(=O)C'), ['ketone:1']);
  assert.deepEqual(ids('O=C1CCCCC1'), ['ketone:1']);
  assert.deepEqual(ids('CC=O'), ['aldehyde:1']);
  assert.deepEqual(ids('CC(=O)O'), ['carboxylic_acid:1']);
  assert.deepEqual(ids('CC(=O)[O-]'), ['carboxylate:1']);
  assert.deepEqual(ids('CC(=O)OC'), ['ester:1']);
  assert.deepEqual(ids('CC(=O)Cl'), ['acyl_halide:1']);
  assert.deepEqual(ids('CC(=O)NC'), ['amide:1']);
  assert.deepEqual(ids('CC(=O)OC(C)=O'), ['anhydride:1']);
});

test('硫家族：二硫键只报一次，亚磺酸不是亚砜，磺酰胺要报出来', () => {
  assert.deepEqual(ids('CSSC'), ['disulfide:1']);          // 以前 thioether:2
  assert.deepEqual(ids('S1SSSSSSS1'), ['disulfide:8']);    // S₈ 以前 thioether:8
  assert.deepEqual(ids('CSC'), ['thioether:1']);
  assert.deepEqual(ids('CS(=O)O'), ['sulfinic_acid:1']);   // 以前 sulfoxide:1
  assert.deepEqual(ids('CS(C)=O'), ['sulfoxide:1']);
  assert.deepEqual(ids('CS(=O)(=O)C'), ['sulfone:1']);
  assert.deepEqual(ids('CS(=O)(=O)O'), ['sulfonic_acid:1']);
  // 对甲苯磺酰胺：以前只报一个芳香环
  assert.deepEqual(ids('Cc1ccc(cc1)S(N)(=O)=O'), ['aromatic_ring:1', 'sulfonamide:1']);
});

test('酰化 / 脒 / 硫代酰胺 / 磺酰胺上的氮不再当自由胺（pKa 表也跟着不报）', () => {
  for (const smi of ['NC(N)=O', 'CC(N)=S', 'CC(=N)N', 'Cc1ccc(cc1)S(N)(=O)=O', 'CC(=O)N']) {
    assert.equal(ids(smi).some(x => x.startsWith('amine_') || x.startsWith('aniline')), false, smi);
    assert.equal(estimatePkaSites(smi).sites.some(s => /胺共轭酸/.test(s.group)), false, smi);
  }
  // 真胺仍然要报
  assert.deepEqual(ids('CCN'), ['amine_primary:1']);
  assert.deepEqual(ids('CCNC'), ['amine_secondary:1']);
  assert.deepEqual(ids('CCN(C)C'), ['amine_tertiary:1']);
  // 2-氨基吡啶：环内的 C=N 是芳香键，不能因此把芳胺吃掉
  assert.deepEqual(ids('Nc1ccccn1'), ['aromatic_ring:1', 'aniline:1']);
  assert.deepEqual(ids('Nc1ccccc1'), ['aromatic_ring:1', 'aniline:1']);
});

test('带单电子的氮不是胺：氮宾没有 N–H，也没有胺的碱性', () => {
  // 苯基氮宾：一个 N–H 都没有，却一直被报成芳胺（v2.4.0 起就是如此），
  // 连带 estimatePkaSites 给出 ArNH₃⁺ 的 pKaH、predictIR 给出 3380 cm⁻¹ 的 N–H 伸缩带
  assert.deepEqual(ids('[N]c1ccccc1'), ['aromatic_ring:1']);
  assert.equal(estimatePkaSites('[N]c1ccccc1').sites.some(s => /胺共轭酸/.test(s.group)), false);
  assert.equal(predictIR('[N]c1ccccc1').bands.some(b => b.peak === 3380), false);
  // 真的苯胺不受影响
  assert.deepEqual(ids('Nc1ccccc1'), ['aromatic_ring:1', 'aniline:1']);
  assert.ok(predictIR('Nc1ccccc1').bands.some(b => b.peak === 3380));
});

test('脲与氨基甲酸酯仍给酰胺 I 带，C–N 仍不算可旋转键', () => {
  const bands = predictIR('NC(N)=O').bands.map(b => b.peak);
  assert.ok(bands.includes(1660), '脲应当有酰胺 I 带');
  assert.ok(bands.includes(3350), '伯酰胺 N–H 双峰');
  assert.equal(descriptors('NC(N)=O').rotatableBonds, 0);     // 两根 C–N 都是部分双键
  assert.equal(descriptors('COC(=O)NC').rotatableBonds, 1); // 只有 O–C(=O) 一根：两头的甲基都只连一个重原子
  assert.equal(descriptors('CN(C)C=O').rotatableBonds, 0);    // DMF
});
