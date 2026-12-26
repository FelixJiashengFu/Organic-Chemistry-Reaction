// Independent oracle for small balanced graphs. Enumerate all element- and
// isotope-preserving bijections without importing any search/bound helpers.
// The generator checks a scoring algorithm, not plausible reaction pathways.
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analyze, mapReaction, parseReaction, toMol, writeSmiles } from '../core/index.js';

function graph(text) {
  const mol = toMol(text), states = analyze(mol).atoms;
  const labels = mol.atoms.map(a => (a.isotope ?? '') + a.el);
  const edges = labels.map(() => new Uint8Array(labels.length));
  for (const b of mol.bonds) edges[b.a][b.b] = edges[b.b][b.a] = b.aromatic ? 5 : b.order;
  return { labels, edges, states, atoms: mol.atoms };
}

function enumerate(a, b) {
  const n = a.labels.length, p = [], seen = [];
  let best = Infinity, ties = [], permutations = 0;
  function visit(i, cost) {
    if (i === n) {
      permutations++;
      if (cost < best) { ties = []; best = cost; }
      if (cost === best) ties.push(p.slice());
      return;
    }
    for (let j = 0; j < n; j++) {
      if (seen[j] || a.labels[i] !== b.labels[j]) continue;
      const x = a.atoms[i], y = b.atoms[j];
      let extra = 5 * Math.abs(x.h - y.h) + Math.abs(x.charge - y.charge)
        + 2 * Math.abs((a.states[i].unpaired ?? 0) - (b.states[j].unpaired ?? 0))
        + (Boolean(x.aromatic) === Boolean(y.aromatic) ? 0 : 6);
      for (let k = 0; k < i; k++) {
        const l = a.edges[i][k], r = b.edges[j][p[k]];
        if (l === r) continue;
        if (!l || !r) extra += x.el === 'H' || a.atoms[k].el === 'H' ? 5 : 12;
        else extra += l === 5 || r === 5 ? 2 : 4 * Math.abs(l - r);
      }
      p[i] = j; seen[j] = true;
      visit(i + 1, cost + extra);
      seen[j] = false;
    }
  }
  visit(0, 0);
  return { best, ties, permutations };
}

export function checkOptimum(raw) {
  const { left, right } = parseReaction(raw);
  const a = graph(left), b = graph(right);
  const size = a.labels.length;
  // Isotope labels allow larger ring systems without a factorial blowup.
  const counts = new Map();
  let permutations = 1;
  for (const el of a.labels) {
    const n = (counts.get(el) || 0) + 1;
    counts.set(el, n);
    permutations *= n;
  }
  assert.deepEqual([...a.labels].sort(), [...b.labels].sort(), raw);
  assert.ok(size <= 24 && permutations <= 40320, raw);
  const opt = enumerate(a, b), l = enumerate(a, a), r = enumerate(b, b);
  // Zero-cost self-matches are automorphisms. Enumerating each orbit once
  // leaves a partition of all optimal permutations into distinct classes.
  const classes = new Map();
  let count = 0;
  for (const p of opt.ties) {
    if (classes.has(p.join())) continue;
    for (const g of l.ties) for (const h of r.ties) classes.set(g.map(i => h[p[i]]).join(), count);
    count++;
  }
  assert.equal(classes.size, opt.ties.length, raw);
  const m = mapReaction(raw, { explainMapping: true });
  assert.equal(m.source, 'inferred', raw);
  assert.equal(m.analysis.candidates.length, m.alternatives.length + 1, raw);
  const results = [m.reaction, ...m.alternatives].map((text, index) => {
    assert.equal(m.analysis.candidates[index].cost.total, opt.best, raw);
    const pairs = mapReaction(text).pairs;
    assert.equal(pairs.length, size, text);
    const key = pairs.map(pair => pair.right).join();
    assert.ok(classes.has(key), 'Non-optimal assignment for ' + raw);
    return classes.get(key);
  });
  assert.equal(new Set(results).size, results.length, raw);
  assert.deepEqual([m.ambiguous, m.truncated, results.length], [count > 1, count > 4, Math.min(4, count)], raw);
  // When capped, the search may stop before encountering a duplicate.
  if (!m.truncated || m.symmetryCollapsed) assert.equal(m.symmetryCollapsed, count < classes.size, raw);
  return { permutations: opt.permutations + l.permutations + r.permutations,
    symmetry: count < classes.size, ambiguous: count > 1, capped: count > 4,
    projected: m.analysis.method === 'ring_projection' };
}

