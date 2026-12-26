// ochem batch（skills/…/scripts/batch.mjs）：Python 包的常驻进程和命令行批处理用的是同一份代码。
// 直接运行 batch.mjs 或调用 runBatch；“ochem batch” 这一层转发由命令行的测试负责。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import * as core from '../core/index.js';
import { runBatch } from '../skills/organic-chemistry-graph/scripts/batch.mjs';

const script = fileURLToPath(new URL('../skills/organic-chemistry-graph/scripts/batch.mjs', import.meta.url));
const spec = JSON.parse(fs.readFileSync(new URL('../topics/fischer-esterification/spec.json', import.meta.url), 'utf8'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-batch-批量 '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const run = (args, input = '') => spawnSync(process.execPath, [script, ...args], { input, encoding: 'utf8', cwd: dir, maxBuffer: 1 << 28 });
const file = (name, text) => { fs.writeFileSync(path.join(dir, name), text); return name; };
const lines = text => text.split('\n').filter(Boolean).map(l => JSON.parse(l));
const plain = x => JSON.parse(JSON.stringify(x));
const ESTER = 'CC(=O)O.OCC>>CC(=O)OCC.O', SN2 = ['[OH-:1].[CH3:2][Br:3]', '[OH:1][CH3:2].[Br-:3]'];

test('坏行夹在中间：各自报错，前后照常，顺序与 id 不变', () => {
  const r = run([], [
    '{"id":1,"op":"analyze","smiles":"CCO"}', 'not json', '', '{"id":"a\u2028b","op":"analyze","smiles":"C("}', '[1]', 'null',
    '{"id":5,"op":"toString"}', '{"id":6,"op":"check"}', '{"id":7,"op":"analyze","smiles":["C"]}', '{"id":8,"op":"verify","spec":"x"}',
    '{"id":9,"op":"render","smiles":"C","options":[1]}', '{"op":"analyze","smiles":"O"}\r', '{"id":{"k":[2]},"op":"check","reaction":"C>>C"}',
  ].join('\n')); // 最后一行没有换行符
  assert.equal(r.status, 2, r.stderr);
  const replies = lines(r.stdout);
  assert.deepEqual(replies.map(x => x.id), [1, null, 'a\u2028b', null, null, 5, 6, 7, 8, 9, null, { k: [2] }]);
  assert.deepEqual(replies.map(x => x.ok), [true, ...Array(9).fill(false), true, true]);
  assert.deepEqual(replies.filter(x => !x.ok).map(x => x.error.type), ['SyntaxError', 'ChemError', ...Array(7).fill('UsageError')]);
  assert.ok(replies.every(x => x.ok ? x.result && !x.error : x.error.message && !x.result));
  assert.equal(replies[10].result.formula, 'H2O');
  assert.equal(run([], '{"id":1,"op":"analyze","smiles":"CCO"}\n').status, 0);
});

test('每个操作的结果与引擎函数一致', () => {
  const report = core.verifyMechanism(spec, { includeScene: true });
  // 引擎报告里的字段一个也不少（将来新增的也算），只有 frames 精简
  const slim = { ...report, frames: report.frames.map(f => ({ title: f.title, species: f.species.map(s => ({ id: s.id, display: s.display })), error: f.error })) };
  const cdxml = core.mechanismToCDXML(spec, { report }).cdxml;
  const cases = [
    [{ op: 'analyze', smiles: 'CCO' }, core.analyze('CCO')],
    [{ op: 'groups', smiles: 'CC(=O)O' }, core.descriptors('CC(=O)O')],
    [{ op: 'compare', smiles_a: 'CCO', smiles_b: 'COC' }, core.compareMolecules('CCO', 'COC')],
    [{ op: 'check', reaction: 'C>>O' }, core.checkReaction('C>>O')],
    [{ op: 'balance', reaction: 'CCO>>CC=O', options: { medium: 'acid' } }, core.balanceReaction('CCO>>CC=O', { medium: 'acid' })],
    [{ op: 'draft', reaction: SN2.join('>>'), options: { title: 'SN2' } }, core.draftMechanism(SN2.join('>>'), { title: 'SN2' })],
    [{ op: 'arrows', before: SN2[0], after: SN2[1] }, core.suggestArrows(...SN2)],
    [{ op: 'verify', spec }, slim],
    [{ op: 'verify', spec, svg: true }, { ...slim, frames: slim.frames.map((f, i) => ({ ...f, svg: report.frames[i].svg })) }],
    [{ op: 'render', smiles: 'CCO', options: { showMaps: true } }, { svg: core.renderMolecule('CCO', { showMaps: true }) }],
    [{ op: 'render', smiles: '[CH3:1]O', options: { highlight: { 1: 'teal' } } }, { svg: core.renderMolecule('[CH3:1]O', { highlight: { 1: 'teal' } }) }],
    [{ op: 'render', smiles: '[CH3:1]O', options: { highlight: '1:teal' } }, { svg: core.renderMolecule('[CH3:1]O', { highlight: { 1: 'teal' } }) }],
    [{ op: 'render', smiles: 'CCO', standalone: true }, { svg: core.standaloneSVG(core.renderMolecule('CCO')) }],
    [{ op: 'page', spec, options: { homeUrl: 'x.html' } }, { ok: true, summary: report.summary, html: core.buildPage(spec, { report, cdxml, homeUrl: 'x.html' }) }],
    [{ op: 'cdxml', smiles: 'CCO' }, { ok: true, cdxml: core.moleculeToCDXML('CCO') }],
    [{ op: 'cdxml', spec }, { ok: true, summary: report.summary, frames: report.frames.map((_, i) => i + 1), cdxml }],
  ];
  const replies = lines(run([], cases.map(([q]) => JSON.stringify(q)).join('\n')).stdout);
  cases.forEach(([q, want], i) => assert.deepEqual(replies[i].result, plain(want), JSON.stringify(q).slice(0, 80)));
  assert.equal(lines(run([], JSON.stringify({ op: 'classify', reaction: ESTER })).stdout)[0].result.label, 'esterification');
});

test('批量 check 解释只对请求行生效，选项类型错误时仍处理下一条反应', () => {
  const reaction = 'CC(=O)O.CCO>>CC(=O)OCC.O';
  const r = run([], [true, 'true', false].map(explainMapping =>
    JSON.stringify({ op: 'check', reaction, options: { explainMapping } })).join('\n'));
  assert.equal(r.status, 2);
  const [yes, invalid, no] = lines(r.stdout);
  assert.deepEqual(yes.result, plain(core.checkReaction(reaction, { explainMapping: true })));
  assert.match(invalid.error.message, /explainMapping/);
  assert.ok(!('analysis' in no.result.center.mapping));
});

test('批量 check 逐行控制自动映射，错误选项不影响下一行', () => {
  const reaction = 'CBr.[OH-]>>CO.[Br-]';
  const rows = [{}, { autoMap: false }, { autoMap: 'false' }, { autoMap: null }, { autoMap: true }];
  const r = run([], rows.map(options => JSON.stringify({ op: 'check', reaction, options })).join('\n'));
  assert.equal(r.status, 2, r.stderr);
  const [inferred, disabled, bad, nil, enabled] = lines(r.stdout);
  assert.deepEqual(inferred.result, plain(core.checkReaction(reaction)));
  assert.deepEqual(enabled.result, inferred.result);
  assert.equal(inferred.result.center.mapping.source, 'inferred');
  assert.deepEqual(inferred.result.center.mapping.pairs.map(p => [p.map, p.left, p.right]), [[1, 0, 0], [2, 1, 2], [3, 2, 1]]);
  assert.equal(disabled.result.center.mapping.reason, 'disabled');
  assert.equal(disabled.result.center.status, 'unmapped');
  assert.ok(disabled.result.balanced);
  for (const reply of [bad, nil]) {
    assert.equal(reply.error.type, 'UsageError');
    assert.match(reply.error.message, /autoMap/);
  }
});

test('核验没通过的机理：page 与 cdxml 不给文件，只给错误；page 可用 force', () => {
  const bad = structuredClone(spec);
  bad.frames.at(-1).species.pop();
  const [page, cdxml, forced] = lines(run([], [{ op: 'page' }, { op: 'cdxml' }, { op: 'page', options: { force: true } }].map(q => JSON.stringify({ ...q, spec: bad })).join('\n')).stdout).map(x => x.result);
  for (const r of [page, cdxml]) { assert.equal(r.ok, false); assert.ok(r.errors.length); assert.ok(!r.html && !r.cdxml); }
  assert.equal(forced.ok, false);
  assert.match(forced.html, /核验未通过/);
});

test('常驻用法：一问一答，不等输入结束', async () => {
  const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'inherit'] });
  child.stdout.setEncoding('utf8');
  for (const [smiles, formula] of [['CCO', 'C2H6O'], ['C', 'CH4']]) {
    child.stdin.write(JSON.stringify({ op: 'analyze', smiles }) + '\n');
    let text = '';
    while (!text.endsWith('\n')) text += (await once(child.stdout, 'data'))[0];
    assert.equal(JSON.parse(text).result.formula, formula);
  }
  child.stdin.end();
  assert.deepEqual(await once(child, 'exit'), [0, null]);
});

