import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mapReaction, reactionCenter, checkReaction, parseReaction, toMol, draftMechanism, analyze } from '../core/index.js';

const reaction = 'CCBr.[OH-]>>CCO.[Br-]';
const mapped = '[CH3:1][CH2:2][Br:3].[OH-:4]>>[CH3:1][CH2:2][OH:4].[Br-:3]';
const net = c => { const { mapping, ...rest } = c; return rest; };

test('未编号的取代直接定位净变化，映射可重放，也可交给草稿引擎', () => {
  const c = reactionCenter(reaction);
  assert.equal(c.status, 'complete');
  assert.deepEqual(c.maps, [2, 3, 4]);
  assert.deepEqual(c.bonds.map(b => [b.kind, b.maps]), [['broken', [2, 3]], ['formed', [2, 4]]]);
  assert.deepEqual(c.atoms.map(x => [x.map, x.before.charge, x.after.charge]), [[3, 0, -1], [4, -1, 0]]);
  assert.deepEqual(mapReaction(reaction), c.mapping);
  assert.equal(c.mapping.reaction, mapped);
  assert.equal(c.mapping.source, 'inferred');
  assert.equal(c.mapping.ambiguous, false);
  assert.deepEqual(net(reactionCenter(mapped)), net(c));
  const draft = draftMechanism(c.mapping.reaction);
  assert.equal(draft.verify.ok, true);
  assert.equal(draft.steps[0].arrows.length, 2);
});

test('显式映射优先，即使有遗漏、0 号、重复编号或同位素错配，也不会被自动覆盖', () => {
  for (const raw of [mapped, '[CH3:0]CBr.[OH-]>>[CH3:0]CO.[Br-]', '[CH4:3]>>[CH4:9]']) {
    const mapping = mapReaction(raw);
    assert.equal(mapping.source, 'provided');
    assert.equal(mapping.reaction, raw);
    assert.deepEqual(checkReaction(raw), checkReaction(raw, { autoMap: false }));
  }
  for (const raw of ['[CH4:3].[CH4:3]>>[CH4:3].[CH4:2]', '[13CH4:1].[CH4:2]>>[13CH4:2].[CH4:1]', '[CH5]>>[CH5]']) {
    const c = reactionCenter(raw);
    assert.deepEqual([c.status, c.mapping.reason, c.mapping.reaction, c.maps], ['invalid', 'invalid', null, []]);
  }
  const c = reactionCenter(reaction, { autoMap: false });
  assert.deepEqual([c.status, c.mapping.reason, c.bonds], ['unmapped', 'disabled', []]);
  assert.throws(() => checkReaction(reaction, { autoMap: 'false' }), /autoMap/);
});

test('保留中间试剂、卤素、环、芳香氢、构型标记以及显式 H，不交换同位素', () => {
  const raw = 'Cl[C@H](F)C/C=C/Br>O.[Na+:99]>Cl[C@@H](F)C/C=C/Br';
  const m = mapReaction(raw);
  assert.equal(m.reaction, '[Cl:1][C@H:2]([F:3])[CH2:4]/[CH:5]=[CH:6]/[Br:7]>O.[Na+:99]>[Cl:1][C@@H:2]([F:3])[CH2:4]/[CH:5]=[CH:6]/[Br:7]');
  assert.equal(m.pairs.length, 7);
  assert.deepEqual(reactionCenter(raw).maps, []);
  assert.match(mapReaction('c1cc[nH]c1>>[nH]1cccc1').reaction, /\[nH:4\]/);
  assert.deepEqual(reactionCenter('c1ccccc1>>C1=CC=CC=C1').maps, []);
  const labeled = reactionCenter('CC(=O)O.CC[18OH]>>CC(=O)[18O]CC.O');
  assert.ok(labeled.mapping.reaction.includes('[18O:7]'));
  assert.ok(!labeled.mapping.ambiguous);
  const h = reactionCenter('[2H]Cl.N>>[Cl-].[2H][NH3+]');
  assert.deepEqual(h.bonds.map(b => b.maps), [[1, 2], [1, 3]]);
});

test('双键、单电子与协同成环变化均可追踪', () => {
  const br = reactionCenter('BrBr>>[Br].[Br]');
  assert.equal(br.bonds[0].kind, 'broken');
  assert.deepEqual(br.atoms.map(a => a.after.unpaired), [1, 1]);
  const cyclo = reactionCenter('C=CC=C.C=C>>C1CC=CCC1');
  assert.equal(cyclo.bonds.filter(b => b.kind === 'formed').length, 2);
  assert.equal(cyclo.bonds.filter(b => b.kind === 'order').length, 4);
  assert.deepEqual(cyclo.atoms, []);
  const transfer = reactionCenter('[Na].Cl>>[Na+].[Cl-]');
  assert.equal(transfer.mapping.reason, 'unbalanced'); // unbracketed Cl is hydrogen chloride
  assert.deepEqual(reactionCenter('[Na].[Cl]>>[Na+].[Cl-]').atoms.map(x => x.after.charge), [1, -1]);
});

