import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { externalResources, verifyMechanism } from '../core/index.js';
import { nvkPython, renderNVKFrames, renderNVKMolecule } from '../skills/organic-chemistry-graph/scripts/nvkchem.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-nvk-化学 '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const script = path.join(root, 'skills/organic-chemistry-graph/scripts/ochem.mjs');
const cli = (args, env = {}) => spawnSync(process.execPath, [script, ...args], {
  encoding: 'utf8', cwd: dir, env: { ...process.env, ...env },
});
const specPath = id => path.join(root, 'topics', id, 'spec.json');
const load = id => JSON.parse(fs.readFileSync(specPath(id), 'utf8'));
const source = specPath('alkene-hbr-addition');
const absent = { OCG_NVKCHEM_PYTHON: path.join(dir, 'python-missing') };
const probe = spawnSync(nvkPython(), ['-I', '-c', 'import nvkchem'], { windowsHide: true });
const optional = { skip: !process.env.OCG_NVKCHEM_PYTHON && probe.status !== 0 && '可选测试需要 nvkchem==1.0.6' };

test('默认 CLI 与机理报告不需要 Python 或额外排版数据，指定 NVKChem 时明确报告缺失', () => {
  assert.ok(!('scene' in verifyMechanism(load('diels-alder')).frames[0]));
  const plain = cli(['frame', source, '--frame', '2'], absent);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout, /<svg .*class="arrow"/);
  assert.doesNotMatch(plain.stdout, /md-molecule/);
  const run = cli(['render', 'CCO', '--nvkchem', '-o', 'missing.svg'], absent);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /OCG_NVKCHEM_PYTHON/);
  assert.ok(!fs.existsSync(path.join(dir, 'missing.svg')));
});

test('整条机理核验优先，未通过、越界或强制导出不写文件', () => {
  const bad = load('alkene-hbr-addition');
  bad.frames[2].species[0].smiles = 'C';
  fs.writeFileSync(path.join(dir, 'bad.json'), JSON.stringify(bad));
  for (const command of [['frame', 'bad.json', '--frame', '1'], ['page', 'bad.json']]) {
    const run = cli([...command, '--nvkchem', '-o', 'bad.out'], absent);
    assert.equal(run.status, 2, run.stderr);
    assert.equal(JSON.parse(run.stdout).ok, false);
  }
  for (const num of ['0', '1.5', '4', '-1']) {
    const run = cli(['frame', source, '--frame', num, '--nvkchem', '-o', 'bad.out'], absent);
    assert.equal(run.status, 1);
    assert.match(run.stderr, /--frame/);
  }
  assert.equal(cli(['page', source, '--force', '--nvkchem', '-o', 'bad.out'], absent).status, 1);
  assert.ok(!fs.existsSync(path.join(dir, 'bad.out')));
});