// Seeded small graphs with matched valence inventories. Include disconnected
// components, rings, radicals, explicit H, multiple bonds and repeated labels.
function sketch(elements, totalOrder, radicals, random) {
  const valence = { C: 4, O: 2, N: 3, H: 1, F: 1 };
  const atoms = Array.from(elements, el => ({ el, h: valence[el] })), bonds = [];
  for (let i = atoms.length - 1; i > 0; i--) {
    const j = random(i + 1);
    [atoms[i], atoms[j]] = [atoms[j], atoms[i]];
  }
  for (let t = 0; t < totalOrder; t++) {
    const options = [];
    for (let a = 0; a < atoms.length; a++) for (let b = 0; b < a; b++) {
      if (!atoms[a].h || !atoms[b].h) continue;
      const bond = bonds.find(x => x.a === a && x.b === b);
      if (!bond || bond.order < 3) options.push({ a, b, bond });
    }
    if (!options.length) return null;
    const { a, b, bond } = options[random(options.length)];
    if (bond) bond.order++;
    else bonds.push({ a, b, order: 1 });
    atoms[a].h--; atoms[b].h--;
  }
  if (radicals) {
    const sites = atoms.filter(a => a.h && a.el !== 'H');
    if (!sites.length) return null;
    sites[random(sites.length)].h--;
  }
  return writeSmiles({ atoms, bonds });
}

export function checkGenerated(attempts) {
  let state = 659348;
  const random = n => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return Math.floor(state / 2 ** 32 * n);
  };
  const totals = { checked: 0, permutations: 0, symmetry: 0, ambiguous: 0, capped: 0, projected: 0 };
  function check(a, b) {
    const result = checkOptimum(a + '>>' + b);
    totals.checked++;
    for (const key of Object.keys(result)) totals[key] += Number(result[key]);
  }
  for (const pool of [
    ['CC(O)C', 'COCC', 'CCCO'], ['C1CC1O', 'C1COC1', 'CC(C)=O', 'CCC=O'],
    ['[NH4+].[OH-]', 'N.O'], ['C1=CC=CC=C1', 'c1ccccc1', 'C=CC=CC#C'],
    ['[2H]N.O', 'N.O[2H]'], ['[O-]C=O.[NH4+]', 'OC=O.N'], ['C=C.[H][H]', '[H]CC[H]'],
    ['[13CH3]CC', 'C[13CH2]C'],
  ]) for (const a of pool) for (const b of pool) check(a, b);
  const inventories = ['CCCCC', 'CCCOO', 'CCCCCC', 'CCCCCO', 'CCCNCC', 'CCCCHF', 'CCNCOOH', 'CCCNCO',
    'CCCOONC', 'CCCCCCO', 'CNCNCNH', 'CCCCCHH', 'CCCCCOO', 'CCCCCCH', 'CCCCCNN', 'CCCCCCC'];
  for (let i = 0; i < attempts; i++) {
    const elements = inventories[random(inventories.length)];
    const order = elements.length - 2 + random(4), radical = random(4) === 0;
    const left = sketch(elements, order, radical, random), right = sketch(elements, order, radical, random);
    if (!left || !right) continue;
    check(left, right);
    if (i % 3 === 0) check(right, left);
  }
  return totals;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const attempts = Number(process.argv[2] ?? 24000);
  if (!Number.isSafeInteger(attempts) || attempts < 0) throw new Error('Expected a nonnegative number of trials');
  console.log(checkGenerated(attempts));
}
