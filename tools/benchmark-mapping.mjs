// Internal agreement with the hand-mapped topic steps, not experimental accuracy.
// node tools/benchmark-mapping.mjs [--baseline ../baseline280] [--json]
// A baseline needs package.json and core/. Both engines use the same current corpus.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as current from '../core/index.js';
import { specTopics } from './topic-facts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const stripMaps = smiles => smiles.replace(/:\d+(?=\])/g, '');
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const state = a => [a.charge, a.h, a.nonbonding, a.unpaired];

// Use original reactant labels even if a predicted map uses different numbers.
// A new edit on an unnumbered spectator is a mismatch, never silently discarded.
// Stable @indices identify these atoms across the component-order perturbation.
function edits(center, label = m => m) {
  const bonds = center.bonds.map(b => [b.maps.map(label).sort(), b.before, b.after]).sort();
  const atoms = center.atoms.map(a => [label(a.map), state(a.before), state(a.after)]).sort();
  return { bonds, atoms };
}

function sideOf(frame) {
  let offset = 0;
  return frame.species.map(({ smiles }) => {
    const { atoms } = current.toMol(smiles);
    const labels = atoms.map((a, i) => a.map ?? '@' + (offset + i));
    offset += atoms.length;
    return { smiles, labels };
  });
}

function inputFor(sides, reverse) {
  const ordered = sides.map(parts => reverse ? [...parts].reverse() : parts);
  const mapped = ordered.map(parts => parts.map(p => p.smiles).join('.'));
  const sidesWithoutMaps = mapped.map(stripMaps);
  // Keep bracket form, explicit hydrogen vertices, stereo, isotopes and charges.
  for (const [i, text] of mapped.entries()) {
    const before = current.toMol(text), after = current.toMol(sidesWithoutMaps[i]);
    const graph = mol => [mol.atoms.map(({ map, ...atom }) => atom), mol.bonds];
    assert.deepEqual(graph(before), graph(after), 'Removing maps changed the graph of ' + text);
    assert.ok(after.atoms.every(a => a.map == null));
  }
  const [left, right] = ordered.map(parts => parts.flatMap(p => p.labels));
  return { reaction: sidesWithoutMaps.join('>>'), left, right };
}

function corpus() {
  const cases = [], excluded = [], topics = specTopics(root);
  for (const topic of topics) {
    const spec = JSON.parse(fs.readFileSync(path.join(root, 'topics', topic, 'spec.json'), 'utf8'));
    const report = current.verifyMechanism(spec);
    assert.ok(report.ok, 'Invalid reference specification ' + topic);
    for (const [i, before] of spec.frames.slice(0, -1).entries()) {
      const after = spec.frames[i + 1], id = topic + '/' + (i + 1);
      const skip = reason => excluded.push({ id, reason });
      if (!before.arrows?.length) { skip('no_arrows'); continue; }
      if ([before, after].some(f => f.species.some(s => !s.smiles))) { skip('custom_mol'); continue; }
      // Compare visible structures only. The next frame can add/remove species.
      if (after.enter?.length || after.exit?.length || !same(before.hidden || [], after.hidden || [])) {
        skip('inventory_change'); continue;
      }
      const step = report.coverage.steps[i];
      if (['conservation', 'arrowBonds', 'arrowElectrons', 'unmapped'].some(k => step[k] !== 'checked')) {
        skip('unchecked_reference'); continue;
      }
      const sides = [before, after].map(sideOf);
      const reference = sides.map(parts => parts.map(p => p.smiles).join('.')).join('>>');
      const { center, balanced } = current.checkReaction(reference, { autoMap: false });
      if (!balanced || center.status === 'invalid') { skip('unbalanced_or_invalid'); continue; }
      if (!center.matched || center.missingLeft.length || center.missingRight.length) {
        skip('missing_maps'); continue;
      }
      const original = inputFor(sides, false), reversed = inputFor(sides, true);
      const inventory = smiles => current.toMol(smiles).atoms.map(a => (a.isotope ?? '') + a.el).sort();
      const [left, right] = original.reaction.split('>>').map(inventory);
      if (!same(left, right)) { skip('explicit_atom_inventory'); continue; }
      cases.push({ id, reference, expected: edits(center), original, reversed });
    }
  }
  assert.ok(cases.length, 'No eligible steps');
  const sizes = cases.map(c => c.original.left.length);
  return {
    topics: topics.length, steps: cases.length + excluded.length,
    eligibleTopics: new Set(cases.map(c => c.id.split('/')[0])).size,
    explicitAtomsPerSide: [Math.min(...sizes), Math.max(...sizes)], excluded, cases,
  };
}