test('同分候选可重放，首选保留醇的 C–O 键，端点不足以证明氧的来源', () => {
  const raw = 'CC(=O)O.CCO>>CC(=O)OCC.O';
  const c = reactionCenter(raw);
  assert.deepEqual(c.bonds.map(b => b.maps), [[2, 4], [2, 7]]);
  assert.ok(c.mapping.ambiguous);
  assert.equal(c.mapping.alternatives.length, 1);
  const alternative = reactionCenter(c.mapping.alternatives[0]);
  assert.deepEqual(alternative.bonds.map(b => b.maps), [[4, 6], [6, 7]]);
  const symmetry = mapReaction('C=C.BrBr>>BrCCBr');
  assert.deepEqual([symmetry.ambiguous, symmetry.symmetryCollapsed, symmetry.alternatives], [false, true, []]);
  const duplicates = mapReaction('C.C.C.C>>C.C.C.C');
  assert.deepEqual([duplicates.symmetryCollapsed, duplicates.ambiguous, duplicates.truncated], [true, false, false]);
  const isotopes = [16, 17, 18];
  const independent = isotopes.map(n => 'O=C[' + n + 'OH].[' + n + 'OH]C').join('.') + '>>' +
    isotopes.map(n => 'O=C[' + n + 'O]C.[' + n + 'OH2]').join('.');
  const capped = mapReaction(independent);
  assert.equal(capped.truncated, true);
  assert.equal(capped.alternatives.length, 3);
});

test('Cannizzaro：显式氢在羰基碳之间转移，不搬动整个氧基团', () => {
  const c = reactionCenter('[H]C([O-])(O)c1ccccc1.O=Cc1ccccc1>>O=C(O)c1ccccc1.[H][CH]([O-])c1ccccc1');
  assert.equal(c.status, 'complete');
  assert.deepEqual(c.bonds.filter(b => b.kind !== 'order').map(b => [b.kind, b.elements]),
    [['broken', ['H', 'C']], ['formed', ['H', 'C']]]);
  assert.equal(c.bonds.filter(b => b.kind === 'order').length, 2);
});

test('自由基链增长：保留旁观溴自由基，区别于同时偶联和均裂', () => {
  const c = reactionCenter('[CH3].[Br][Br].[Br]>>CBr.[Br].[Br]');
  assert.deepEqual(c.maps, [1, 2, 3]);
  assert.equal(c.atoms.length, 2);
  assert.ok(c.mapping.symmetryCollapsed);
});

test('65–256 个显式原子的长链取代、加成、酯化和重排输入顺序', () => {
  for (const n of [65, 80, 128, 256]) {
    const tail = 'C'.repeat(n - 2);
    for (const raw of [tail + 'Br.[OH-]>>' + tail + 'O.[Br-]', '[OH-].Br' + tail + '>>[Br-].' + tail + 'O']) {
      const c = reactionCenter(raw);
      assert.deepEqual([c.matched, c.status, c.mapping.ambiguous], [n, 'complete', false]);
      assert.deepEqual(c.bonds.map(b => b.kind).sort(), ['broken', 'formed']);
      assert.deepEqual(net(reactionCenter(c.mapping.reaction)), net(c));
    }
    const alkene = tail.slice(1);
    const add = reactionCenter(alkene + '=C.BrBr>>' + alkene + '(Br)CBr');
    assert.deepEqual([add.matched, add.bonds.length, add.mapping.symmetryCollapsed], [n, 4, true]);
    const acid = tail.slice(4);
    const ester = reactionCenter(acid + 'C(=O)O.CCO>>' + acid + 'C(=O)OCC.O');
    assert.deepEqual([ester.matched, ester.status, ester.mapping.ambiguous], [n, 'complete', true]);
    assert.deepEqual(ester.bonds.map(b => b.maps), [[n - 5, n - 3], [n - 5, n]]);
  }
});

test('不守恒、氢表达不同、过大或超预算的反应不输出未经确认的对应', () => {
  const large = 'C'.repeat(257);
  for (const [raw, reason] of [
    ['CCBr.[OH-]>>CCO', 'unbalanced'], ['[H]O[H]>>O', 'atom_inventory'],
    [large + '>>' + large, 'size_limit'],
    ['C'.repeat(40) + '>>' + 'C'.repeat(19) + '(C)' + 'C'.repeat(20), 'search_limit'],
  ]) {
    const c = reactionCenter(raw);
    assert.deepEqual([c.mapping.source, c.mapping.reason, c.mapping.reaction, c.maps, c.bonds], ['none', reason, null, [], []]);
    assert.ok(c.mapping.note);
  }
});

