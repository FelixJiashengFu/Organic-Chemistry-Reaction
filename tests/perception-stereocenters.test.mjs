// OCB-10：潜在立体中心以前只看中性 sp3 碳、双键只看 C=C，所以亚砜 / 磷 / 季铵 / 硅中心与 C=N、N=N 的
// 顺反几何整类漏判，连 SMILES 里明写的 [C@H] 都没列进候选。基准来自 RDKit 的 FindPotentialStereo。
import test from 'node:test';
import assert from 'node:assert/strict';
import { stereocenters, hybridization } from '../core/index.js';

const chiral = smi => stereocenters(smi).chiralCandidates;
const ez = smi => stereocenters(smi).ezCandidates.map(p => p.join('-'));

test('远端支链差异继续传播，等长支链及显式氢的不同写法不会产生假立体中心', () => {
  for (const n of [10, 16, 32, 120]) {
    const chain = 'C'.repeat(n);
    assert.deepEqual(chiral(chain + 'C(F)' + chain), []);
    assert.deepEqual(chiral(chain + 'C(F)' + chain + 'C'), [n]);
    assert.deepEqual(chiral(chain + 'C(F)' + chain + '[H]'), []);
    assert.deepEqual(ez(chain + 'C(' + chain + ')=C(F)Cl'), []);
    assert.deepEqual(ez(chain + 'C(' + chain + 'C)=C(F)Cl'), [n + '-' + (2 * n + 2)]);
    assert.deepEqual(chiral('O' + chain + 'C(F)' + chain + 'N'), [n + 1]);
    assert.deepEqual(chiral('O' + chain + 'C(F)' + chain + 'O'), []);
  }
});

test('杂原子立体中心：亚砜 S、磷中心、桥头 N', () => {
  // 奥美拉唑：亚砜的 S（原子 11）。以前共轭校正把它判成 sp2，连带整类漏掉
  const omeprazole = 'COc1ccc2[nH]c(nc2c1)S(=O)Cc1ncc(C)c(OC)c1C';
  assert.equal(hybridization(omeprazole)[11], 'sp3');
  assert.deepEqual(chiral(omeprazole), [11]);
  // 甲基苯基亚砜：两个取代基不同 → 是中心；二甲亚砜两个甲基相同 → 不是
  assert.deepEqual(chiral('CS(=O)c1ccccc1'), [1]);
  assert.deepEqual(chiral('CS(C)=O'), []);
  // 四取代磷（膦酸酯 / 磷酰胺）
  assert.deepEqual(chiral('CC(C)(C)P(=O)(C)OC'), [4]);
  assert.deepEqual(chiral('COP(=O)(OC)OC'), []); // 三个 OMe 等价
});

test('C=N、N=N 的顺反几何', () => {
  assert.deepEqual(ez('c1ccc(cc1)/N=N/c1ccccc1'), ['6-7']);  // 偶氮苯
  assert.deepEqual(ez('CC(C)=NO'), []);                      // 丙酮肟：两个甲基等价，没有 E/Z
  assert.deepEqual(ez('CC=NO'), ['1-2']);                    // 乙醛肟：有
  assert.deepEqual(ez('CC=CC'), ['1-2']);                    // 普通烯烃照旧
  assert.deepEqual(ez('CC(C)=C(C)C'), []);                   // 四甲基乙烯照旧没有
});

test('同位素能区分取代基，编号或显式写普通氢不能', () => {
  for (const s of ['CC([2H])O', 'FC([2H])([3H])[H]', 'CC(F)[13CH3]', 'CC(F)C[2H]', '[18OH]C(O)C']) {
    assert.deepEqual(chiral(s), [1], s);
  }
  for (const s of ['CC([H])O', 'FC([2H])([2H])[H]', '[CH3:1]C(F)[CH3:2]', '[2H]CC(F)C[2H]']) {
    assert.deepEqual(chiral(s), [], s);
  }
  assert.deepEqual(ez('FC=C[2H]'), ['1-2']);
  assert.deepEqual(ez('FC=C([2H])[3H]'), ['1-2']);
  assert.deepEqual(ez('FC=C([2H])[2H]'), []);
  assert.deepEqual(ez('FC=C[H]'), []);
  assert.deepEqual(ez('CC([13CH3])=C(F)Cl'), ['1-3']);
});

test('同一芳基的不同遍历方向或凯库勒式不制造手性中心，邻位与对位仍有区别', () => {
  for (const s of ['Fc1ccccc1C(F)c1ccccc1F', 'Fc1ccccc1C(F)c1c(F)cccc1',
    'Fc1ccccc1C(F)C1=CC=CC=C1F', 'c1ccncc1C(F)c1cccnc1']) {
    assert.deepEqual(chiral(s), [], s);
  }
  assert.deepEqual(chiral('Fc1ccccc1C(F)c1ccc(F)cc1'), [7]);
});

test('两个立方烷基只因最小环基的选择不同，不能把它们之间的 CHF 判成手性中心', () => {
  const s = 'C12C3C4C5C(C(F)C67C8C9C%10C8C6C%10C97)(C1C35)C24';
  assert.ok(!chiral(s).includes(5));
});

test('SMILES 里明写的手性原子一定列出来', () => {
  const r = stereocenters('C[C@H]([2H])O');
  assert.deepEqual(r.chiralCandidates, [1]);
  assert.deepEqual(r.specifiedAtoms, [1]);
  // 普通写法不带这个字段
  assert.equal(stereocenters('CC(F)Cl').specifiedAtoms, undefined);
  assert.deepEqual(chiral('CC(F)Cl'), [1]);
});

test('note 说清楚还判不了什么：桥环碳与具体构型', () => {
  const note = stereocenters('C1CC2CCC1C2').note;
  assert.match(note, /桥头碳/);
  assert.match(note, /不给 R\/S 与 E\/Z/);
  assert.deepEqual(chiral('C1CC2CCC1C2'), []); // 降冰片烷：仍然判不出（记录在案）
});