function project(center, input) {
  const { left, right } = input;
  const pairs = center.mapping.pairs;
  assert.equal(center.status, 'complete');
  assert.equal(pairs.length, left.length);
  const labels = new Map(), seen = new Set(), rightSeen = new Set();
  let matchedLabels = 0;
  for (const p of pairs) {
    assert.ok(Number.isSafeInteger(p.left) && left[p.left] != null && !seen.has(p.left));
    assert.ok(Number.isSafeInteger(p.right) && right[p.right] != null && !rightSeen.has(p.right));
    assert.ok(Number.isSafeInteger(p.map) && !labels.has(p.map));
    seen.add(p.left); rightSeen.add(p.right);
    labels.set(p.map, left[p.left]);
    if (typeof left[p.left] === 'number' && left[p.left] === right[p.right]) matchedLabels++;
  }
  const predicted = edits(center, m => {
    assert.ok(labels.has(m), 'Missing left index for map ' + m);
    return labels.get(m);
  });
  return { predicted, matchedLabels };
}

function score(engine, example, order) {
  const { id, expected } = example, input = example[order];
  const row = { id, labels: input.left.filter(x => typeof x === 'number').length };
  try {
    const { center } = engine.checkReaction(input.reaction);
    const mapping = center.mapping;
    if (mapping.source !== 'inferred') return { ...row, failure: mapping.reason };
    const { predicted, matchedLabels } = project(center, input);
    const bonds = same(predicted.bonds, expected.bonds), atoms = same(predicted.atoms, expected.atoms);
    // Only returned alternatives count. Do not resolve ties using the gold labels.
    const alternatives = mapping.alternatives.map(reaction => {
      const result = engine.checkReaction(reaction, { autoMap: false });
      return project(result.center, input).predicted;
    });
    return {
      ...row, predicted, matchedLabels, bonds, atoms, joint: bonds && atoms,
      tied: mapping.ambiguous, truncated: mapping.truncated,
      differentCenters: alternatives.some(e => !same(e, predicted)),
      anyReturned: (bonds && atoms) || alternatives.some(e => same(e, expected)),
    };
  } catch (e) {
    return { ...row, failure: 'error', message: e.message };
  }
}

function run(engine, cases, order) {
  const rows = cases.map(c => score(engine, c, order));
  const count = key => rows.filter(r => r[key]).length;
  const sum = key => rows.reduce((n, r) => n + (r[key] || 0), 0);
  const failures = {};
  for (const r of rows) if (r.failure) failures[r.failure] = (failures[r.failure] || 0) + 1;
  return { eligible: rows.length, mapped: rows.length - count('failure'), failures,
    bonds: count('bonds'), atoms: count('atoms'), joint: count('joint'), anyReturned: count('anyReturned'),
    tied: count('tied'), truncated: count('truncated'), differentCenters: count('differentCenters'),
    matchedLabels: sum('matchedLabels'), labels: sum('labels'), rows };
}

// The family labels in this CSV are not ground truth atom maps. Count
// coverage and ambiguity here, independently of the hand-labelled steps.
function familyCoverage(engine) {
  const lines = fs.readFileSync(path.join(root, 'data/reaction-families.csv'), 'utf8').trim().split(/\r?\n/).slice(1);
  const totals = { inputs: lines.length, mapped: 0, tied: 0, truncated: 0, proposals: 0 };
  for (const line of lines) {
    const rxn = line.slice(line.indexOf(',', line.indexOf(',') + 1) + 1);
    const m = engine.mapReaction(rxn);
    if (m.source !== 'inferred') continue;
    totals.mapped++;
    totals.tied += Number(m.ambiguous);
    totals.truncated += Number(m.truncated);
    totals.proposals += 1 + m.alternatives.length;
  }
  return totals;
}

