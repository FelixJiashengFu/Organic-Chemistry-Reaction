// OCF-B1（短期措施）：SMILES 的立体标记只读不存，但必须明说。
// 带 @ / @@ 或 / \ 的分子携带 stereoIgnored，analyze 与 render 的结果都要露出来。
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, toMol, renderMolecule, scene } from '../core/index.js';

test('写了立体标记的分子带 stereoIgnored 与 stereoMarks', () => {
  const z = toMol('C/C=C\\C');
  assert.equal(z.stereoIgnored, true);
  assert.deepEqual(z.stereoMarks.bonds, [[0, 1], [2, 3]]);
  assert.deepEqual(z.stereoMarks.atoms, []);

  const chiral = toMol('C[C@H](O)F');
  assert.equal(chiral.stereoIgnored, true);
  assert.deepEqual(chiral.stereoMarks.atoms, [1]);

  // 没有标记就没有这个字段（不要给所有分子加噪声）
  assert.equal(toMol('CC=CC').stereoIgnored, undefined);
  assert.equal(toMol('CC(O)F').stereoIgnored, undefined);
});

test('analyze 露出 stereoIgnored 并给出说明', () => {
  const a = analyze('C/C=C\\C');
  assert.equal(a.stereoIgnored, true);
  assert.deepEqual(a.stereoMarks.bonds, [[0, 1], [2, 3]]);
  assert.ok(a.notes.some(n => /立体标记/.test(n)), JSON.stringify(a.notes));

  const b = analyze('C[C@@H](O)F');
  assert.equal(b.stereoIgnored, true);
  assert.ok(b.notes.some(n => /立体标记/.test(n)));

  const plain = analyze('CC=CC');
  assert.equal(plain.stereoIgnored, undefined);
  assert.ok(!plain.notes.some(n => /立体标记/.test(n)));
});

test('render 的 SVG 根元素标出 data-stereo-ignored', () => {
  assert.match(renderMolecule('C/C=C\\C'), /<svg[^>]*data-stereo-ignored="true"/);
  assert.match(renderMolecule('C[C@H](O)F'), /<svg[^>]*data-stereo-ignored="true"/);
  assert.doesNotMatch(renderMolecule('CC=CC'), /data-stereo-ignored/);
  // scene 的返回对象也带这个标志，供 MCP / 命令行取用
  assert.equal(scene([{ id: 'm', mol: 'C/C=C\\C' }]).stereoIgnored, true);
  assert.equal(scene([{ id: 'm', mol: 'CC=CC' }]).stereoIgnored, undefined);
});

test('E / Z 两种写法画出的图仍然相同：标志是说明，不是修复', () => {
  const e = renderMolecule('C/C=C/C'), z = renderMolecule('C/C=C\\C');
  assert.equal(e.replace(/data-stereo-ignored="true"/, ''), z.replace(/data-stereo-ignored="true"/, ''));
  assert.match(e, /data-stereo-ignored/);
});
