// OCB-01：小写芳香环的凯库勒化以前跟着 SMILES 的书写顺序走，同一个环换个起始原子就把双键挪到别的键上。
// 机理逐帧核验按映射号对照键级，于是“同一个环、同样的映射号、只是写法不同”的两帧会报出整圈 ±1 的假变化，
// 而文档（spec-format.md、README.en.md）写的是“核验只读分子图，与版面无关：SMILES 书写顺序都不改变结论”。
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMol } from '../core/index.js';

// 按映射号给出每根键的键级：'1-2:2' 表示映射号 1 与 2 之间是双键
const byMap = smi => {
  const m = toMol(smi);
  return m.bonds
    .filter(b => m.atoms[b.a].map != null && m.atoms[b.b].map != null)
    .map(b => {
      const x = m.atoms[b.a].map, y = m.atoms[b.b].map;
      return `${Math.min(x, y)}-${Math.max(x, y)}:${b.order}`;
    })
    .sort()
    .join(' ');
};

test('编了映射号的芳香环：换个起始原子写，凯库勒式不变', () => {
  // 审计里的那张苄溴 SN2 图，第 2 帧换了环的起始原子（benzyl-same-order / benzyl-reordered）
  const writings = [
    '[Br:8][CH2:7][c:1]1[cH:2][cH:3][cH:4][cH:5][cH:6]1',
    '[cH:2]1[cH:3][cH:4][cH:5][cH:6][c:1]1[CH2:7][Br:8]',
    '[cH:4]1[cH:5][cH:6][c:1]([CH2:7][Br:8])[cH:2][cH:3]1',
    '[c:1]1([CH2:7][Br:8])[cH:6][cH:5][cH:4][cH:3][cH:2]1',
  ];
  const want = byMap(writings[0]);
  for (const w of writings) assert.equal(byMap(w), want, `写法 ${w} 的凯库勒式与第一种不同`);
  // 确实排出了交替的单双键（3 根双键），不是全部单键
  assert.equal(want.split(' ').filter(x => x.endsWith(':2')).length, 3);
});

test('稠环与杂环同样与写法无关', () => {
  // 萘：两种写法（从桥头原子起 / 从边上原子起）
  const naph = [
    '[c:1]1[cH:2][cH:3][c:4]2[cH:5][cH:6][cH:7][cH:8][c:9]2[cH:10]1',
    '[cH:5]1[cH:6][cH:7][cH:8][c:9]2[cH:10][c:1]([cH:2][cH:3][c:42]12)',
  ];
  const a = byMap('[cH:1]1[cH:2][cH:3][c:4]2[cH:5][cH:6][cH:7][cH:8][c:9]2[cH:10]1');
  const b = byMap('[cH:5]1[cH:6][cH:7][cH:8][c:9]2[cH:10][cH:1][cH:2][cH:3][c:4]12');
  assert.equal(a, b);
  // 吡咯（[nH] 供孤对，不参与分双键）与咪唑
  assert.equal(
    byMap('[cH:1]1[cH:2][cH:3][nH:4][cH:5]1'),
    byMap('[nH:4]1[cH:5][cH:1][cH:2][cH:3]1'),
  );
  assert.equal(
    byMap('[cH:1]1[n:2][cH:3][nH:4][cH:5]1'),
    byMap('[nH:4]1[cH:5][cH:1][n:2][cH:3]1'),
  );
  void naph;
});

test('没有映射号时凯库勒式仍按 SMILES 序号排（旧行为不变）', () => {
  // 这些是渲染与现有测试依赖的结果：苯、萘、芘、联苯的键级串必须和 v2.4.0 一致
  const orders = smi => toMol(smi).bonds.map(b => b.order).join('');
  assert.equal(orders('c1ccccc1'), '212121');
  assert.equal(orders('c1ccc2ccccc2c1'), '21212121121');
  assert.equal(orders('c1ccc(cc1)c1ccccc1'), '2121211212121');
  assert.equal(orders('c1cc2ccc3cccc4ccc(c1)c2c34'), '2121212121212111211');
});
