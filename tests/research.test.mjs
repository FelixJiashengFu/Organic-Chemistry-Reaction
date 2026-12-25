import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { reactionFeatures, classifyReaction } from '../core/index.js';
import { checkRows, classify, research } from '../skills/organic-chemistry-graph/scripts/research.mjs';
import { classify as mcpClassify } from '../mcp/research.mjs';
import { rdkitStatus } from '../mcp/stereo.mjs';

const cli = fileURLToPath(new URL('../skills/organic-chemistry-graph/scripts/ochem.mjs', import.meta.url));
const read = file => fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8').replace(/\r\n?/g, '\n');
const ester = 'CC(=O)O.CCO>>CC(=O)OCC.O';
const reverse = 'CC(=O)OCC.O>>CC(=O)O.CCO';
const mapped = '[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]';

test('direction, molecule order, agents and map numbers in the offline classifier', () => {
  assert.deepEqual(reactionFeatures(ester), reactionFeatures('OCC.CC(O)=O>Cl>O.CCOC(C)=O'));
  assert.notDeepEqual(reactionFeatures(ester), reactionFeatures(reverse));
  assert.deepEqual(reactionFeatures(mapped), reactionFeatures('CBr.[OH-]>>CO.[Br-]'));
  assert.equal(classify(ester).label, 'esterification');
  assert.equal(classify(reverse).label, 'ester_hydrolysis');
  assert.deepEqual(mcpClassify(ester), classify(ester));
  assert.equal(classify('CO>>CO').reason, 'no_change');
  assert.equal(classify('CC(=O)O.CCO>>CC(=O)OCC').reason, 'unbalanced');
  assert.equal(classify('N#N.[H][H].[H][H].[H][H]>>N.N').reason, 'out_of_domain');
  assert.throws(() => classifyReaction(ester, {}), /Incompatible/);
  assert.throws(() => reactionFeatures('CCO..O>>O.CCO'), /nonempty/);
});

test('model, training CSV and bilingual labels stay aligned', () => {
  const model = JSON.parse(read('skills/organic-chemistry-graph/assets/reaction-model.json'));
  const labels = JSON.parse(read('app/reaction-labels.json'));
  const data = read('data/reaction-families.csv');
  assert.equal(model.trainingSha256, createHash('sha256').update(data).digest('hex'));
  // v2.5.0：OCF-B3 把家族从 12 个扩到 20 个（傅–克酰基化、Claisen 缩合、格氏加成、Wittig、
  // Michael 加成、环氧开环、Cannizzaro、Beckmann），并给 substitution 补了 10 条溶剂解样例
  assert.equal(model.references.length, 210);
  assert.equal(model.classes.length, 20);
  for (const ref of model.references) {
    assert.equal(ref.weights.length, model.classes.length);
    assert.ok(ref.weights.every(Number.isFinite));
    assert.ok(labels[ref.label]?.[0] && labels[ref.label]?.[1]);
    assert.deepEqual(ref.bits, reactionFeatures(ref.reaction));
  }
});

test('single-file classifier requires no Python, bad workflow options never start a helper', () => {
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8', env: { ...process.env, OCG_RDKIT_PYTHON: 'missing-python-for-test' },
  });
  assert.equal(JSON.parse(run('classify', ester).stdout).label, 'esterification');
  assert.equal(run('classify', 'C>>O').status, 2);
  assert.match(run('research', ester).stderr, /\[rdkit\].*OCG_RDKIT_PYTHON/);
  assert.match(run('research', ester, '--map', '--map').stderr, /repeated/);
  assert.match(run('research', ester, '--reshiki').stderr, /requires -o/);
  assert.match(run('research', ester, '--expect', 'bad').stderr, /Invalid expect/);
  assert.throws(() => checkRows(new Array(101).fill(ester)), /100/);
  assert.throws(() => checkRows([{ id: 'x', reaction: ester }, { id: 'x', reaction: ester }]), /duplicate/);
  assert.throws(() => research([ester], { deadline: Date.now() - 1 }), /timeout/);
});

test('RDKit, the core and the stereo guard check each record separately', { skip: !rdkitStatus().available }, () => {
  const report = research([mapped, 'CCO>>CC', 'C1CC>>CO', { reaction: ester, expect: 'inversion' },
    'CC(=O)[18OH].OCC>>CC(=O)OCC.O', 'CC(=O)O>O>CC(=O)O', 'C[CH3:1]>>[CH3:1]C',
    '[CH3:1][CH3:1]>>CC', 'CCO>bad>CCO']);
  const [ok, unbalanced, bad, unknown, isotope, spectator, partial, duplicate, agent] = report.records;
  assert.equal(ok.ok, true);
  assert.equal(ok.mapping.complete, true);
  assert.deepEqual(ok.mapping.bonds.map(b => b.kind).sort(), ['broken', 'formed']);
  assert.equal(ok.molecules.products[0].formula, 'CH4O');
  assert.equal(unbalanced.ok, false);
  assert.equal(unbalanced.prediction, null);
  assert.ok(bad.error);
  assert.deepEqual(unknown.problems, ['stereo_undetermined']);
  assert.equal(isotope.rdkitBalanced, false);
  assert.equal(spectator.rdkitBalanced, true);
  assert.equal(spectator.molecules.agents.length, 1);
  assert.equal(partial.mapping.complete, false);
  assert.deepEqual(partial.mapping.bonds, []);
  assert.match(duplicate.error, /Duplicate/);
  assert.ok(agent.error);
  assert.equal(report.summary.passed, 3);
  assert.equal(report.ok, false);
});
