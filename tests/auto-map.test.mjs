import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isotopeProbe, mapReaction, reactionCenter, checkReaction, draftMechanism } from '../core/index.js';
import { checkOptimum, checkGenerated } from '../tools/check-mapping-optima.mjs';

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

test('65–2048 个显式原子的长链取代、加成、酯化和重排输入顺序', () => {
  for (const n of [65, 80, 128, 256, 257, 512, 1024, 2048]) {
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

test('直链变成单支链能在预算内证实最低代价，保留各自不同的断键选择', () => {
  for (const n of [40, 80, 128, 256, 512, 2048]) {
    const raw = 'C'.repeat(n) + '>>' + 'C'.repeat(n / 2 - 1) + '(C)' + 'C'.repeat(n / 2);
    const m = mapReaction(raw);
    assert.deepEqual([m.source, m.ambiguous, m.truncated, m.alternatives.length], ['inferred', true, true, 3]);
    const centers = new Set();
    for (const rxn of [m.reaction, ...m.alternatives]) {
      const c = reactionCenter(rxn, { autoMap: false });
      assert.deepEqual([c.status, c.matched], ['complete', n]);
      // A path and a branched tree are nonisomorphic and have equal edge
      // counts. At least one deletion, one insertion and two H changes
      // are necessary. A solution with exactly those edits attains 34.
      assert.deepEqual(c.bonds.map(b => b.kind).sort(), ['broken', 'formed']);
      assert.deepEqual(c.atoms.map(a => a.after.h - a.before.h).sort(), [-1, 1]);
      const edits = flip => c.bonds.map(b => b.kind + b.maps.map(i => flip ? n + 1 - i : i).sort().join()).sort().join('/');
      centers.add([edits(false), edits(true)].sort()[0]);
    }
    assert.equal(centers.size, 4);
  }
});

test('多个相同旁观分子不产生虚假的备选，也不掩盖真正的不同配对', () => {
  for (const [part, n] of [['CC', 126], ['c1ccccc1', 42], ['CC(O)C', 63], ['CC(C)(C)C', 50]]) {
    const copies = Array(n).fill(part).join('.');
    const c = reactionCenter('CCBr.[OH-].' + copies + '>>' + copies + '.CCO.[Br-]');
    assert.deepEqual([c.status, c.maps, c.mapping.alternatives], ['complete', [2, 3, 4], []]);
    assert.deepEqual([c.mapping.symmetryCollapsed, c.mapping.ambiguous, c.mapping.truncated], [true, false, false]);
    assert.deepEqual(net(reactionCenter(c.mapping.reaction)), net(c));
  }
  const rings = '.c1ccccc1'.repeat(6);
  const ester = mapReaction('CC(=O)O.CCO' + rings + '>>CC(=O)OCC.O' + rings);
  assert.deepEqual([ester.symmetryCollapsed, ester.ambiguous, ester.truncated, ester.alternatives.length],
    [true, true, false, 1]);
  assert.deepEqual(reactionCenter(ester.reaction).maps, [2, 4, 7]);
  assert.deepEqual(reactionCenter(ester.alternatives[0]).maps, [4, 6, 7]);
  // The identical atoms immediately next to oxygen lead to arms of
  // different lengths. Alternating their order defeats a greedy zip.
  const varied = mapReaction('CCBr.[OH-]' + '.CCCOCCCC'.repeat(14) + '>>' +
    'CCO.[Br-]' + '.CCCCOCCC.CCCOCCCC'.repeat(7));
  assert.deepEqual([varied.source, varied.symmetryCollapsed, varied.ambiguous, varied.truncated],
    ['inferred', true, false, false]);
  const marked = mapReaction('F/C=C/F.CC>>F/C=C/F.CC');
  assert.deepEqual([marked.ambiguous, marked.symmetryCollapsed], [true, false]);
});

test('大量不同电荷的人工图也按完整电荷代价配对，不为每对原子分配所有中间层', () => {
  const ions = Array.from({ length: 22 }, (_, i) => '[Fe-' + (i + 1) + ']');
  const c = reactionCenter(ions.join('.') + '>>' + [...ions].reverse().join('.'));
  assert.deepEqual([c.status, c.maps, c.mapping.ambiguous], ['complete', [], false]);
  assert.deepEqual(c.mapping.pairs.map(p => p.right), ions.map((_, i) => ions.length - i - 1));
});

test('多个不相邻的分支各自需要一次断键和成键，双向都能验证最低代价', () => {
  for (const branches of [10, 40, 80]) {
    const chain = 'C'.repeat(3 * branches + 2), tree = 'CC(C)'.repeat(branches) + 'CC';
    for (const raw of [chain + '>>' + tree, tree + '>>' + chain]) {
      const c = reactionCenter(raw);
      assert.equal(c.status, 'complete', raw);
      for (const kind of ['broken', 'formed']) assert.equal(c.bonds.filter(b => b.kind === kind).length, branches);
      assert.equal(c.atoms.length, 2 * branches);
      assert.deepEqual(net(reactionCenter(c.mapping.reaction)), net(c));
    }
  }
});

test('烷基和碳骨架保留只影响同分排序，外加同位素仍优先', () => {
  for (const x of ['O', 'N', 'S']) {
    const raw = 'C' + x + '.CC(=O)' + x + 'CC>>CC(=O)' + x + 'C.CC' + x;
    const c = reactionCenter(raw, { explainMapping: true });
    assert.deepEqual(c.bonds.map(b => b.maps), [[2, 4], [4, 6]], raw);
    assert.deepEqual(c.mapping.analysis.candidates.map(k => k.cost.total), [34, 34]);
    assert.ok(c.mapping.ambiguous && !c.mapping.truncated);
    assert.ok(reactionCenter(c.mapping.alternatives[0]).bonds.some(b => b.elements.join('') === 'CC'));
  }
  const opening = reactionCenter('C1CO1.CO>>OCCOC');
  assert.ok(opening.mapping.ambiguous);
  assert.deepEqual(opening.bonds.map(b => b.elements), [['C', 'O'], ['C', 'O']]);
  assert.deepEqual(opening.atoms.map(a => a.el), ['O', 'O']);
  // An isotope forces a carbon transfer that would otherwise rank second.
  const tagged = reactionCenter('C1CO1.[13CH3]O>>O[13CH2]COC');
  assert.equal(tagged.status, 'complete');
  assert.ok(tagged.bonds.some(b => b.elements.join('') === 'CC'));
  assert.ok(tagged.mapping.reaction.includes('[13CH2:4]'));
});

test('单分支重排按等长臂归类，双向与全排列一致，带环和同位素的图不走该捷径', () => {
  for (const y of ['CC(C)C', 'CC(C)CC', 'CCC(CC)CC', 'CC(CC)CCC']) {
    const path = y.replace(/[()]/g, '');
    for (const raw of [path + '>>' + y, y + '>>' + path]) {
      const c = reactionCenter(raw, { explainMapping: true });
      assert.equal(c.mapping.analysis.method, 'chain_projection');
      assert.ok(c.mapping.analysis.candidates.every(k => k.cost.total === 34));
      checkOptimum(raw);
    }
  }
  for (const raw of ['C1CC1.CCCC>>C1CC1.CC(C)C', '[13CH3]CCC>>[13CH3]C(C)C',
    'C1CC1.CC>>C1CC1CC', 'C=CCC>>C=C(C)C']) {
    assert.notEqual(mapReaction(raw, { explainMapping: true }).analysis?.method, 'chain_projection', raw);
  }
});

test('2048 原子探针、反向编号、重复离子和带编号回读', () => {
  const tail = 'C'.repeat(2046);
  const c = reactionCenter(tail + 'Br.[OH-]>>[Br-].O' + tail, { probeMap: 2048 });
  const { probe } = c.mapping.analysis;
  assert.deepEqual(c.maps, [2046, 2047, 2048]);
  assert.deepEqual([probe.isotope, probe.center.status, probe.center.matched], [18, 'complete', 2048]);
  assert.ok(probe.reaction.includes('[18OH-]'));
  assert.deepEqual(net(reactionCenter(c.mapping.reaction)), net(c));
  assert.throws(() => mapReaction('C>>C', { probeMap: 2049 }), /probeMap/);
  for (const copies of ['.[Na+]'.repeat(2044), '.c1ccccc1'.repeat(340), '.COCC'.repeat(511)]) {
    const raw = 'CCBr.[OH-]' + copies + '>>' + copies.slice(1) + '.CCO.[Br-]';
    const m = reactionCenter(raw);
    assert.deepEqual([m.maps, m.mapping.symmetryCollapsed, m.mapping.ambiguous, m.mapping.truncated],
      [[2, 3, 4], true, false, false]);
    assert.deepEqual(net(reactionCenter(m.mapping.reaction)), net(m));
  }
  // The size guard is for inference. Already numbered molecules still replay.
  const explicit = Array.from({ length: 2049 }, (_, i) => '[OH2:' + (i+1) + ']').join('.');
  const user = reactionCenter(explicit + '>>' + explicit);
  assert.deepEqual([user.matched, user.mapping.source], [2049, 'provided']);
});

test('大量不同电荷的人工输入触发表格保护，不能耗尽内存或报告近似答案', () => {
  const salts = Array.from({ length: 1000 }, (_, i) => '[Fe-' + (i + 1) + ']').join('.');
  const r = checkReaction(salts + '>>' + salts);
  assert.equal(r.balanced, true);
  assert.equal(r.center.mapping.reason, 'search_limit');
  assert.equal(r.center.mapping.reaction, null);
});

test('不守恒、氢表达不同、过大或超预算的反应不输出未经确认的对应', () => {
  const large = 'C'.repeat(2049);
  for (const [raw, reason] of [
    ['CCBr.[OH-]>>CCO', 'unbalanced'], ['[H]O[H]>>O', 'atom_inventory'],
    [large + '>>' + large, 'size_limit'],
    ['C'.repeat(12) + 'C(C)'.repeat(12) + 'CC>>' + 'CC(C)'.repeat(12) + 'CC', 'search_limit'],
  ]) {
    const c = reactionCenter(raw);
    assert.deepEqual([c.mapping.source, c.mapping.reason, c.mapping.reaction, c.maps, c.bonds], ['none', reason, null, [], []]);
    assert.ok(c.mapping.note);
  }
});

test('多环缩扩环，互换方向后仍只列两个可复算的最优方案', () => {
  for (const [size, n] of [[4, 64], [5, 4], [6, 8], [6, 42], [7, 12], [10, 25]]) {
    const ring = k => 'C1' + 'C'.repeat(k - 1) + '1';
    const a = ring(size).repeat(n), b = (ring(size - 1) + 'C').repeat(n);
    for (const raw of [a + '>>' + b, b + '>>' + a]) {
      const c = reactionCenter(raw, { explainMapping: true }), m = c.mapping;
      assert.deepEqual([c.status, c.matched, m.ambiguous, m.truncated], ['complete', n * size, true, false]);
      assert.equal(m.analysis.method, 'ring_projection');
      assert.equal(m.alternatives.length, 1);
      const { analysis, ...regular } = m;
      assert.deepEqual(regular, mapReaction(raw));
      for (const [i, text] of [m.reaction, ...m.alternatives].entries()) {
        const replay = reactionCenter(text, { autoMap: false });
        const candidate = analysis.candidates[i];
        assert.deepEqual([candidate.maps, candidate.bonds, candidate.atoms], [replay.maps, replay.bonds, replay.atoms]);
        assert.deepEqual(candidate.cost, { broken: 12 * n, formed: 12 * n, hydrogen: 10 * n,
          order: 0, aromatic: 0, charge: 0, unpaired: 0, total: 34 * n });
        assert.equal(replay.bonds.length, 2 * n);
        assert.equal(replay.atoms.length, 2 * n);
      }
    }
  }
  const copies = s => Array(42).fill(s).join('.');
  const independent = mapReaction(copies('C1CCCCC1') + '>>' + copies('C1CCCC1C'));
  assert.deepEqual([independent.pairs.length, independent.symmetryCollapsed, independent.ambiguous, independent.truncated],
    [252, true, false, false]);
});

test('2048 原子连接环与独立环的完整候选可双向复算', () => {
  for (const separator of ['', '.']) {
    const copies = s => Array(256).fill(s).join(separator);
    const a = copies('C1CCCCCCC1'), b = copies('C1CCCCCC1C');
    for (const raw of [a + '>>' + b, b + '>>' + a]) {
      const c = reactionCenter(raw, { explainMapping: true });
      assert.deepEqual([c.matched, c.mapping.analysis.method, c.mapping.truncated, c.mapping.ambiguous],
        [2048, 'ring_projection', false, !separator]);
      for (const item of c.mapping.analysis.candidates) {
        assert.equal(item.cost.total, 8704);
        assert.equal(item.bonds.length, 512);
      }
      assert.deepEqual(net(reactionCenter(c.mapping.reaction)), net(c));
    }
  }
});

test('重复的线性或同尺寸环状旁观组分不占用其他环的原子，也不额外制造并列结果', () => {
  const before = 'C1CCCCC1'.repeat(8), after = 'C1CCCC1C'.repeat(8);
  for (const rest of ['O.O.O.O.O.O', 'CC.CC.CC', '[Na+].[Na+].[Na+].[Na+]',
    'C1CCCCC1', 'C1CCCCC1.C1CCCCC1', 'OC1CCCCC1', 'CC1CCCCC1', 'c1ccccc1.c1ccccc1']) {
    const m = mapReaction(before + '.' + rest + '>>' + rest + '.' + after, { explainMapping: true });
    assert.equal(m.source, 'inferred', rest);
    assert.deepEqual([m.ambiguous, m.truncated, m.alternatives.length], [true, false, 1], rest);
    for (const c of m.analysis.candidates) {
      assert.equal(c.cost.total, 272, rest);
      assert.ok(c.maps.every(k => k <= 48), rest);
    }
  }
});

test('环投影和未达到投影下界的回退结果与全排列核对，包括同位素、杂环及独立组分', () => {
  for (const [a, b] of [
    ['C1CCC1C1CCC1', 'C1CC1CC1CC1C'], ['C1CCC1.C1CCC1', 'C1CC1C.C1CC1C'],
    ['C1CNC1C1CCN1', 'C1CN1CC1CC1N'], ['[13CH2]1CCC1C1CCC1', '[13CH2]1CC1CC1CC1C'],
    ['C1CCC1C1CC1', 'C1CC1CC1CC1'], ['C1CC1C1CC1', 'C1CCCC1=C'],
  ]) {
    checkOptimum(a + '>>' + b);
    checkOptimum(b + '>>' + a);
  }
  assert.equal(mapReaction('C1CC1C1CC1>>C1CCCC1=C', { explainMapping: true }).analysis.method, 'branch_and_bound');
});

test('按需解释同分方案，区分共同位点、相同编辑和原子的产物去向', () => {
  const raw = 'CC(=O)O.CCO>>CC(=O)OCC.O';
  const { analysis: a, ...regular } = mapReaction(raw, { explainMapping: true });
  assert.deepEqual(regular, mapReaction(raw));
  assert.equal(a.method, 'branch_and_bound');
  assert.deepEqual(a.commonMaps, [4, 7]);
  assert.deepEqual(a.variableMaps, [2, 6]);
  assert.deepEqual([a.commonBonds, a.commonAtoms], [[], []]);
  assert.deepEqual(a.products, ['C4H8O2', 'H2O']);
  assert.deepEqual(a.destinations[3], { map: 4, el: 'O', tracer: 18, right: [6, 3], components: [1, 0], positions: [0, 3] });
  assert.deepEqual(a.destinations[6].components, [0, 1]);
  for (const c of a.candidates) assert.deepEqual(c.cost, {
    hydrogen: 10, broken: 12, formed: 12, charge: 0, unpaired: 0, aromatic: 0, order: 0, total: 34,
  });
  const tagged = mapReaction('CC(=O)O.CC[18OH]>Cl>CC(=O)[18O]CC.O', { explainMapping: true }).analysis;
  assert.equal(tagged.destinations[6].isotope, 18);
  assert.deepEqual(tagged.destinations[6].components, [0]);
  assert.deepEqual(tagged.commonBonds, tagged.candidates[0].bonds);
  assert.deepEqual(tagged.commonAtoms, tagged.candidates[0].atoms);
  const crossing = mapReaction('C1.C1>>C1.C1', { explainMapping: true }).analysis;
  assert.deepEqual(crossing.products, ['C2H6']);
  assert.deepEqual(crossing.destinations.map(d => d.components[0]), [0, 0]);
  const capped = mapReaction('C'.repeat(40) + '>>' + 'C'.repeat(19) + '(C)' + 'C'.repeat(20),
    { explainMapping: true }).analysis;
  assert.equal(capped.truncated, true);
  assert.equal(capped.candidates.length, 4);
  for (const text of [mapped, '[CH3:1]C>>C[CH3:1]', 'C>>O', '[H]O[H]>>O']) {
    assert.ok(!('analysis' in mapReaction(text, { explainMapping: true })));
  }
  assert.throws(() => mapReaction(raw, { explainMapping: 1 }), /explainMapping/);
  assert.ok(!('analysis' in mapReaction(raw, { autoMap: false, explainMapping: true })));
});

test('同位素模拟只约束所选假设，清除两端编号、保留试剂和构型标记并独立重算', () => {
  const raw = 'CC(=O)O.CCO>[Na+:4]>CC(=O)OCC.O';
  const m = mapReaction(raw, { explainMapping: true });
  const snapshot = structuredClone(m);
  for (const index of [0, 1]) {
    const trial = isotopeProbe(m, 4, index);
    assert.deepEqual(mapReaction(raw, { probeMap: 4, probeIndex: index }).analysis.probe, trial);
    const [l, agents, r] = trial.reaction.split('>');
    assert.equal(agents, '[Na+:4]');
    assert.doesNotMatch(l + r, /:\d+\]/);
    assert.match(l, /\[18OH\]/);
    assert.match(r, index ? /\[18O\]/ : /\[18OH2\]/);
    assert.deepEqual(trial.center, reactionCenter(trial.reaction));
    assert.deepEqual(trial.center.bonds, m.analysis.candidates[index].bonds);
    assert.deepEqual([trial.center.mapping.ambiguous, trial.center.mapping.analysis], [false, undefined]);
  }
  assert.deepEqual(m, snapshot);
  assert.ok(isotopeProbe(m, 1).center.mapping.ambiguous, 'a spectator label cannot distinguish the two oxygen routes');
  assert.throws(() => isotopeProbe(m, 8), /probeMap/);
  assert.throws(() => isotopeProbe(m, 1, 2), /probeIndex/);
  assert.throws(() => mapReaction(raw, { probeIndex: 1 }), /probeMap/);
  assert.throws(() => mapReaction(mapped, { probeMap: 1 }), /自动映射/);
  assert.throws(() => mapReaction(raw, { autoMap: false, probeMap: 1 }), /probeMap/);
  assert.throws(() => mapReaction(raw, { probeMap: '1' }), /probeMap/);
  const isotope = mapReaction('[18OH2].O>>O.[18OH2]', { explainMapping: true });
  assert.throws(() => isotopeProbe(isotope, 1), /覆盖/);
  assert.equal(isotopeProbe(isotope, 2).isotope, 17);
  assert.throws(() => mapReaction('[18OH2].[17OH2].O>>O.[18OH2].[17OH2]', { probeMap: 3 }), /示踪/);
  const stereo = mapReaction('Cl[C@H](F)C/C=C/Br>>Cl[C@@H](F)C/C=C/Br', { probeMap: 2 });
  assert.match(stereo.analysis.probe.reaction, /\[13C@H\].*\/.*\/.*>>.*\[13C@@H\]/);
  assert.equal(mapReaction('c1ccccc1>>c1ccccc1', { probeMap: 1 }).analysis.probe.center.status, 'complete');
});

test('在小分子上穷举配对，核对最小代价与歧义标记', t => {
  for (const raw of [reaction, 'C=C.BrBr>>BrCCBr', 'C=CC=C.C=C>>C1CC=CCC1', 'CC(=O)O.CCO>>CC(=O)OCC.O',
    'CCOC>>CCCO', 'CC(C)O>>CCCO', 'CN.CBr>>CNC.Br', 'COC>>CCO', 'CCC.O>>CCO.C', '[13CH3]O.C>>[13CH4].CO',
    '[CH3].[Br][Br].[Br]>>CBr.[Br].[Br]', '[H]C([O-])O.C=O>>O=CO.[H][CH2][O-]', '[H]Cl.N>>[Cl-].[NH3+][H]']) {
    checkOptimum(raw);
  }
  const report = checkGenerated(100);
  assert.ok(report.checked > 150 && report.symmetry && report.capped && report.ambiguous);
  t.diagnostic(JSON.stringify(report));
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