test('CSV：BOM、CRLF、引号里的逗号 / 换行 / 双引号；列名不分大小写；--id 取列', () => {
  file('a.csv', '\uFEFFname,SMILES\r\n"乙醇, ""abs""",CCO\r\nbad,C(\r\n\r\n"two\r\nlines", C \r\nshort\r\nlast,O');
  const r = run(['--op', 'analyze', '--input', 'a.csv', '--id', 'name']);
  assert.equal(r.status, 2, r.stderr);
  assert.deepEqual(lines(r.stdout).map(x => [x.id, x.result?.formula ?? x.error.type]), [
    ['乙醇, "abs"', 'C2H6O'], ['bad', 'ChemError'], ['two\r\nlines', 'CH4'], ['short', 'UsageError'], ['last', 'H2O']]);
  file('b.tsv', 'from\tto\nCCO\tCOC\n');
  const two = run(['--op', 'compare', '--input', 'b.tsv', '--column', 'from,to']);
  assert.equal(two.status, 0, two.stderr);
  assert.deepEqual(lines(two.stdout), [{ id: 1, ok: true, result: plain(core.compareMolecules('CCO', 'COC')) }]);
});

test('默认的 id 与结果对得上：只有一列的表里缺失值也占一条，空行不算；列名里可以有逗号', () => {
  const ids = (...args) => lines(run(['--op', 'analyze', '--input', ...args]).stdout).map(x => [x.id, x.result?.formula ?? x.error.type]);
  // pandas 把只有一列的表里的缺失值写成 ""，读回来仍是一行
  assert.deepEqual(ids(file('one.csv', 'smiles\nCCO\n""\n\n \nO\n""')), [[1, 'C2H6O'], [2, 'UsageError'], [3, 'H2O'], [4, 'UsageError']]);
  assert.deepEqual(ids(file('comma.csv', '"SMILES, canonical",n\nCCO,1\n'), '--column', 'SMILES, canonical'), [[1, 'C2H6O']]);
  assert.deepEqual(ids(file('mixed.jsonl', '3\n\n[1]\nnull\n"O"\n')), [[1, 'UsageError'], [2, 'UsageError'], [3, 'UsageError'], [4, 'H2O']]);
});

