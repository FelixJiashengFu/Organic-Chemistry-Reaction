import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSmiles } from '../core/smiles.js';
import { equivalentMappings, fragmentSymmetry } from '../core/map-equivalence.js';

function graph(smiles) {
  const { atoms, bonds, stereoIgnored } = parseSmiles(smiles);
  const edges = atoms.map(() => new Uint8Array(atoms.length)), adjacent = atoms.map(() => []);
  for (const { a, b, order, aromatic } of bonds) {
    edges[a][b] = edges[b][a] = aromatic ? 5 : order;
    adjacent[a].push(b);
    adjacent[b].push(a);
  }
  return { atoms, edges, adjacent, stereoIgnored };
}
const compare = (l, r, p, q, budget = { left: 100000 }) => equivalentMappings(l, r, p, q, budget);

test('free-fragment pruning agrees with exhaustive symmetries fixing every subset of assigned vertices', () => {
  for (const smiles of ['CCC.CCC', 'C1CC1.C1CC1', 'CCCCCC', 'CC(C)C(C)C', 'C1=CC=CC=C1', 'CCO.OCC']) {
    const g = graph(smiles), n = g.atoms.length;
    g.group = g.atoms.map(a => a.el + '/' + a.h);
    const fixed = new Int16Array(n).fill(-1), autos = [];
    function enumerate(p) {
      const i = p.length;
      if (i === n) { autos.push(p); return; }
      for (let j = 0; j < n; j++) if (!p.includes(j) && g.group[i] === g.group[j] &&
        p.every((v, k) => g.edges[i][k] === g.edges[j][v])) enumerate([...p, j]);
    }
    enumerate([]);
    const testPair = fragmentSymmetry(g, fixed, { left: 1000000 });
    assert.equal(fragmentSymmetry(g, fixed, { left: 0 })(0, n - 1), false);
    for (let mask = 0; mask < (1 << n); mask++) {
      for (let i = 0; i < n; i++) fixed[i] = mask & (1 << i) ? i : -1;
      const valid = autos.filter(p => p.every((v, i) => fixed[i] === -1 || v === i));
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        assert.equal(testPair(i, j), valid.some(p => p[i] === j), [smiles, mask, i, j].join(' '));
      }
    }
  }
});

test('permuting either endpoint alone can prove symmetry, including aromatic and disconnected components', () => {
  const chain = graph('CCC'), split = graph('CC.C');
  assert.ok(compare(chain, split, [0, 1, 2], [1, 0, 2]));
  assert.ok(compare(split, chain, [0, 1, 2], [1, 0, 2]));
  assert.ok(compare(graph('c1ccccc1'), graph('c1ccccc1'), [0, 1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 0]));
  assert.ok(compare(graph('CO.CO'), graph('CO.CO'), [0, 1, 2, 3], [2, 3, 0, 1]));
});

test('both sides may need relabeling at once, but the two oxygen paths in Fischer esterification stay distinct', () => {
  const g = graph('CCCC');
  // p and q differ by reversing BOTH chains. Neither individual reversal suffices.
  assert.ok(compare(g, g, [0, 1, 3, 2], [1, 0, 2, 3]));
  assert.equal(compare(graph('CC(=O)O.OCC'), graph('CC(=O)OCC.O'),
    [0, 1, 2, 6, 3, 4, 5], [0, 1, 2, 3, 6, 4, 5]), false);
});

test('element, isotope, attached H, charge, aromaticity, radical and bond order distinguish transition graphs', () => {
  for (const [k, value] of Object.entries({ el: 'N', isotope: 13, h: 3, charge: 1, aromatic: true, radical: 2 })) {
    const g = graph('C.C');
    g.atoms[0][k] = value;
    assert.equal(compare(g, g, [0, 1], [1, 0]), false, k);
  }
  const path = graph('[C]=[C][C]');
  assert.equal(compare(path, path, [0, 1, 2], [2, 1, 0]), false);
  const marked = graph('F/C=C/F');
  assert.equal(compare(marked, marked, [0, 1, 2, 3], [3, 2, 1, 0]), false);
});

test('identical local colors are insufficient: one alternating 8-cycle versus two 4-cycles', () => {
  const g = graph('CC.CC.CC.CC');
  // Each vertex has precisely one lost and one gained single bond.
  assert.equal(compare(g, g, [7, 0, 1, 2, 3, 4, 5, 6], [3, 0, 1, 2, 7, 4, 5, 6]), false);
});

test('all assignment pairs of four atoms agree with explicitly enumerated endpoint automorphisms', () => {
  function permutations(xs) {
    return xs.length ? xs.flatMap(x => permutations(xs.filter(y => y !== x)).map(rest => [x, ...rest])) : [[]];
  }
  const all = permutations([0, 1, 2, 3]);
  const symmetries = g => all.filter(f => f.every((x, i) => g.atoms[x].h === g.atoms[i].h &&
    f.every((y, j) => g.edges[x][y] === g.edges[i][j])));
  for (const [l, r] of [[graph('CCCC'), graph('CCCC')], [graph('C1CCC1'), graph('CC.CC')]]) {
    const left = symmetries(l), right = symmetries(r);
    for (const p of all) {
      const expected = new Set(left.flatMap(u => right.map(v => u.map(i => v[p[i]]).join())));
      for (const q of all) assert.equal(compare(l, r, p, q), expected.has(q.join()), p + ' vs ' + q);
    }
  }
});

test('a shared budget never produces an unproven merge and large twin swaps take the direct path', () => {
  const g = graph('CCCC'), p = [0, 1, 3, 2], q = [1, 0, 2, 3], budget = { left: 9 };
  assert.equal(compare(g, g, p, q, budget), false);
  assert.equal(budget.left, 0);
  assert.equal(compare(g, g, p, p, budget), false);
  for (const bad of [[0, 0, 1, 2], [0, 1, 2, 4], [0, 1], [0, 1, 2, 2.5]]) assert.equal(compare(g, g, p, bad), false);
  const large = graph(Array(256).fill('C').join('.')), ids = Array.from({ length: 256 }, (_, i) => i);
  const swap = ids.slice(), remaining = { left: 300 };
  [swap[0], swap[255]] = [swap[255], swap[0]];
  assert.ok(compare(large, large, ids, swap, remaining));
  assert.ok(remaining.left < 300);
});