test('成键箭头靠近新伙伴，现有键仍指向中点，反转引用顺序不改落点和电子账', () => {
  const spec = load('diels-alder');
  const report = verifyMechanism(spec, { includeScene: true });
  const sc = report.frames[1].scene;
  const [first, second, third] = sc.geometry.curves;
  for (const [curve, ref] of [[first, 'dienophile:5'], [second, 'diene:4']]) {
    const { A } = sc.resolve(ref);
    assert.ok(Math.hypot(A.x - curve.p2.x, A.y - curve.p2.y) < 7);
  }
  const [a, b] = ['diene:2', 'diene:3'].map(r => sc.resolve(r).A);
  assert.deepEqual(third.p2, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  spec.frames[1].arrows[0].to.reverse();
  const reversed = verifyMechanism(spec, { includeScene: true });
  assert.ok(reversed.ok && report.ok);
  assert.deepEqual(reversed.frames[1].scene.geometry.curves[0], first);
});

test('真实 NVKChem 导出保留同位素、编号、追踪圈、电荷、孤对及自由基', optional, () => {
  const smi = '[13CH3:42][O-:3]';
  const rendered = cli(['render', smi, '--hl', '42:purple', '--maps', '--nvkchem', '-o', '图/test.svg']);
  assert.equal(rendered.status, 0, rendered.stderr);
  const svg = fs.readFileSync(JSON.parse(rendered.stdout).written, 'utf8');
  assert.match(svg, />13<\/text>/);
  assert.match(svg, />42<\/text>/);
  assert.match(svg, /#534ab7/);
  assert.match(svg, /r="5.20"/);
  assert.equal((svg.match(/r="1.40"/g) || []).length, 6);
  assert.doesNotMatch(renderNVKMolecule(smi, { lonePairs: false }), /r="1.40"|>42<\/text>/);
  assert.throws(() => renderNVKMolecule('C(C)(C)(C)(C)C'));
  const radical = { title: 'Radicals', frames: [{
    species: [{ id: 'a', smiles: '[CH3]' }, { id: 'b', smiles: '[CH3]' }],
    arrows: [{ from: 'a#0', to: ['a#0', 'b#0'], kind: 'single' },
      { from: 'b#0', to: ['b#0', 'a#0'], kind: 'single' }],
  }] };
  const report = verifyMechanism(radical, { includeScene: true });
  const { curves, pluses } = report.frames[0].scene.geometry;
  // Both fishhooks point to the new bond but stop on opposite sides without overlapping.
  assert.ok(curves[0].p2.x + 4 < curves[1].p2.x);
  for (const { p2 } of curves) assert.ok(Math.hypot(p2.x - pluses[0].x, p2.y - pluses[0].y) > 10);
  const [single] = renderNVKFrames(radical, report);
  assert.deepEqual([...single.matchAll(/marker-end="url\(#md-fishhook-(left|right)-/g)].map(m => m[1]), curves.map(c => c.half));
  assert.doesNotMatch(single, /stroke-dasharray|>e⁻<\/text>|curved-full/);
  assert.equal((single.match(/>•<\/text>/g) || []).length, 2);
});

test('NVKChem 只给显式单电子转移画虚线鱼钩，同时保留电子对整箭头', optional, () => {
  const spec = { title: 'SET', frames: [
    { species: [{ id: 'na', smiles: '[Na:1]' }, { id: 'k', smiles: 'C[C:2](=[O:3])C' }],
      arrows: [{ from: 'na:1', to: 'k:2', kind: 'single', transfer: true }, { from: ['k:2', 'k:3'], to: 'k:3' }] },
    { species: [{ id: 'na', smiles: '[Na+:1]' }, { id: 'k', smiles: 'C[C:2]([O-:3])C' }] },
  ] };
  const report = verifyMechanism(spec, { includeScene: true });
  const [svg] = renderNVKFrames(spec, report);
  assert.equal((svg.match(/stroke-dasharray="4 3"/g) || []).length, 1);
  assert.match(svg, /stroke-dasharray="4 3" marker-end="url\(#md-fishhook-/);
  assert.match(svg, /marker-end="url\(#md-curved-full-/);
});

test('真实 NVKChem 按原子图与弯箭头绘制 5 个专题，Br⁺ 差异只标注在相应帧', optional, () => {
  for (const id of ['aldol-condensation', 'alkene-hbr-addition', 'diels-alder', 'eas-bromination', 'fischer-esterification']) {
    const spec = load(id);
    const report = verifyMechanism(spec, { includeScene: true });
    assert.ok(report.ok);
    const images = renderNVKFrames(spec, report);
    assert.equal(images.length, spec.frames.length);
    for (const [i, svg] of images.entries()) {
      const frame = spec.frames[i];
      const expected = id === 'eas-bromination' && i === 1;
      assert.equal(!!report.frames[i].nvkchemWarning, expected);
      assert.equal(svg.includes('二配位 Br⁺'), expected);
      assert.equal((svg.match(/class="md-molecule"/g) || []).length, frame.species.length);
      assert.equal((svg.match(/class="md-curved-arrow"/g) || []).length, frame.arrows?.length || 0);
      assert.doesNotMatch(svg, /NaN|Infinity|<script|<image|<foreignObject/);
      assert.deepEqual(externalResources(svg), []);
    }
  }
});

test('CLI 单帧与内嵌图一致，物种名、标签和 id 不会变成 SVG 标记', optional, () => {
  const spec = load('alkene-hbr-addition');
  const last = spec.frames.at(-1).species[0];
  last.label = '乙 & <script>文件</script>';
  last.id = 'x" onload="bad';
  fs.writeFileSync(path.join(dir, 'input.json'), JSON.stringify(spec));
  const page = cli(['page', 'input.json', '--nvkchem', '-o', 'output.html']);
  assert.equal(page.status, 0, page.stderr);
  const html = fs.readFileSync(path.join(dir, 'output.html'), 'utf8');
  assert.deepEqual(externalResources(html), []);
  const images = [...html.matchAll(/src="data:image\/svg\+xml;charset=utf-8,([^"]+)"/g)];
  const frame = cli(['frame', 'input.json', '--frame', '3', '--nvkchem']);
  assert.equal(frame.status, 0, frame.stderr);
  assert.equal(decodeURIComponent(images[2][1]), frame.stdout.trim());
  assert.match(frame.stdout, /乙 &amp; &lt;script&gt;文件/);
  assert.doesNotMatch(frame.stdout, /onload|<script>/);
});