test('-o：写文件并报告行数；列名写错、同一个文件、引号没闭合都报错，不动已有的文件', () => {
  file('c.csv', 'smiles\nCCO\nC(\n');
  const r = run(['--op', 'analyze', '--input', 'c.csv', '-o', 'new/深/out.jsonl']), out = path.join(dir, 'new', '深', 'out.jsonl');
  assert.equal(r.status, 2, r.stderr);
  const said = JSON.parse(r.stdout), written = fs.readFileSync(out);
  assert.deepEqual([said.bytes, said.total, said.failed], [written.length, 2, 1]);
  assert.equal(fs.realpathSync(said.written), fs.realpathSync(out));
  const fails = (message, ...args) => { const x = run(args); assert.equal(x.status, 1, x.stdout); assert.match(x.stderr, message); assert.equal(x.stdout, ''); };
  fails(/没有 foo 列.*smiles/, '--op', 'analyze', '--input', 'c.csv', '--column', 'foo', '-o', out);
  assert.deepEqual(fs.readFileSync(out), written);
  fails(/同一个文件/, '--op', 'analyze', '--input', 'c.csv', '-o', './c.csv');
  assert.equal(fs.readFileSync(path.join(dir, 'c.csv'), 'utf8'), 'smiles\nCCO\nC(\n');
  fails(/ENOENT/, '--op', 'analyze', '--input', 'none.csv');
  fails(/第一行应是列名/, '--op', 'analyze', '--input', file('empty.csv', '\n'));
  fails(/引号没有闭合/, '--op', 'analyze', '--input', file('open.csv', 'smiles\n"CCO\nC\n'));
  fails(/\.jsonl/, '--op', 'verify', '--input', 'c.csv');
  fails(/--op/, '--input', 'c.csv');
  fails(/--op 应是/, '--op', 'constructor');
  fails(/重复/, '--op', 'analyze', '--op', 'check');
  fails(/后面要写一个值/, '--op');
  fails(/2 列/, '--op', 'compare', '--input', 'c.csv', '--column', 'smiles');
  assert.equal(JSON.parse(run(['--op', 'analyze', '--input', file('header.csv', 'smiles\n'), '-o', 'none.jsonl']).stdout).total, 0);
  assert.equal(fs.readFileSync(path.join(dir, 'none.jsonl'), 'utf8'), '');
});

