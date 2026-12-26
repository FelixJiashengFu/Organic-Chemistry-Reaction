// ochem 命令行：参数检查、每个命令的帮助、输出位置、读 MOL / SDF / RXN，以及 balance、arrows、draft、batch。不需要 Python。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const script = path.join(root, 'skills/organic-chemistry-graph/scripts/ochem.mjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-cli-命令 '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const run = (args, env = {}, input) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', cwd: dir, input, env: { ...process.env, OCG_RDKIT_PYTHON: path.join(dir, 'no-python'), ...env } });
const json = (args, status = 0, env) => { const r = run(args, env); assert.equal(r.status, status, `${args.join(' ')}\n${r.stderr}`); return JSON.parse(r.stdout); };
const fails = (args, pattern, env) => { const r = run(args, env); assert.equal(r.status, 1, `${args.join(' ')} → ${r.status}`); assert.match(r.stderr, pattern); assert.equal(r.stdout, ''); };
const write = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return name; };
const fischer = path.join(root, 'topics/fischer-esterification/spec.json');

const atom = (x, y, el, map = 0) => `${x.toFixed(4).padStart(10)}${y.toFixed(4).padStart(10)}    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0${String(map).padStart(3)}  0  0`;
const mol = (name, atoms, bonds, tail = []) => [name, '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`, ...atoms, ...bonds, ...tail, 'M  END', ''].join('\n');
const METHANOL = mol('methanol', [atom(-0.75, 0, 'C'), atom(0.75, 0, 'O')], ['  1  2  1  0']);
const SN2 = ['$RXN', '', '  test', '', '  2  2', ...[
  mol('', [atom(-0.75, 0, 'C', 1), atom(0.75, 0, 'Br', 2)], ['  1  2  1  0']), mol('', [atom(0, 0, 'O', 3)], [], ['M  CHG  1   1  -1']),
  mol('', [atom(-0.75, 0, 'C', 1), atom(0.75, 0, 'O', 3)], ['  1  2  1  0']), mol('', [atom(0, 0, 'Br', 2)], [], ['M  CHG  1   1  -1']),
].map(m => '$MOL\n' + m.trimEnd()), ''].join('\n');
const SN2_MAPPED = '[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]';

test('不认识的选项、多出来的参数一律报错；check --expect 指到 stereo', () => {
  fails(['check', 'C[C@@H](Br)CC.[OH-]>>C[C@@H](O)CC.[Br-]', '--expect', 'inversion'], /ochem stereo/);
  for (const args of [['analyze', 'CCO', '--nonsense'], ['groups', 'CCO', '--bogus'], ['compare', 'CCO', 'COC', '--maps'], ['verify', fischer, '--frame', '1'], ['cdxml', 'CCO', '--nvkchem'], ['balance', 'C>>C', '--expect', 'any']]) fails(args, /参数无效或重复/);
  for (const args of [['analyze', 'CCO', 'CCN'], ['compare', 'CCO', 'COC', 'CCC'], ['check', 'CCO>>COC', 'CCO'], ['verify', fischer, fischer]]) fails(args, /多出了参数/);
  fails(['analyze', 'CCO', 'CCN'], /ochem batch/);
  fails(['compare', 'CCO'], /第二个 SMILES/);
  fails(['analyze', 'CCO', '-o'], /-o 后面要写一个值/);
  fails(['render', 'CCO', '--maps', '--maps'], /重复/);
});

test('分析类命令都支持 -o；输出不会覆盖输入', () => {
  for (const args of [['analyze', 'CCO'], ['groups', 'CCO'], ['compare', 'CCO', 'COC'], ['check', 'CCO>>COC'], ['balance', 'CC(=O)O.OCC>>CC(=O)OCC'], ['classify', 'CCBr.[OH-]>>CCO.[Br-]'], ['arrows', fischer]]) {
    const plain = json(args), file = path.join('输出', args[0] + '.json'), said = json([...args, '-o', file]);
    assert.equal(said.written, path.join(fs.realpathSync(dir), file));
    assert.equal(said.bytes, fs.statSync(said.written).size);
    assert.deepEqual(JSON.parse(fs.readFileSync(said.written, 'utf8')), plain);
  }
  const spec = write('copy.json', fs.readFileSync(fischer, 'utf8'));
  fails(['verify', spec, '-o', './copy.json'], /同一个文件/);
  assert.equal(json(['verify', spec]).ok, true);
});

test('ochem <命令> --help 与 ochem help <命令>：只说这个命令，退出码 0，不当成化学输入', () => {
  const all = run(['--help']).stdout, commands = [...new Set([...all.matchAll(/^ {2}ochem (\w+)/gm)].map(m => m[1]))];
  assert.deepEqual(commands, ['analyze', 'groups', 'compare', 'render', 'check', 'balance', 'classify', 'research', 'stereo', 'arrows', 'draft', 'verify', 'frame', 'page', 'cdxml', 'read', 'batch', 'chemdraw']);
  for (const c of commands.filter(c => c !== 'chemdraw')) for (const args of c === 'analyze' ? [[c, '--help'], [c, '-h'], ['help', c]] : [[c, '--help']]) {
    const r = run(args);
    assert.equal(r.status, 0, args.join(' ') + r.stderr);
    assert.match(r.stdout, new RegExp(`ochem ${c}`));
    assert.ok(r.stdout.length < all.length / 2, args.join(' '));
  }
  assert.equal(run(['research', 'CCO>>CCO', '--expect', '-h']).status, 0);
  fails(['help', 'nothing'], /没有 nothing 这个命令/);
  // 帮助里写的每个选项都真的收
  for (const c of commands) for (const [, option] of (run(['help', c]).stdout.split('选项:')[1] || '').matchAll(/^ {2}(-{1,2}[a-z-]+)/gm)) {
    if (c === 'research' || c === 'batch') continue;
    assert.doesNotMatch(run([c, 'C', option]).stderr, new RegExp(`参数无效或重复：${option}`), `${c} ${option}`);
  }
});

test('规格的 id 不能把文件写到输出目录之外', () => {
  const inner = path.join(dir, 'x', 'y', 'z');
  fs.mkdirSync(inner, { recursive: true });
  for (const id of ['../../evil', '..\\..\\evil', '/tmp/evil', '..', '甲/乙']) {
    const spec = write('evil.json', JSON.stringify({ id, title: 't', frames: [{ title: 'f', species: [{ id: 'a', smiles: 'CCO' }] }] }));
    for (const c of ['page', 'cdxml']) {
      const { written } = json([c, spec], 0, { OCG_OUTPUT_DIR: inner });
      assert.equal(path.dirname(written), inner, id);
      assert.ok(!path.basename(written).startsWith('.'), written);
    }
  }
  const { written } = json(['page', fischer], 0, { OCG_OUTPUT_DIR: inner });
  assert.equal(path.basename(written), 'fischer-esterification.html'); // 正常的 id 原样保留
});

test('规格文件：带 BOM 照读；文件不存在、是文件夹、JSON 写坏时说清楚是哪个文件', () => {
  const text = fs.readFileSync(fischer, 'utf8');
  for (const args of [['verify'], ['arrows'], ['frame', '--frame', '1', '-o', 'bom.svg'], ['cdxml', '-o', 'bom.cdxml'], ['page', '-o', 'bom.html']]) json([args[0], write('bom.json', '\uFEFF' + text), ...args.slice(1)]);
  for (const c of ['verify', 'page', 'cdxml', 'arrows']) {
    fails([c, 'nope.json'], /文件不存在：nope\.json/);
    fails([c, write('broken.json', '{"id":')], /broken\.json 不是有效的 JSON/);
  }
  fs.mkdirSync(path.join(dir, 'folder.json'));
  fails(['verify', 'folder.json'], /是文件夹/);
  // cdxml 也认不以 .json 结尾的规格；目录里碰巧有个文件叫 C 时，C 仍是甲烷
  assert.equal(json(['cdxml', write('mechanism.spec', text), '-o', 'spec.cdxml']).ok, true);
  write('C', 'x');
  assert.match(run(['cdxml', 'C']).stdout, /<CDXML/);
  fails(['cdxml', 'nope.spec'], /也没有叫 nope\.spec 的文件/);
  assert.equal(json(['cdxml', write('mechanism.txt', text), '-o', 'spec-txt.cdxml']).ok, true);
  // 把文件名写在 SMILES 的位置：说明该用哪个命令，不报“无法识别的字符”
  fails(['analyze', 'drawing.cdxml'], /drawing\.cdxml 是文件.*ochem read/);
  fails(['render', 'drawing.docx'], /ochem read/);
  fails(['groups', 'table.csv'], /ochem batch/);
  fails(['check', 'spec.json'], /ochem verify/);
  fails(['draft', 'frames.txt'], /是文件/);
  fails(['stereo', 'table.csv'], /是文件/);
  fails(['research', 'sn2.rxn'], /sn2\.rxn is a file: use --input/);
  fails(['research', '--nmr'], /Expected a reaction SMILES/);
  // research 的文件参数同样
  fails(['research', '--verify', 'nope.zip'], /^错误：File not found: nope\.zip\s*$/);
  fails(['research', '--verify', 'folder.json'], /^错误：Not a file: folder\.json\s*$/);
  fails(['research', '--input', 'nope.json'], /File not found/);
  fails(['research', '--input', write('rows.jsonl', '"CCO>>CCO"\n\n{')], /rows\.jsonl line 3/);
});

test('--hl 写错时报错，不悄悄画成别的样子', () => {
  for (const [hl, why] of [['garbage', /映射号:颜色/], ['1:notacolor', /purple \/ teal \/ amber \/ blue/], ['9:purple', /现有映射号：1/]]) fails(['render', '[CH3:1]CO', '--hl', hl], why);
  assert.match(run(['render', '[CH3:1]CO', '--hl', '1']).stdout, /--p-line/);
  assert.match(run(['render', '[CH3:1]CO', '--hl', '1:teal']).stdout, /--t-line/);
});

test('下游提前关掉管道：安静退出，不打印 Node 的堆栈', async () => {
  const child = spawn(process.execPath, [script, 'analyze', 'C1CC1'.repeat(800)], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', d => { stderr += d; });
  child.stdout.once('data', () => child.stdout.destroy());
  const code = await new Promise(resolve => child.on('close', resolve));
  assert.equal(stderr, '');
  assert.equal(code, 0);
});

test('cdxml --check 读回失败时也删掉临时文件夹', () => {
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp);
  const r = run(['cdxml', 'CCO', '--check'], { TMPDIR: tmp, TEMP: tmp, TMP: tmp, OCG_CHEMDRAW_CDX: path.join(dir, 'missing-cdx.py') });
  assert.equal(r.status, 1);
  assert.deepEqual(fs.readdirSync(tmp).filter(f => f.startsWith('ocg-cdxml-')), []);
});

test('check 默认推断原子映射，--no-map 只关闭推断，手写的部分或完整编号始终保留', () => {
  const raw = 'CBr.[OH-]>>CO.[Br-]';
  const { center } = json(['check', raw]);
  assert.deepEqual([center.status, center.mapping.source, center.mapping.reason], ['complete', 'inferred', 'inferred']);
  assert.equal(center.mapping.reaction, '[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]');
  assert.ok(center.mapping.note);
  assert.deepEqual(center.mapping.pairs.map(p => [p.map, p.el, p.left, p.right]),
    [[1, 'C', 0, 0], [2, 'Br', 1, 2], [3, 'O', 2, 1]]);
  assert.deepEqual(json(['check', center.mapping.reaction, '--no-map']).center.bonds, center.bonds);
  const off = json(['check', '--no-map', raw]).center;
  assert.deepEqual([off.status, off.mapping.source, off.mapping.reason, off.bonds], ['unmapped', 'none', 'disabled', []]);
  for (const flags of [[], ['--no-map']]) {
    const partial = json(['check', '[CH3:8]Br.[OH-]>>[CH3:8]O.[Br-]', ...flags]).center;
    assert.deepEqual([partial.status, partial.mapping.source, partial.matched], ['partial', 'provided', 1]);
    const supplied = json(['check', SN2_MAPPED, ...flags]).center;
    assert.deepEqual([supplied.mapping.source, supplied.bonds.map(b => b.maps)], ['provided', [[1, 2], [2, 3]]]);
  }
  fails(['check', raw, '--no-map', '--no-map'], /重复/);
});

test('check 区分对称等价与不同候选，跳过超限的映射时仍报告守恒', () => {
  const help = run(['check', '--help']).stdout;
  for (const key of ['symmetryCollapsed', 'ambiguous', '2048', 'size_limit', 'search_limit']) assert.ok(help.includes(key), key);
  const symmetric = json(['check', 'C=C.BrBr>>BrCCBr']).center.mapping;
  assert.deepEqual([symmetric.symmetryCollapsed, symmetric.ambiguous, symmetric.alternatives], [true, false, []]);
  const ester = json(['check', 'CC(=O)O.CCO>>CC(=O)OCC.O']).center.mapping;
  assert.deepEqual([ester.ambiguous, ester.alternatives.length], [true, 1]);
  const raw = 'CC(=O)O.CCO>>CC(=O)OCC.O';
  const trial = json(['check', raw, '--probe', '4', '--probe-index', '1']).center.mapping.analysis.probe;
  assert.equal(trial.center.mapping.ambiguous, false);
  assert.match(trial.reaction.split('>>')[1], /\[18O\]/);
  fails(['check', raw, '--probe', '2.1'], /整数/);
  fails(['check', raw, '--probe-index', '1'], /probeMap/);
  const chain = 'C'.repeat(80);
  const big = json(['check', chain + 'Br.[OH-]>>' + chain + 'O.[Br-]']).center;
  assert.deepEqual([big.status, big.matched, big.maps], ['complete', 82, [80, 81, 82]]);
  const wide = 'C'.repeat(1022);
  const long = json(['check', wide + 'Br.[OH-]>>' + wide + 'O.[Br-]', '--probe', '1024']).center;
  assert.equal(long.matched, 1024);
  assert.equal(long.mapping.analysis.probe.center.matched, 1024);
  const huge = 'C'.repeat(2049);
  const rearranged = 'C'.repeat(40) + '>>' + 'C'.repeat(19) + '(C)' + 'C'.repeat(20);
  const branch = json(['check', rearranged]).center;
  assert.deepEqual([branch.status, branch.matched, branch.mapping.ambiguous], ['complete', 40, true]);
  const linked = 'C1CCCCC1'.repeat(8) + '>>' + 'C1CCCC1C'.repeat(8);
  const explanation = json(['check', linked, '--explain']).center.mapping.analysis;
  assert.deepEqual([explanation.method, explanation.truncated, explanation.candidates.map(c => c.cost.total)],
    ['ring_projection', false, [272, 272]]);
  const difficult = 'C'.repeat(12) + 'C(C)'.repeat(12) + 'CC>>' + 'CC(C)'.repeat(12) + 'CC';
  for (const [reaction, reason] of [[huge + '>>' + huge, 'size_limit'], [difficult, 'search_limit']]) {
    const { balanced, center } = json(['check', reaction]);
    assert.deepEqual([balanced, center.status, center.mapping.reason, center.mapping.reaction],
      [true, 'unmapped', reason, null]);
  }
});

test('check 不守恒时给出补法；守恒或只是映射号有错时不给', () => {
  const { balanced, suggestion, center } = json(['check', 'CC(=O)O.OCC>>CC(=O)OCC'], 2);
  assert.equal(balanced, false);
  assert.equal(center.mapping.reason, 'unbalanced');
  assert.equal(suggestion.status, 'completed');
  assert.deepEqual(suggestion.added, [{ side: 'right', smiles: 'O', n: 1 }]);
  assert.equal(json(['check', suggestion.reactionSmiles]).balanced, true);
  assert.equal(json(['check', 'CCO.O=O>>O=C=O.O'], 2).suggestion.equation, 'C2H6O + 3 O2 → 2 CO2 + 3 H2O');
  // 催化剂只写在左边：元素对不上，但不缺产物，说明它是旁观者
  assert.deepEqual(json(['check', 'CC(=O)O.OCC.[H+]>>CC(=O)OCC.O'], 2).suggestion.spectators, ['[H+]']);
  assert.ok(!('suggestion' in json(['check', 'CC(=O)O.OCC>>CC(=O)OCC.O'])));
  assert.ok(!('suggestion' in json(['check', '[CH3:1][OH:2]>>[CH3:2][OH:1]'], 2)));
});

test('balance：系数、补物种、酸性介质；配不平或不唯一时退出码 2', () => {
  assert.equal(json(['balance', 'CC(=O)O.OCC>>CC(=O)OCC.O']).status, 'already_balanced');
  const water = json(['balance', 'CC(=O)O.OCC>>CC(=O)OCC']);
  assert.equal(water.status, 'completed');
  assert.deepEqual(water.solutions[0].right.map(x => [x.smiles, x.n, x.added]), [['CC(=O)OCC', 1, false], ['O', 1, true]]);
  const acid = json(['balance', 'CCO.[O-][Cr](=O)(=O)O[Cr](=O)(=O)[O-]>>CC(=O)O.[Cr+3]', '--acid']);
  assert.match(acid.solutions[0].equation, /^3 C2H6O \+ 2 Cr2O7\(2−\) \+ 16 H\+\*? → 3 C2H4O2 \+ 4 Cr\(3\+\) \+ 11 H2O\*?$/);
  assert.equal(json(['balance', 'CC(=O)O.OCC>>CC(=O)OCC', '--no-extra'], 2).status, 'impossible');
  assert.equal(json(['balance', 'CCO.CO>>CC=O.C=O.[H][H]'], 2).status, 'not_unique');
  fails(['balance', 'C>>C', '--acid', '--base'], /只能写一个/);
});

test('arrows：由相邻两帧推出的箭头与 Fischer 酯化规格里画的一致', () => {
  const spec = JSON.parse(fs.readFileSync(fischer, 'utf8')), same = a => a.map(x => `${[x.from].flat().sort().join('–')} → ${[x.to].flat().at(-1)}`).sort().join('；');
  const drawn = spec.frames.map(f => f.arrows || []);
  spec.frames.forEach(f => delete f.arrows);
  const file = write('bare.json', JSON.stringify(spec)), { ok, steps, note } = json(['arrows', file]);
  assert.equal(ok, true);
  assert.match(note, /证据/);
  assert.deepEqual(steps.map(s => s.frame), spec.frames.slice(1).map((_, i) => i + 1));
  steps.forEach((s, i) => { assert.equal(s.verify.ok, true); assert.equal(same(s.arrows), same(drawn[i]), `第 ${i + 1} 帧`); });
  const one = json(['arrows', file, '--frame', '2']);
  assert.deepEqual(one.steps, [steps[1]]);
  for (const n of ['0', 'x', String(spec.frames.length)]) fails(['arrows', file, '--frame', n], /--frame 应为 1 到/);
  // 缺映射号：说清楚缺在哪，退出码 2
  const lost = json(['arrows', write('lost.json', JSON.stringify({ frames: [{ species: [{ id: 'a', smiles: '[OH-]' }, { id: 'b', smiles: '[CH3:2][Br:3]' }] }, { species: [{ id: 'c', smiles: 'O[CH3:2]' }, { id: 'd', smiles: '[Br-:3]' }] }] }))], 2);
  assert.equal(lost.steps[0].reason, 'unmapped');
  assert.deepEqual(lost.steps[0].unmapped.map(x => x.map), [2]);
});

test('arrows：小写芳香环的各步用同一种凯库勒式，全部采用后仍通过核验', () => {
  const ring = ['[c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', '[c:4]1[cH:9][cH:8][cH:7][cH:6][cH:5]1'];
  for (let n = 0; n < 4; n++) {
    const frames = [['[OH-:1]', `[CH2:2]([Br:3])${ring[n & 1]}`, '[H:10][Cl:11]'], [`[OH:1][CH2:2]${ring[n >> 1]}`, '[Br-:3]', '[H:10][Cl:11]'], [`[OH+:1]([H:10])[CH2:2]${ring[0]}`, '[Br-:3]', '[Cl-:11]']]
      .map((list, k) => ({ title: `第 ${k + 1} 帧`, species: list.map((smiles, i) => ({ id: 's' + i, smiles })) }));
    const spec = { id: 'benzyl', title: '苄基', frames }, { steps } = json(['arrows', write('benzyl.json', JSON.stringify(spec))]);
    for (const s of steps) {
      frames[s.frame - 1].arrows = s.arrows;
      for (const x of s.rewrite || []) frames[x.frame === 'after' ? s.frame : s.frame - 1].species.find(sp => sp.id === x.id).smiles = x.smiles;
    }
    assert.equal(json(['verify', write('benzyl-done.json', JSON.stringify(spec))]).ok, true, String(n));
  }
});

test('draft：起草、核验、写文件；不覆盖已有的规格；缺映射号时照写并列出没推出的帧', () => {
  const said = json(['draft', SN2_MAPPED, '--title', '氢氧根进攻溴甲烷', '-o', 'sn2-draft.json']);
  assert.deepEqual([said.ok, said.unresolved, said.steps[0].status, said.verify.ok], [true, [], 'unique', true]);
  const spec = JSON.parse(fs.readFileSync(path.join(dir, 'sn2-draft.json'), 'utf8'));
  assert.deepEqual([spec.id, spec.title, spec.frames.length, spec.frames[0].arrows.length], ['sn2-draft', '氢氧根进攻溴甲烷', 2, 2]);
  assert.ok(spec.frames.every(f => f.layer === 'schematic'));
  assert.equal(json(['verify', 'sn2-draft.json']).summary.warnings, 0);
  fails(['draft', SN2_MAPPED, '-o', 'sn2-draft.json'], /已经存在/);
  json(['draft', SN2_MAPPED, '-o', 'sn2-draft.json', '--force']);
  const partial = json(['draft', '[OH-].[CH3:2][Br:3]>>O[CH3:2].[Br-:3]'], 2);
  assert.deepEqual([partial.ok, partial.unresolved, partial.spec.frames.length], [false, [1], 2]);
  fails(['draft', 'CCO'], /至少要两帧|>>/);
});

test('MOL / SDF / RXN 不需要 ChemDraw 环境：read、analyze、render、cdxml、check、draft', () => {
  const none = { OCG_CHEMDRAW_CDX: path.join(dir, 'missing-cdx.py') };
  write('甲醇.mol', METHANOL);
  const one = json(['read', '甲醇.mol'], 0, none);
  assert.deepEqual([one.reader, one.count, one.structures[0].smiles, one.structures[0].formula, one.structures[0].label, one.structures[0].ocg.ok], ['ocg', 1, 'CO', 'CH4O', 'methanol', true]);
  const a = json(['analyze', '甲醇.mol']);
  assert.deepEqual([a.formula, a.source.name, path.basename(a.source.file)], ['CH4O', 'methanol', '甲醇.mol']);
  assert.match(run(['render', '甲醇.mol']).stdout, /^<svg/);
  assert.match(run(['cdxml', '甲醇.mol']).stdout, /<CDXML/);
  assert.equal(json(['compare', '甲醇.mol', 'CO']).sameConnectivity, true);

  // 一条坏记录不影响其他；分子有立体中心而文件里的构型没读入时要说
  const lactic = mol('chiral', [atom(0, 0, 'C'), atom(1.3, 0.75, 'F'), atom(-1.3, 0.75, 'Cl'), atom(0, -1.5, 'Br')], ['  1  2  1  1', '  1  3  1  0', '  1  4  1  0']);
  write('set.sdf', [METHANOL + '>  <batch>\n7\n', METHANOL.replace(' O ', ' Xx'), lactic].map(r => r + '\n$$$$\n').join(''));
  const set = json(['read', 'set.sdf'], 0, none);
  assert.deepEqual(set.structures.map(s => !!s.error), [false, true, false]);
  assert.equal(set.structures[0].data.batch, '7');
  assert.ok(set.warnings.some(w => /楔形/.test(w)) && set.warnings.some(w => /第 3 个结构有立体中心/.test(w)), set.warnings.join('\n'));
  fails(['analyze', 'set.sdf'], /3 个结构.*--record/);
  assert.doesNotMatch(run(['compare', 'set.sdf', 'CO']).stderr, /--record/); // compare 没有这个选项，不能叫人去用
  assert.equal(json(['analyze', 'set.sdf', '--record', '3']).formula, 'CHBrClF');
  fails(['analyze', 'set.sdf', '--record', '2'], /第 2 个结构/);
  fails(['analyze', 'set.sdf', '--record', '4'], /1 到 3/);

  write('sn2.rxn', SN2);
  const rxn = json(['read', 'sn2.rxn'], 0, none);
  assert.deepEqual(rxn.structures.map(s => s.role), ['reactant', 'reactant', 'product', 'product']);
  assert.equal(rxn.balance.balanced, true);
  const checked = json(['check', 'sn2.rxn']);
  assert.equal(checked.balanced, true);
  assert.deepEqual(checked.center.bonds.map(b => b.kind), ['broken', 'formed']);
  assert.equal(json(['check', SN2_MAPPED]).center.status, 'complete');
  assert.equal(json(['balance', 'sn2.rxn']).status, 'already_balanced');
  assert.equal(json(['classify', 'sn2.rxn']).label, 'substitution');
  assert.deepEqual([json(['draft', 'sn2.rxn']).verify.ok, json(['draft', 'sn2.rxn']).steps[0].status], [true, 'unique']);

  fails(['analyze', 'sn2.rxn'], /是反应/);
  fails(['check', '甲醇.mol'], /是分子文件/);
  fails(['stereo', 'sn2.rxn'], /楔形键/);
  fails(['read', write('bad.mol', 'junk\n')], /molfile/);
  fails(['read', 'nope.mol'], /文件不存在/);
  fails(['analyze', 'nope.mol'], /文件不存在/);
});

test('SMILES 写了构型而图里画不出来：render 与 cdxml 都提醒', () => {
  for (const c of ['render', 'cdxml']) {
    const said = json([c, 'C/C=C\\C', '-o', `z.${c}`]);
    assert.equal(said.stereoIgnored, true);
    assert.equal(said.notes.length, 1);
    const text = run([c, 'C[C@H](O)F']);
    assert.match(text.stderr, /提醒：图里没有立体化学/);
    assert.equal(run([c, 'CC(O)F']).stderr, '');
  }
});

test('ochem batch 交给 batch.mjs：逐行回复，有坏行时退出码 2', () => {
  const r = run(['batch'], {}, '{"id":1,"op":"analyze","smiles":"CCO"}\n{"id":2,"op":"analyze","smiles":"C("}\n');
  assert.equal(r.status, 2, r.stderr);
  const [good, bad] = r.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.deepEqual([good.id, good.ok, good.result.formula, bad.id, bad.ok, bad.error.type], [1, true, 'C2H6O', 2, false, 'ChemError']);
  fails(['batch', '--nonsense', 'x'], /^用法错误：/);
});