function benchmark(engine, cases) {
  const original = run(engine, cases, 'original'), reversed = run(engine, cases, 'reversed');
  const sensitivity = { modifiedInputs: 0, bothMapped: 0, changedCenters: [], coverageChanged: [] };
  cases.forEach(({ id, original: a, reversed: b }, i) => {
    if (a.reaction === b.reaction) return;
    sensitivity.modifiedInputs++;
    const x = original.rows[i], y = reversed.rows[i];
    if (!!x.failure !== !!y.failure) sensitivity.coverageChanged.push(id);
    if (!x.failure && !y.failure) {
      sensitivity.bothMapped++;
      if (!same(x.predicted, y.predicted)) sensitivity.changedCenters.push(id);
    }
  });
  return { version: engine.VERSION, original, reversed, sensitivity, families: familyCoverage(engine) };
}

const usage = 'node tools/benchmark-mapping.mjs [--baseline ../baseline280] [--json]';
const args = process.argv.slice(2);
if (args.includes('--help')) { console.log(usage); process.exit(0); }
let baseline, json = false;
while (args.length) {
  const arg = args.shift();
  if (arg === '--json') json = true;
  else if (arg === '--baseline' && args.length && !args[0].startsWith('--')) {
    baseline = await import(pathToFileURL(path.resolve(args.shift(), 'core/index.js')).href);
  } else throw new Error(usage);
}

const reference = corpus();
const runs = {};
if (baseline) runs.baseline = benchmark(baseline, reference.cases);
runs.current = benchmark(current, reference.cases);
const notes = [
  'Internal agreement with hand-mapped teaching steps, not experimental accuracy or a held-out test.',
  'All adjacent steps with arrows, verified visible SMILES and matching labels/inventories. Strip only map suffixes.',
  'Hits are exact sets of reactant-labelled bond edits and/or atom states [charge, h, nonbonding, unpaired].',
  'All eligible cases count, including failures. Interchangeable atoms can disagree with a chosen reference label.',
  'matchedLabels counts provided atom pairs recovered by the first prediction. All supplied labels count.',
  'anyReturned includes the first prediction and displayed alternatives. Ties and truncation are engine flags.',
  'differentCenters counts steps with at least one returned alternative that changes the labelled center.',
  'Reversed flips the list of species on each side. It reuses the same cases and is not an independent sample.',
];
if (json) {
  console.log(JSON.stringify({ notes, reference, runs }, null, 2));
} else {
  console.log(notes.join('\n'));
  console.log(reference.topics + ' specs, ' + reference.steps + ' steps. Eligible: ' + reference.cases.length +
    ' steps in ' + reference.eligibleTopics + ' topics, ' + reference.explicitAtomsPerSide.join('–') + ' explicit atoms per side.');
  console.log('Excluded:');
  for (const x of reference.excluded) console.log('  ' + x.id + ' ' + x.reason);
  for (const [name, result] of Object.entries(runs)) {
    console.log('\n' + name + ' v' + result.version);
    for (const mode of ['original', 'reversed']) {
      const { rows, ...counts } = result[mode];
      console.log(mode + ' ' + JSON.stringify(counts));
      for (const r of rows) if (!r.joint) console.log('  ' + r.id + ' ' + (r.failure ? [r.failure, r.message].filter(Boolean).join(' ') :
        [!r.bonds && 'bond miss', !r.atoms && 'atom miss', r.tied && 'tie', r.truncated && 'truncated',
          r.anyReturned && 'alternative matches'].filter(Boolean).join(', ')));
    }
    console.log('sensitivity ' + JSON.stringify(result.sensitivity));
    console.log('Family examples (no reference atom maps) ' + JSON.stringify(result.families));
  }
}
if (Object.values(runs).some(run => run.original.failures.error || run.reversed.failures.error)) process.exitCode = 1;
