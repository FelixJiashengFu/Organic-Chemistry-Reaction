// OCB-05：稠合多环芳烃（共用内部原子）以前一律判成 0 个芳香环，TPSA 0、每个环原子都当烯烃，
// 指纹也因此随写法变化，两种写法的芘被判成构造异构体。
import test from 'node:test';
import assert from 'node:assert/strict';
import { aromaticRings, detectFunctionalGroups, descriptors, compareMolecules, hybridization } from '../core/index.js';

const rings = smi => aromaticRings(smi).rings.length;
const aromAtoms = smi => aromaticRings(smi).atomSet.size;

test('苯系稠环：每个六元环各 6π 就是芳香，不受体系总数 4n 影响', () => {
  // 体系总 π 电子是 4n（芘 16、苝 20、晕苯 24），按体系总数判会全部落空
  const cases = {
    'c1cc2ccc3cccc4ccc(c1)c2c34': [4, 16],                  // 芘 pyrene
    'c1cc2cccc3c4cccc5cccc(c(c1)c23)c45': [5, 20],           // 苝 perylene
    'c1cc2ccc3ccc4ccc5ccc6ccc1c1c2c3c4c5c61': [7, 24],       // 晕苯 coronene
    'c1ccc2c(c1)cc1ccc3cccc4ccc2c1c34': [5, 20],             // 苯并[a]芘 benzo[a]pyrene
    'c1ccc2ccccc2c1': [2, 10],                               // 萘
    'c1ccc2cc3ccccc3cc2c1': [3, 14],                         // 蒽
    'c1ccc2c(c1)ccc1ccccc12': [3, 14],                       // 菲
  };
  for (const [smi, [nr, na]] of Object.entries(cases)) {
    assert.equal(rings(smi), nr, `${smi} 环数`);
    assert.equal(aromAtoms(smi), na, `${smi} 芳香原子数`);
  }
  // 芘的每个碳都是芳香 sp2，不再报成 8 个烯烃
  const pyrene = 'c1cc2ccc3cccc4ccc(c1)c2c34';
  assert.deepEqual(detectFunctionalGroups(pyrene).map(g => g.id), ['aromatic_ring']);
  assert.ok(hybridization(pyrene).every(h => h === 'sp2'));
  assert.equal(descriptors(pyrene).aromaticRingCount, 4);
});

test('两种写法的芘是同一个分子', () => {
  const cmp = compareMolecules('c1cc2ccc3cccc4ccc(c1)c2c34', 'c1c2c3c(cc1)ccc1cccc(c31)cc2');
  assert.equal(cmp.tanimoto, 1);
  assert.equal(cmp.sameConnectivity, true);
  assert.equal(cmp.relationship, '相同连接性');
});

test('非交替稠环仍按体系总 π 判：薁芳香，戊搭烯 / 庚搭烯不芳香', () => {
  assert.equal(rings('c1ccc2cccc2cc1'), 2);        // 薁 azulene：5 + 7，10π
  assert.equal(rings('C1=CC2=CC=CC2=C1'), 0);      // 戊搭烯 pentalene：8π 反芳香
  assert.equal(rings('C1=CC=CC=C2C=CC=CC=C12'), 0); // 庚搭烯 heptalene：12π
});

test('环戊并稠环：芳香的部分留下，普通 C=C 不算芳香', () => {
  // 荧蒽 = 萘 + 苯，由两根单键连成五元环；苊烯 = 萘 + 一根普通 C=C
  assert.equal(rings('c1ccc2c(c1)-c1cccc3cccc2c13'), 3);
  assert.equal(aromAtoms('c1ccc2c(c1)-c1cccc3cccc2c13'), 16);
  const ace = aromaticRings('C1=Cc2cccc3cccc1c23');
  assert.equal(ace.rings.length, 2);
  assert.equal(ace.atomSet.size, 10);
  assert.ok(!ace.atomSet.has(0) && !ace.atomSet.has(1), '五元环上的 C=C 不是芳香键');
});

test('原有判定不变：苯、吡啶、咖啡因、醌、茚酮、䓬鎓、环戊二烯负离子、碲吩', () => {
  assert.equal(rings('c1ccccc1'), 1);
  assert.equal(rings('C1=CC=CC=C1'), 1);
  assert.equal(rings('c1ccncc1'), 1);
  assert.equal(rings('c1ccc2[nH]ccc2c1'), 2);
  assert.equal(rings('Cn1cnc2c1c(=O)n(C)c(=O)n2C'), 1); // 咖啡因：只有咪唑环
  assert.equal(rings('O=C1C=CC(=O)C=C1'), 0);           // 对苯醌
  assert.equal(rings('O=C1CCc2ccccc12'), 1);
  assert.equal(rings('[cH+]1cccccc1'), 1);              // 䓬鎓 7 元环 6π
  assert.equal(rings('[cH-]1cccc1'), 1);                // 环戊二烯负离子
  assert.equal(rings('c1ccsc1'), 1);
  assert.equal(rings('c1ccoc1'), 1);
  assert.equal(rings('c1cc[te]c1'), 1);                 // 碲吩：Te 与 S / Se 一样供孤对
  assert.equal(descriptors('Cn1cnc2c1c(=O)n(C)c(=O)n2C').tpsa, 58.44); // 与 PubChem 一致的既有取舍
});
