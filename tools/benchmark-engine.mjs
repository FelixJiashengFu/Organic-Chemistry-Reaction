// Compare end-to-end latency, including parsing, verification and serialization
// of inferred maps. Run outside parallel CI to avoid scheduling noise.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import * as current from '../core/index.js';

const usage = 'node tools/benchmark-engine.mjs [--baseline ../baseline290] [--controls orders.json] [--rounds 7] [--json]';
const args = process.argv.slice(2);
let baseline, controls, rounds = 7, json = false;
while (args.length) {
  const flag = args.shift();
  if (flag === '--help') { console.log(usage); process.exit(0); }
  if (flag === '--baseline' && args.length) {
    baseline = await import(pathToFileURL(resolve(args.shift(), 'core/index.js')).href);
  } else if (flag === '--controls' && args.length) {
    controls = JSON.parse(readFileSync(args.shift(), 'utf8'));
  } else if (flag === '--rounds') {
    rounds = Number(args.shift());
    if (!Number.isInteger(rounds) || rounds < 1 || rounds > 101 || rounds % 2 !== 1) throw new Error(usage);
  } else if (flag === '--json') json = true;
  else throw new Error(usage);
}

const families = readFileSync(new URL('../data/reaction-families.csv', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).slice(1).map(row => row.split(',')[2]);
const chain = 'C'.repeat(254), acid = 'C'.repeat(250), copies = '.c1ccccc1'.repeat(6);
const rearrange = n => 'C'.repeat(n) + '>>' + 'C'.repeat(n / 2 - 1) + '(C)' + 'C'.repeat(n / 2);
const ring = 'CC(=O)Oc1ccccc1C(=O)O', amides = 'NCC(=O)'.repeat(32) + 'O';
const fischer = JSON.parse(readFileSync(new URL('../topics/fischer-esterification/spec.json', import.meta.url), 'utf8'));
const substitution = chain + 'Br.[OH-]>>' + chain + 'O.[Br-]';
const center = current.reactionCenter(substitution);
const sides = center.mapping.reaction.split('>>');
const workloads = [
  { name: 'descriptors-aspirin', run: e => e.descriptors(ring) },
  { name: 'descriptors-chain-256', run: e => e.descriptors(chain + 'CC') },
  { name: 'descriptors-macrocycle-256', run: e => e.descriptors('C1' + chain + 'C1') },
  { name: 'descriptors-amides-129', run: e => e.descriptors(amides) },
  { name: 'compare', run: e => e.compareMolecules(ring, 'Oc1ccccc1C(=O)O') },
  { name: 'analysis-100-fragments', run: e => e.analyze('CCO.'.repeat(99) + 'CCO') },
  { name: 'render-mapped-256', run: e => e.renderReactionSide(sides[0], center) },
  { name: 'frame-delta-256', run: e => e.frameDelta(...sides) },
  { name: 'suggest-arrows-256', run: e => e.suggestArrows(...sides) },
  { name: 'verify-draw-fischer', run: e => e.verifyMechanism(fischer).frames.map(frame => frame.svg) },
  { name: 'family-batch-' + families.length, run: e => families.map(s => e.checkReaction(s)) },
  { name: 'substitution-256', rx: substitution },
  { name: 'esterification-256', rx: acid + 'C(=O)O.CCO>>' + acid + 'C(=O)OCC.O' },
  { name: 'double-bond-shift-256', rx: 'C=C' + chain + '>>CC=C' + chain.slice(1) },
  { name: 'repeated-rings', rx: 'CCBr.[OH-]' + copies + '>>CCO.[Br-]' + copies, changed: true },
  { name: 'rearrangement-40', rx: rearrange(40), changed: true },
  { name: 'rearrangement-256', rx: rearrange(256), changed: true },
  { name: 'multi-branch-32', rx: 'C'.repeat(32) + '>>' + 'CC(C)'.repeat(10) + 'CC', changed: true },
  { name: 'linked-rings-48', rx: 'C1CCCCC1'.repeat(8) + '>>' + 'C1CCCC1C'.repeat(8), changed: true },
  { name: 'linked-rings-252', rx: 'C1CCCCC1'.repeat(42) + '>>' + 'C1CCCC1C'.repeat(42), changed: true },
  { name: 'mixed-branches-budget', rx: 'C'.repeat(12) + 'C(C)'.repeat(12) + 'CC>>' + 'CC(C)'.repeat(12) + 'CC', changed: true },
];

// Use independent 30 ms batches and alternate which engine goes first.
// Never count a skipped reaction as a successful prediction.
function sample(fn) {
  const start = performance.now();
  let count = 0, elapsed;
  do { fn(); count++; elapsed = performance.now() - start; } while (elapsed < 30);
  return elapsed / count;
}
function describe(value) {
  const m = value?.center?.mapping;
  if (!m) return 'ok';
  if (m.source !== 'inferred') return m.reason;
  return 'mapped/' + (1 + m.alternatives.length) + (m.truncated ? '+' : '');
}
const report = { node: process.version, platform: process.platform, arch: process.arch, rounds,
  baseline: baseline?.VERSION, current: current.VERSION, results: [] };
for (const { name, rx, run = e => e.checkReaction(rx), changed } of workloads) {
  const value = run(current);
  if (rx && name !== 'mixed-branches-budget') assert.equal(value.center.status, 'complete', name);
  if (name.startsWith('linked-rings-')) {
    assert.deepEqual([value.center.mapping.alternatives.length, value.center.mapping.truncated], [1, false]);
  }
  if (name === 'repeated-rings') assert.equal(value.center.mapping.ambiguous, false);
  if (name.startsWith('family-batch-')) assert.ok(value.every(result => result.center.status === 'complete'));
  if (name === 'verify-draw-fischer') assert.ok(value.every(svg => svg?.startsWith('<svg')));
  if (name === 'suggest-arrows-256') assert.ok(value.ok && value.arrows.length === 2);
  const before = baseline && run(baseline);
  if (baseline && !changed) assert.deepEqual(value, before, name);
  const engines = baseline ? { baseline, current } : { current };
  const keys = Object.keys(engines), samples = {};
  for (const key of keys) {
    samples[key] = [];
    sample(() => run(engines[key]));
  }
  for (let i = 0; i < rounds; i++) {
    for (const key of keys) samples[key].push(sample(() => run(engines[key])));
    keys.reverse();
  }
  const median = key => samples[key].slice().sort((a, b) => a - b)[Math.floor(rounds / 2)];
  const row = { name, ms: median('current'), result: describe(value) };
  if (baseline) {
    row.beforeMs = median('baseline');
    row.beforeResult = describe(before);
    if (row.result === row.beforeResult && !changed) row.speedup = row.beforeMs / row.ms;
  }
  report.results.push({ ...row, samples });
  if (!json) console.log(name.padEnd(26),
    baseline ? row.beforeMs.toFixed(3) + ' ms (' + row.beforeResult + ') ->' : '',
    row.ms.toFixed(3) + ' ms (' + row.result + ')', row.speedup ? row.speedup.toFixed(2) + 'x' : '');
}
if (controls) {
  // Use the same randomized SMILES for both engines, outside timed batches.
  // tests/rdkit-parity.test.mjs separately checks the actual atom/bond edits.
  function check(engine) {
    const maps = controls.cases.map(({ reaction }) => engine.mapReaction(reaction));
    const rings = (controls.rings || []).map(({ reaction }) => engine.mapReaction(reaction));
    const falseCenters = controls.stereo.filter(({ smiles, center }) =>
      engine.stereocenters(smiles).chiralCandidates.includes(center));
    return { cases: maps.length, mapped: maps.filter(m => m.source === 'inferred').length,
      ambiguous: maps.filter(m => m.ambiguous).length, truncated: maps.filter(m => m.truncated).length,
      stereoCases: controls.stereo.length, falseCenters: falseCenters.length,
      ringCases: rings.length, ringMapped: rings.filter(m => m.source === 'inferred').length,
      ringTruncated: rings.filter(m => m.truncated).length };
  }
  report.controls = { rdkit: controls.rdkit, baseline: baseline && check(baseline), current: check(current) };
  if (!json) console.log(report.controls);
}
if (json) console.log(JSON.stringify(report, null, 2));
