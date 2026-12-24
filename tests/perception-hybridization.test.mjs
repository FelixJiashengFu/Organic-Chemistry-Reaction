// OCB-06：杂化状态以前按“双键个数 ≥ 2 就是 sp”判，把砜 / 磺酸酯 / 磺酰胺 / 五价硝基写法的中心判成直线形，
// 并因此把 S(=O)(=O)–X 的单键全部排除在可旋转键之外。
import test from 'node:test';
import assert from 'node:assert/strict';
import { hybridization, descriptors } from '../core/index.js';

test('两根双键不等于 sp：砜、亚砜、磺酰胺、磷酸酯的中心原子是四面体', () => {
  const at = (smi, i) => hybridization(smi)[i];
  assert.equal(at('CS(=O)(=O)C', 1), 'sp3');              // 二甲砜
  assert.equal(at('CS(C)=O', 1), 'sp3');                  // DMSO（亚砜 S 仍是 sp3，不随 S=O 的氧变 sp2）
  assert.equal(at('C[S+](C)[O-]', 1), 'sp3');             // 同一个亚砜的电荷分离写法
  assert.equal(at('Cc1ccc(cc1)S(N)(=O)=O', 7), 'sp3');    // 对甲苯磺酰胺
  assert.equal(at('CS(=O)(=O)[O-]', 1), 'sp3');           // 甲磺酸根
  assert.equal(at('COP(=O)(OC)OC', 2), 'sp3');            // 磷酸三甲酯
  assert.equal(at('CN(=O)=O', 1), 'sp2');                 // 五价硝基写法：平面三角形
  assert.equal(at('[O-][N+](=O)C', 1), 'sp2');            // 两性离子硝基写法
});

test('真正共线的累积双键与三键仍是 sp', () => {
  const at = (smi, i) => hybridization(smi)[i];
  assert.equal(at('C=C=C', 1), 'sp');          // 丙二烯中心碳
  assert.equal(at('C=C=O', 1), 'sp');          // 乙烯酮
  assert.equal(at('O=C=O', 1), 'sp');          // CO₂
  assert.equal(at('CC#N', 1), 'sp');
  assert.equal(at('CC#N', 2), 'sp');           // 腈的 N：1 个 σ + 1 对孤对
  assert.equal(at('[N-]=[N+]=NC', 1), 'sp');   // 叠氮中心 N⁺
  assert.deepEqual(hybridization('CC(=O)N'), ['sp3', 'sp2', 'sp2', 'sp2']); // 酰胺 N 仍按共轭算 sp2
  assert.equal(at('CSc1ccccc1', 1), 'sp2');    // 硫醚 S 经单键与芳环共轭
});

test('砜 / 磺酸酯的单键重新计入可旋转键', () => {
  // 白消安 busulfan：RDKit 非严格计数 7，旧实现给 5
  assert.equal(descriptors('CS(=O)(=O)OCCCCOS(C)(=O)=O').rotatableBonds, 7);
  assert.equal(descriptors('Cc1ccc(cc1)S(=O)(=O)OC').rotatableBonds, 2);        // 对甲苯磺酸甲酯
  assert.equal(descriptors('Cc1cc(NS(=O)(=O)c2ccc(N)cc2)no1').rotatableBonds, 3); // 磺胺甲恶唑
  // 乙酸乙酯等常见分子不受影响
  assert.equal(descriptors('CC(=O)OCC').rotatableBonds, 2);
  assert.equal(descriptors('CC(=O)Oc1ccccc1C(=O)O').rotatableBonds, 3);
});