// Independent, exhaustive oracle for the small non-aromatic examples below.
// Evaluate every admissible bijection without using the production pruning logic.
test('在小分子上穷举配对，核对最小代价与歧义标记', () => {
  for (const raw of [reaction, 'C=C.BrBr>>BrCCBr', 'C=CC=C.C=C>>C1CC=CCC1', 'CC(=O)O.CCO>>CC(=O)OCC.O',
    'CCOC>>CCCO', 'CC(C)O>>CCCO', 'CN.CBr>>CNC.Br', 'COC>>CCO', 'CCC.O>>CCO.C', '[13CH3]O.C>>[13CH4].CO',
    '[CH3].[Br][Br].[Br]>>CBr.[Br].[Br]', '[H]C([O-])O.C=O>>O=CO.[H][CH2][O-]', '[H]Cl.N>>[Cl-].[NH3+][H]']) {
    const { left, right } = parseReaction(raw), L = toMol(left), R = toMol(right);
    const bond = (mol, i, j) => mol.bonds.find(e => (e.a === i && e.b === j) || (e.a === j && e.b === i))?.order || 0;
    const ls = analyze(L).atoms, rs = analyze(R).atoms;
    const score = permutation => permutation.reduce((sum, j, i) => {
      const a = L.atoms[i], b = R.atoms[j];
      let cost = 5 * Math.abs(a.h - b.h) + Math.abs(a.charge - b.charge) + 2 * Math.abs(ls[i].unpaired - rs[j].unpaired);
      for (let k = 0; k < i; k++) {
        const x = bond(L, i, k), y = bond(R, j, permutation[k]);
        if (x !== y) cost += x && y ? 4 * Math.abs(x - y) : (a.el === 'H' || L.atoms[k].el === 'H' ? 5 : 12);
      }
      return sum + cost;
    }, 0);
    function permutations(src, dst, fn, p = []) {
      const a = src.atoms[p.length];
      if (a) {
        dst.atoms.forEach((b, j) => {
          if (a.el === b.el && a.isotope === b.isotope && !p.includes(j)) permutations(src, dst, fn, [...p, j]);
        });
      } else fn(p);
    }
    function symmetries(g) {
      const autos = [];
      permutations(g, g, p => {
        if (g.atoms.every((a, i) => a.charge === g.atoms[p[i]].charge && a.h === g.atoms[p[i]].h) &&
          g.bonds.every(e => bond(g, p[e.a], p[e.b]) === e.order)) autos.push(p);
      });
      return autos;
    }
    const l = symmetries(L), r = symmetries(R);
    const orbit = p => l.flatMap(a => r.map(b => a.map(i => b[p[i]]).join(','))).sort()[0];
    let best = Infinity, count = 0;
    const classes = new Set();
    permutations(L, R, p => {
      const cost = score(p);
      if (cost < best) { best = cost; count = 0; classes.clear(); }
      if (cost === best) { count++; classes.add(orbit(p)); }
    });
    const m = mapReaction(raw);
    assert.equal(m.source, 'inferred', raw);
    const returned = [m.reaction, ...m.alternatives].map(x => mapReaction(x).pairs.map(pair => pair.right));
    const keys = returned.map(orbit);
    assert.ok(returned.every(p => score(p) === best), raw);
    assert.ok(keys.every(k => classes.has(k)) && new Set(keys).size === keys.length, raw);
    assert.deepEqual([m.ambiguous, m.truncated, m.alternatives.length, m.symmetryCollapsed],
      [classes.size > 1, classes.size > 4, Math.min(3, classes.size - 1), count > classes.size], raw);
  }
});

test('教学库所有自动映射的主方案与备选均一一对应，逐项复算，不把覆盖率当作实验准确率', t => {
  const lines = fs.readFileSync(new URL('../data/reaction-families.csv', import.meta.url), 'utf8').trim().split(/\r?\n/).slice(1);
  let ties = 0, total = 0;
  for (const line of lines) {
    const raw = line.split(',')[2], c = reactionCenter(raw);
    assert.equal(c.mapping.source, 'inferred', raw);
    assert.equal(c.status, 'complete', raw);
    assert.ok(c.bonds.length, raw);
    assert.deepEqual(c.mapping, mapReaction(raw), raw);
    if (c.mapping.ambiguous) ties++;
    const seen = new Set();
    for (const candidate of [c.mapping.reaction, ...c.mapping.alternatives]) {
      assert.ok(!seen.has(candidate));
      seen.add(candidate);
      const report = checkReaction(candidate, { autoMap: false });
      assert.ok(report.balanced, raw);
      assert.equal(report.center.status, 'complete', raw);
      assert.equal(report.center.matched, c.matched);
      if (candidate === c.mapping.reaction) {
        assert.deepEqual(net(report.center), net(c));
        assert.deepEqual(report.center.mapping.pairs, c.mapping.pairs);
      }
      total++;
    }
  }
  t.diagnostic(lines.length + ' inputs / ' + total + ' mappings / ' + ties + ' tied inputs');
});