test('--op 配 .jsonl 与纯文本', () => {
  file('m.jsonl', '{"spec":' + JSON.stringify(spec) + ',"id":"fischer"}\n{oops\n');
  assert.deepEqual(lines(run(['--op', 'verify', '--input', 'm.jsonl']).stdout).map(x => [x.id, x.ok]), [['fischer', true], [2, false]]);
  file('r.jsonl', '"C>>C"\n{"rxn":"C>>O","key":"k"}\n');
  assert.deepEqual(lines(run(['--op', 'check', '--input', 'r.jsonl', '--column', 'rxn', '--id', 'key']).stdout).map(x => [x.id, x.result.balanced]), [[1, true], ['k', false]]);
  assert.deepEqual(lines(run(['--op', 'analyze'], 'CCO ethyl alcohol\nO\n').stdout).map(x => [x.id, x.result.formula]), [['ethyl alcohol', 'C2H6O'], [2, 'H2O']]);
});

test('SDF / MOL：一个结构一行；坏记录只影响自己，行号是文件里的行号；没读入的内容写进 notes', () => {
  const library = fs.readFileSync(new URL('./fixtures/modules-rdkit.sdf', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  file('all.sdf', library);
  const all = lines(run(['--op', 'analyze', '--input', 'all.sdf', '--id', 'mass']).stdout), records = core.parseSDF(library);
  assert.equal(all.length, records.length);
  all.forEach((x, i) => {
    assert.equal(x.id, records[i].data.mass);
    assert.equal(x.result.formula, core.analyze(records[i].mol).formula);
    assert.equal(core.compareMolecules(x.smiles, core.tidySmiles(records[i].mol)).sameConnectivity, true, x.smiles);
  });
  const atom = (el, i) => `    ${i}.0000    0.0000    0.0000 ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`;
  const mol = (name, a, b, stereo = 0) => [name, '', '', '  2  1  0  0  0  0  0  0  0  0999 V2000', atom(a, 0), atom(b, 1), `  1  2  1  ${stereo}`, 'M  END', '$$$$'].join('\n');
  file('mixed.sdf', [mol('ethane', 'C', 'C'), mol('bad', 'C', 'Qq'), mol('', 'C', 'O', 1), '', '$$$$', '<?xml?>', '$$$$', mol('last', 'C', 'N')].join('\n').replace(/\n/g, '\r\n'));
  const r = run(['--op', 'analyze', '--input', 'mixed.sdf']), got = lines(r.stdout);
  assert.equal(r.status, 2, r.stderr);
  assert.deepEqual(got.map(x => [x.id, x.smiles, x.result?.formula]), [['ethane', 'CC', 'C2H6'], ['bad', undefined, undefined], [3, 'CO', 'CH4O'], ['<?xml?>', undefined, undefined], ['last', 'CN', 'CH5N']]);
  assert.match(got[1].error.message, /第 15 行/);
  assert.deepEqual([got[0].notes, got[2].notes.length], [undefined, 1]);
  file('mac.sdf', [mol('a', 'C', 'C'), mol('b', 'C', 'O')].join('\n').replace(/\n/g, '\r')); // 只用 CR 换行的旧文件
  assert.deepEqual(lines(run(['--op', 'analyze', '--input', 'mac.sdf']).stdout).map(x => x.id), ['a', 'b']);
  const wrong = (message, ...args) => { const x = run(args); assert.equal(x.status, 1, x.stdout); assert.match(x.stderr, message); };
  wrong(/需要 reaction/, '--op', 'check', '--input', 'mixed.sdf');
  wrong(/--op 写明/, '--input', 'mixed.sdf');
  wrong(/--column 不用于/, '--op', 'analyze', '--input', 'mixed.sdf', '--column', 'x');
  // 字段名写错时，每个 id 都会是 null：要说出来
  const typo = run(['--op', 'analyze', '--input', 'all.sdf', '--id', 'Mass']);
  assert.deepEqual([typo.status, lines(typo.stdout).length], [1, all.length]);
  assert.match(typo.stderr, /没有一个结构有数据字段 Mass/);
  wrong(/没有结构/, '--op', 'analyze', '--input', file('none.sdf', '\n'));
  for (const name of ['a.xlsx', 'a.cdxml', 'a.rxn']) wrong(/另存为/, '--op', 'analyze', '--input', file(name, 'PK'));
});

test('数据块切在任何地方都不影响分行与分列；引入模块不会开始运行', async () => {
  const feed = async (args, text) => {
    const stdin = new PassThrough(), stdout = new PassThrough();
    const done = runBatch(args, { stdin, stdout });
    for (const byte of Buffer.from(text)) stdin.write(Buffer.from([byte]));
    stdin.end();
    const code = await done;
    return [code, lines(String(stdout.read()))];
  };
  assert.deepEqual(await feed([], '{"id":"氢氧","op":"analyze","smiles":"O"}\n').then(([c, r]) => [c, r[0].id, r[0].result.formula]), [0, '氢氧', 'H2O']);
  await assert.rejects(runBatch(['--nope']), /无效/);
  const out = new PassThrough();
  assert.equal(await runBatch(['--help'], { stdout: out }), 0);
  assert.match(String(out.read()), /--column/);
});

test('大输出经管道不被截断；下游提前关掉时安静结束', async () => {
  const many = '{"op":"analyze","smiles":"CC(=O)Oc1ccccc1C(=O)O"}\n'.repeat(2000), r = run([], many);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.length > 1 << 20);
  assert.equal(lines(r.stdout).length, 2000);
  const child = spawn(process.execPath, [script], { stdio: ['pipe', 'pipe', 'pipe'] });
  let err = '';
  child.stderr.setEncoding('utf8').on('data', s => { err += s; });
  child.stdin.on('error', () => {}); // 它不再读了
  child.stdin.end(many.repeat(5));
  await once(child.stdout, 'data');
  child.stdout.destroy();
  assert.deepEqual([...await once(child, 'close'), err], [0, null, '']);
});
