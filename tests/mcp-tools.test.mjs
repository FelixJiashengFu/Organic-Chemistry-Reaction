// MCP 工具：配平、建议弯箭头、起草规格、读结构文本，以及 OCI-17（远程模式忽略 output_path 不吭声）、OCI-18（追踪圈不检查）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseHighlight, toMol, verifyMechanism } from '../core/index.js';
import { root, startHttp, stdioClient, tempRoot } from './mcp-client.mjs';

const mkdir = tempRoot(test);
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const fischer = read('topics/fischer-esterification/spec.json');
const textOf = r => r.content[0].text;
const specs = fs.readdirSync(path.join(root, 'topics')).filter(id => fs.existsSync(path.join(root, 'topics', id, 'spec.json')))
  .map(id => [id, JSON.parse(read(`topics/${id}/spec.json`))]);
// 逐个测一遍都要开服务器：共用一个 stdio、一个 HTTP
const stdio = stdioClient({ OCG_OUTPUT_DIR: mkdir('stdio'), OCG_CHEMDRAW_CDX: path.join(root, 'no-such-cdx.py') });
const remote = await startHttp(); // 顶层 await：不依赖各版 Node 怎样处理顶层的 test.before
test.after(async () => { stdio.close(); await remote.stop(); });

const ATOM = (el, map = 0, x = 0) => `${x.toFixed(4).padStart(10)}${'0.0000'.padStart(10)}${'0.0000'.padStart(10)} ${el.padEnd(3)} 0  0  0  0  0  0  0  0  0${String(map).padStart(3)}  0  0`;
const molBlock = (name, atoms, bonds, extra = []) => [name, '  test', '', `${String(atoms.length).padStart(3)}${String(bonds.length).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
  ...atoms.map(([el, map], i) => ATOM(el, map, i)), ...bonds.map(([a, b, o, st = 0]) => [a, b, o, st].map(n => String(n).padStart(3)).join('')), ...extra, 'M  END', ''].join('\n');
const ethanol = molBlock('ethanol', [['C'], ['C'], ['O']], [[1, 2, 1], [2, 3, 1]]);
const rxn = ['$RXN', '', '  test', '', '  2  2', ...[
  molBlock('', [['C', 1], ['Br', 2]], [[1, 2, 1]]), molBlock('', [['O', 3]], [], ['M  CHG  1   1  -1']),
  molBlock('', [['C', 1], ['O', 3]], [[1, 2, 1]]), molBlock('', [['Br', 2]], [], ['M  CHG  1   1  -1'])].flatMap(m => ['$MOL', m.trimEnd()]), ''].join('\n');

test('工具清单：新工具都在，本地 24 个、远程 23 个；各处文档写的数目一致', { timeout: 30000 }, async () => {
  const local = (await stdio.call('tools/list', {})).result.tools.map(t => t.name);
  const web = (await remote.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json().result.tools.map(t => t.name);
  for (const n of ['balance_reaction', 'suggest_arrows', 'draft_mechanism', 'read_structure_file']) assert.ok(local.includes(n) && web.includes(n), n);
  assert.deepEqual(local.filter(n => !web.includes(n)), ['research_reaction']);
  assert.equal(new Set(local).size, local.length);
  const [a, b] = [local.length, web.length];
  assert.deepEqual([a, b], [24, 23]);
  for (const [file, re] of [
    ['mcp/README.md', `本地 stdio ${a} 个工具，HTTP / SSE ${b} 个`],
    ['mcp/index.html', `<dt>本地工具</dt><dd>${a}</dd></div><div><dt>远程工具</dt><dd>${b}</dd>`],
    ['skills/organic-chemistry-graph/SKILL.md', `本地 stdio 共 ${a} 个工具（HTTP ${b} 个）`],
    ['docs/platforms.md', `本地 stdio 提供 ${a} 个工具。HTTP 和 SSE 提供其中 ${b} 个`],
    ['index.html', `本地 ${a} 个工具 · 远程 ${b} 个工具`],
    ['app/template.html', `MCP 服务器（${a} 个工具）`],
    ['app/i18n.js', `'MCP 服务器（${a} 个工具）': 'MCP server (${a} tools)'`],
    ['app/app.js', `[${a}, T('本地工具')]`],
  ]) assert.ok(read(file).includes(re), `${file} 里没有 “${re}”`);
  for (const file of ['mcp/README.md', 'mcp/index.html']) for (const n of local) assert.ok(read(file).includes(n), `${file} 没有提到 ${n}`);
});

test('check_reaction：stdio 和 HTTP 共同返回反应中心及映射覆盖', async () => {
  for (const call of [stdio.tool, remote.tool]) {
    const { center } = (await call('check_reaction', { reaction: '[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]' })).structuredContent;
    assert.equal(center.status, 'complete');
    assert.equal(center.mapping.source, 'provided');
    assert.equal(center.mapping.symmetryCollapsed, false);
    assert.deepEqual(center.bonds.map(b => b.kind), ['broken', 'formed']);
    assert.deepEqual(center.atoms.map(a => a.after.charge), [-1, 0]);
    const reaction = 'CBr.[OH-]>>CO.[Br-]';
    const inferred = (await call('check_reaction', { reaction })).structuredContent.center;
    assert.deepEqual([inferred.status, inferred.mapping.source], ['complete', 'inferred']);
    assert.ok(inferred.mapping.note);
    assert.deepEqual(inferred.bonds, center.bonds);
    assert.deepEqual(inferred.mapping.pairs.map(p => [p.map, p.el]), [[1, 'C'], [2, 'Br'], [3, 'O']]);
    const disabled = (await call('check_reaction', { reaction, auto_map: false })).structuredContent;
    assert.deepEqual([disabled.balanced, disabled.center.status, disabled.center.mapping.reason], [true, 'unmapped', 'disabled']);
    const invalid = await call('check_reaction', { reaction, auto_map: 'false' });
    assert.equal(invalid.isError, true);
    assert.match(textOf(invalid), /auto_map 必须是布尔值/);
  }
});

test('check_reaction：结果 schema 区分对称等价与剩余歧义，两种传输方式都支持大分子', async () => {
  const response = await remote.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { 'MCP-Protocol-Version': '2025-06-18' });
  const { outputSchema } = response.json().result.tools.find(t => t.name === 'check_reaction');
  const schema = outputSchema.properties.center.properties.mapping;
  assert.equal(schema.properties.symmetryCollapsed.type, 'boolean');
  assert.ok(schema.required.includes('symmetryCollapsed'));
  for (const call of [stdio.tool, remote.tool]) {
    const check = async reaction => (await call('check_reaction', { reaction })).structuredContent;
    const spectators = '.c1ccccc1'.repeat(6);
    for (const reaction of ['CC>>CC', 'C=C.BrBr>>BrCCBr', 'CCBr.[OH-]' + spectators + '>>CCO.[Br-]' + spectators]) {
      const { mapping } = (await check(reaction)).center;
      assert.deepEqual([mapping.symmetryCollapsed, mapping.ambiguous, mapping.truncated, mapping.alternatives],
        [true, false, false, []]);
    }
    const ester = (await check('CC(=O)O.CCO>>CC(=O)OCC.O')).center;
    assert.ok(ester.mapping.ambiguous);
    assert.equal(ester.mapping.alternatives.length, 1);
    assert.ok(!('analysis' in ester.mapping));
    const explained = (await call('check_reaction', {
      reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O', explain_mapping: true,
    })).structuredContent.center.mapping.analysis;
    assert.deepEqual(explained.commonMaps, [4, 7]);
    assert.deepEqual(explained.destinations[3].components, [1, 0]);
    assert.deepEqual(explained.candidates.map(c => c.cost.total), [34, 34]);
    const trial = (await call('check_reaction', {
      reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O', probe_map: 4, probe_index: 1,
    })).structuredContent.center.mapping.analysis.probe;
    assert.equal(trial.index, 1);
    assert.equal(trial.center.mapping.ambiguous, false);
    assert.match(trial.reaction.split('>>')[1], /\[18O\]/);
    for (const args of [{ probe_map: 0 }, { probe_map: 2049 }, { probe_index: 1 }, { probe_map: 1, probe_index: 4 }]) {
      const bad = await call('check_reaction', { reaction: 'C>>C', ...args });
      assert.equal(bad.isError, true);
      assert.match(textOf(bad), /probe(Map|Index)/);
    }
    const invalid = await call('check_reaction', { reaction: 'C>>C', explain_mapping: 'true' });
    assert.equal(invalid.isError, true);
    assert.match(textOf(invalid), /explain_mapping/);
    const chain = 'C'.repeat(80);
    const long = (await check(chain + 'Br.[OH-]>>' + chain + 'O.[Br-]')).center;
    assert.equal(long.matched, 82);
    assert.deepEqual(long.bonds.map(b => b.maps), [[80, 81], [80, 82]]);
    const branch = (await check(chain + '>>' + 'C'.repeat(39) + '(C)' + 'C'.repeat(40))).center;
    assert.deepEqual([branch.status, branch.matched, branch.mapping.ambiguous], ['complete', 80, true]);
    const tail = 'C'.repeat(2046);
    const big = (await check(tail + 'Br.[OH-]>>[Br-].O' + tail)).center;
    assert.equal(big.matched, 2048);
    assert.deepEqual(big.maps, [2046, 2047, 2048]);
    assert.equal((await check(big.mapping.reaction)).center.matched, 2048);
    const huge = 'C'.repeat(2049);
    const skipped = await check(huge + '>>' + huge);
    assert.deepEqual([skipped.balanced, skipped.center.mapping.reason, skipped.center.mapping.symmetryCollapsed],
      [true, 'size_limit', false]);
  }
});

// ═════════ 配平 ═════════
test('balance_reaction：补出小分子、介质、唯一与不唯一，只读', { timeout: 30000 }, async () => {
  for (const call of [stdio.tool, remote.tool]) {
    const r = (await call('balance_reaction', { reaction: 'CC(=O)O.OCC>>CC(=O)OCC' })).structuredContent;
    assert.equal(r.status, 'completed');
    assert.deepEqual(r.solutions[0].right.filter(x => x.added).map(x => x.smiles), ['O']);
    assert.equal(r.solutions[0].equation, 'C2H4O2 + C2H6O → C4H8O2 + H2O*');
    assert.ok(r.note.length > 10);
    // 给出的反应 SMILES 真的守恒
    for (const s of r.solutions) assert.equal((await call('check_reaction', { reaction: s.reactionSmiles })).structuredContent.balanced, true, s.reactionSmiles);
  }
  const burn = (await stdio.tool('balance_reaction', { reaction: 'CCO.O=O>>O=C=O.O' })).structuredContent;
  assert.equal(burn.status, 'balanced');
  assert.deepEqual([...burn.solutions[0].left, ...burn.solutions[0].right].map(x => x.n), [1, 3, 2, 3]);
  const redox = (await stdio.tool('balance_reaction', { reaction: 'CCO>>CC=O', medium: 'acid' })).structuredContent;
  assert.equal(redox.medium, 'acid');
  assert.deepEqual(redox.solutions[0].right.map(x => [x.smiles, x.n]), [['CC=O', 1], ['[H+]', 2], ['e-', 2]]);
  assert.equal(redox.solutions[0].reactionSmiles, null);
  assert.equal((await stdio.tool('balance_reaction', { reaction: 'CC(=O)O.OCC>>CC(=O)OCC', extra: false })).structuredContent.status, 'impossible');
  for (const reaction of ['CCO', 'CCO>>', '>>CCO', 'C1CC>>C']) assert.equal((await stdio.tool('balance_reaction', { reaction })).isError, true, reaction);
  assert.match(textOf(await stdio.tool('balance_reaction', { reaction: 'C'.repeat(1000) + '>>' + 'C'.repeat(1001) })), /上限 2000/);
});

test('balance_reaction：含氧有机物的燃烧和光合作用不会补出甲醛；写了份数、只缺水时能补上', { timeout: 30000 }, async () => {
  const glucose = 'OCC(O)C(O)C(O)C(O)C=O';
  for (const [reaction, status, equation] of [
    [`${glucose}.O=O>>O=C=O.O`, 'balanced', 'C6H12O6 + 6 O2 → 6 CO2 + 6 H2O'],
    [`O=C=O.O>>${glucose}.O=O`, 'balanced', '6 CO2 + 6 H2O → C6H12O6 + 6 O2'],
    ['CC(=O)O.O=O>>O=C=O.O', 'balanced', 'C2H4O2 + 2 O2 → 2 CO2 + 2 H2O'],
    ['CC(=O)OC(C)=O.OC(=O)c1ccccc1O>>CC(=O)Oc1ccccc1C(=O)O', 'completed', 'C4H6O3 + C7H6O3 → C9H8O4 + C2H4O2*'],
    ['C=C.C=C.O=O.CC(=O)O.CC(=O)O>>CC(=O)OC=C.CC(=O)OC=C', 'completed', '2 C2H4 + O2 + 2 C2H4O2 → 2 C4H6O2 + 2 H2O*'],
  ]) {
    const r = (await stdio.tool('balance_reaction', { reaction })).structuredContent;
    assert.deepEqual([r.status, r.solutions[0]?.equation], [status, equation], reaction);
  }
});

// ═════════ 弯箭头 ═════════
test('suggest_arrows：每个专题去掉箭头后都能推回来，核验通过', { timeout: 120000 }, async t => {
  let steps = 0, verified = 0;
  const refused = [];
  for (const [id, spec] of specs) {
    const bare = { ...spec, frames: spec.frames.map(({ arrows, ...f }) => f) };
    const r = await stdio.tool('suggest_arrows', { spec: bare });
    assert.equal(r.isError, undefined, id + textOf(r));
    assert.equal(r.structuredContent.steps.length, spec.frames.length - 1);
    for (const s of r.structuredContent.steps) {
      steps++;
      if (!s.ok) { refused.push(`${id} ${s.frame} ${s.reason}`); assert.ok(s.message); continue; }
      if (s.reason === 'no_change') { assert.deepEqual(s.arrows, []); continue; }
      assert.equal(s.verified, true, `${id} 第 ${s.frame} 帧：${JSON.stringify(s.problems)}`);
      verified++;
      bare.frames[s.frame - 1].arrows = s.arrows;
    }
    if (r.structuredContent.steps.every(s => s.ok)) assert.equal(verifyMechanism(bare).ok, true, id);
  }
  t.diagnostic(`${specs.length} 份规格 ${steps} 步：${verified} 步推出箭头并核验通过；没推出：${refused.join('、') || '无'}`);
  assert.ok(verified / steps > 0.9);
});

test('suggest_arrows：只看一帧、推不出时说原因、错误输入', { timeout: 30000 }, async () => {
  const one = (await remote.tool('suggest_arrows', { spec_json: fischer, frame: 2 })).structuredContent;
  assert.deepEqual(one.steps.map(s => s.frame), [2]);
  assert.ok(one.note.length > 10);
  const frame = (...smiles) => ({ species: smiles.map((x, i) => ({ id: 's' + i, smiles: x })) });
  const unmapped = (await stdio.tool('suggest_arrows', { spec: { frames: [frame('[CH3:1]Br', '[OH-:2]'), frame('[CH3:1][OH:2]', '[Br-]')] } })).structuredContent.steps[0];
  assert.equal(unmapped.ok, false);
  assert.equal(unmapped.reason, 'unmapped');
  assert.match(unmapped.message, /映射号/);
  assert.deepEqual(unmapped.unmapped.map(x => x.map), [1]);
  // 这一帧写了 checkArrows: false 也要真的核验建议的箭头
  const spec = JSON.parse(fischer);
  spec.frames[0].checkArrows = false;
  assert.equal((await stdio.tool('suggest_arrows', { spec, frame: 1 })).structuredContent.steps[0].verified, true);
  for (const [args, re] of [
    [{ spec_json: fischer, frame: 0 }, /frame 必须在 1–6 之间/], [{ spec_json: fischer, frame: 7 }, /frame 必须在 1–6 之间/],
    [{ spec: { frames: [frame('CCO')] } }, /至少要有两帧/], [{ spec: { frames: [] } }, /规格格式有误/], [{ spec: { frames: [{}, {}] } }, /规格格式有误/], [{}, /需要 spec/],
  ]) {
    const r = await stdio.tool('suggest_arrows', args);
    assert.equal(r.isError, true);
    assert.match(textOf(r), re);
  }
});

test('suggest_arrows：小写芳香环要换成的凯库勒式写在 rewrite 里，各步的建议合起来也核验通过', { timeout: 30000 }, async () => {
  const frames = list => list.map((species, i) => ({ title: `第 ${i + 1} 帧`, species: species.map((smiles, k) => ({ id: 's' + k, smiles })) }));
  const accept = async (spec, steps) => {
    for (const s of steps) {
      assert.equal(s.verified, true, JSON.stringify(s));
      spec.frames[s.frame - 1].arrows = s.arrows;
      for (const x of s.rewrite || []) spec.frames[x.frame === 'after' ? s.frame : s.frame - 1].species.find(sp => sp.id === x.id).smiles = x.smiles;
    }
    return (await stdio.tool('verify_mechanism', { spec })).structuredContent;
  };
  // 苯的硝化：推的是哪根双键取决于凯库勒式
  const nitration = { title: '硝化', frames: frames([['[cH:1]1[cH:2][cH:3][cH:4][cH:5][cH:6]1', '[N+:7](=[O:8])=[O:9]'], ['[CH:1]1([N+:7](=[O:8])[O-:9])[CH:2]=[CH:3][CH:4]=[CH:5][CH+:6]1']]) };
  const [step] = (await stdio.tool('suggest_arrows', { spec: nitration })).structuredContent.steps;
  assert.deepEqual(step.rewrite.map(x => [x.frame, x.id]), [['before', 's0']]);
  assert.match(step.message, /第 1 帧的 s0/);
  assert.equal((await accept(nitration, [step])).ok, true);
  // 苄位三步：中间两帧的苯环各属于前后两步，书写次序又不同，两步必须选同一种凯库勒式
  const benzyl = () => ({ title: '苄位', frames: frames([
    ['[OH-:1]', '[CH2:2]([Br:3])[c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', '[H:10][Cl:11]'],
    ['[OH:1][CH2:2][c:4]1[cH:5][cH:6][cH:7][cH:8][cH:9]1', '[Br-:3]', '[H:10][Cl:11]'],
    ['[OH+:1]([H:10])[CH2:2][c:4]1[cH:9][cH:8][cH:7][cH:6][cH:5]1', '[Br-:3]', '[Cl-:11]'],
    ['[cH:5]1[cH:6][cH:7][cH:8][cH:9][c:4]1[CH2:2][Br:3]', '[OH:1][H:10]', '[Cl-:11]']]) });
  const all = (await stdio.tool('suggest_arrows', { spec: benzyl() })).structuredContent.steps;
  assert.deepEqual(all.map(s => [s.frame, s.reason, s.arrows.length]), [[1, 'unique', 2], [2, 'unique', 2], [3, 'unique', 2]]);
  const whole = await accept(benzyl(), all);
  assert.equal(whole.ok, true, JSON.stringify(whole.errors));
});

test('draft_mechanism：草稿可以直接核验和出页面；没推出箭头的帧列在 unresolved', { timeout: 30000 }, async () => {
  const d = (await stdio.tool('draft_mechanism', { reaction: '[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]', title: 'SN2' })).structuredContent;
  assert.equal(d.spec.title, 'SN2');
  assert.equal(d.verify.ok, true);
  assert.deepEqual(d.unresolved, []);
  assert.deepEqual([...d.reactingMaps].sort(), [1, 2, 3]);
  assert.equal(d.spec.frames[0].arrows.length, 2);
  assert.equal((await stdio.tool('verify_mechanism', { spec: d.spec })).structuredContent.ok, true);
  assert.equal((await stdio.tool('build_mechanism_page', { spec: d.spec, output_path: 'draft.html' })).structuredContent.built, true);
  const partial = (await remote.tool('draft_mechanism', { reaction: '[CH3:1]Br.[OH-:2]>>[CH3:1][OH:2].[Br-]' })).structuredContent;
  assert.deepEqual(partial.unresolved, [1]);
  assert.equal(partial.steps[0].status, 'unmapped');
  for (const reaction of ['CCO', 'CCO>>', 'CCO>O>CC', 'C1CC>>C']) assert.equal((await stdio.tool('draft_mechanism', { reaction })).isError, true, reaction);
  // 规模上限在推箭头之前就挡住
  assert.match(textOf(await stdio.tool('draft_mechanism', { reaction: `${'C'.repeat(200)}>>${'C'.repeat(200)}` })), /上限/);
  assert.match(textOf(await stdio.tool('draft_mechanism', { reaction: Array(41).fill('C').join('>>') })), /40 帧|上限/);
});

// ═════════ 读结构文本 ═════════
test('read_structure_file：text 在本地和远程都能读 MOL / SDF / RXN', { timeout: 30000 }, async () => {
  for (const call of [stdio.tool, remote.tool]) {
    const m = (await call('read_structure_file', { text: ethanol })).structuredContent;
    assert.equal(m.count, 1);
    assert.equal(m.reader, 'ocg');
    const [s] = m.structures;
    assert.deepEqual([s.index, s.label, s.formula, s.mw, s.ocg.ok, s.ocg.unsaturation], [1, 'ethanol', 'C2H6O', 46.069, true, 0]);
    assert.equal(toMol(s.smiles).atoms.length, 3);
    assert.deepEqual(m.warnings, []);
    const crlf = (await call('read_structure_file', { text: '\uFEFF' + ethanol.replace(/\n/g, '\r\n') })).structuredContent;
    assert.equal(crlf.structures[0].formula, 'C2H6O');

    const x = (await call('read_structure_file', { text: rxn })).structuredContent;
    assert.deepEqual(x.structures.map(y => [y.role, y.formula]), [['reactant', 'CH3Br'], ['reactant', 'HO-'], ['product', 'CH4O'], ['product', 'Br-']]);
    assert.deepEqual(x.balance, { balanced: true, issues: [] });
    // 读出的反应可以直接起草机理
    assert.equal((await call('draft_mechanism', { reaction: x.reaction })).structuredContent.verify.ok, true);
  }
  assert.match(textOf(await remote.tool('read_structure_file', { path: '/etc/hosts' })), /缺少必填参数 text/);
  assert.match(textOf(await remote.tool('read_structure_file', { path: '/etc/hosts', text: ethanol })), /path 只支持本机/);
});

test('read_structure_file：坏记录不拖垮整份 SDF，立体没读进来要说明，数据字段带回来', { timeout: 30000 }, async () => {
  const chiral = molBlock('CHFClBr', [['C'], ['F'], ['Cl'], ['Br']], [[1, 2, 1, 1], [1, 3, 1], [1, 4, 1]]);
  const sdf = `${ethanol}> <CAS>\n64-17-5\n\n$$$$\nbad\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n${ATOM('Xx')}\nM  END\n$$$$\n${chiral}$$$$\n`;
  const r = (await stdio.tool('read_structure_file', { text: sdf })).structuredContent;
  assert.equal(r.count, 3);
  assert.deepEqual(r.structures[0].data, { CAS: '64-17-5' });
  assert.ok(r.structures[1].error);
  assert.equal(r.structures[2].formula, 'CHBrClF');
  assert.ok(r.warnings.some(w => /第 2 个结构没读出来/.test(w)));
  assert.ok(r.warnings.some(w => /第 3 个结构有立体中心.*没有构型/.test(w)), r.warnings.join('\n'));
  const many = (await stdio.tool('read_structure_file', { text: `${ethanol}$$$$\n`.repeat(205) })).structuredContent;
  assert.equal(many.count, 200);
  assert.match(many.warnings[0], /共 205 个结构，只读了前 200 个/);
  for (const text of ['', 'hello', '<?xml version="1.0"?><CDXML/>', '$$$$\n']) assert.equal((await stdio.tool('read_structure_file', { text })).isError, true, text);
  assert.match(textOf(await stdio.tool('read_structure_file', { text: 'x'.repeat(2000001) })), /超过上限/);
});

test('read_structure_file：几个结构放在一起时不会悄悄只读第一个', { timeout: 30000 }, async () => {
  const water = molBlock('water', [['O']], []);
  const labelled = (await stdio.tool('read_structure_file', { text: `${ethanol}$$$$\n${water}`, format: 'mol' })).structuredContent;
  assert.deepEqual(labelled.structures.map(x => x.formula), ['C2H6O', 'H2O']);
  const joined = (await stdio.tool('read_structure_file', { text: ethanol + water })).structuredContent;
  assert.equal(joined.count, 1);
  assert.match(joined.warnings.join('\n'), /文本里有 2 个结构，只读出 1 个/);
});

test('read_structure_file：没装 ChemDraw Skill 时 .mol / .sdf / .rxn 文件用内置解析器读', { timeout: 30000 }, async () => {
  const dir = mkdir('files');
  for (const [name, text, formula] of [['a.mol', ethanol, 'C2H6O'], ['b.SDF', `${ethanol}$$$$\n`, 'C2H6O'], ['c.rxn', rxn, 'CH3Br']]) {
    const file = path.join(dir, name);
    fs.writeFileSync(file, text);
    const r = await stdio.tool('read_structure_file', { path: file });
    assert.equal(r.isError, undefined, name + textOf(r));
    assert.equal(r.structuredContent.file, file);
    assert.equal(r.structuredContent.structures[0].formula, formula);
  }
  for (const [args, re] of [[{}, /二选一/], [{ path: 'a.mol', text: ethanol }, /二选一/], [{ path: path.join(dir, 'none.mol') }, /文件不存在/], [{ path: dir }, /不是普通文件/]]) {
    const r = await stdio.tool('read_structure_file', args);
    assert.equal(r.isError, true);
    assert.match(textOf(r), re);
  }
  fs.writeFileSync(path.join(dir, 'x.cdxml'), '<CDXML/>');
  assert.match(textOf(await stdio.tool('read_structure_file', { path: path.join(dir, 'x.cdxml') })), /ChemDraw|cdx\.py/);
});

// ═════════ OCI-18 ═════════
test('追踪圈：写错的格式与颜色报错，分子里没有的映射号写进 warnings', { timeout: 30000 }, async () => {
  const mol = toMol('[CH3:1]C[OH:4]');
  assert.deepEqual(parseHighlight('1:purple, 4:teal', mol), { 1: 'purple', 4: 'teal' });
  assert.deepEqual(parseHighlight('1，4：amber,', mol), { 1: 'purple', 4: 'amber' }); // 颜色省略 = purple；全角标点也认
  assert.equal(parseHighlight('', mol), undefined);
  assert.equal(parseHighlight(undefined, mol), undefined);
  for (const bad of ['garbage', '1:notacolor', 'purple:1', '1:purple:2', '-1:teal', '1.5']) assert.throws(() => parseHighlight(bad, mol), /看不懂|不认识/, bad);
  assert.throws(() => parseHighlight('1:constructor', mol), /不认识：只能是 purple \/ teal \/ amber \/ blue/);
  assert.throws(() => parseHighlight('9:teal', mol), /映射号 9 不在分子里；现有映射号：1、4/);

  const draw = highlight => stdio.tool('render_structure', { smiles: '[CH3:1]CO', highlight });
  const [purple, teal] = [await draw('1:purple'), await draw('1:teal')];
  assert.notEqual(purple.structuredContent.svg, teal.structuredContent.svg);
  assert.equal(purple.structuredContent.warnings, undefined);
  for (const bad of ['1:notacolor', 'garbage']) {
    const r = await draw(bad);
    assert.equal(r.isError, true, bad);
    assert.match(textOf(r), /追踪圈/);
  }
  const absent = await draw('1:purple,9:teal');
  assert.equal(absent.isError, undefined);
  assert.equal(absent.structuredContent.svg, purple.structuredContent.svg);
  assert.match(absent.structuredContent.warnings[0], /映射号 9 不在分子里；现有映射号：1/);
});

// ═════════ OCI-17 ═════════
test('远程模式：忽略 output_path 要说明，页面与 CDXML 总会附在结果里', { timeout: 30000 }, async () => {
  const page = await remote.tool('build_mechanism_page', { spec_json: fischer, output_path: 'x.html', return_html: false });
  assert.equal(page.structuredContent.built, true);
  assert.equal(page.structuredContent.path, undefined);
  assert.match(page.structuredContent.warnings[0], /已忽略 output_path（远程模式不写文件） 与 return_html: false/);
  assert.match(page.content.at(-1).text, /^<!doctype html>/);
  assert.deepEqual(JSON.parse(textOf(page)), page.structuredContent);
  const cdxml = await remote.tool('export_cdxml', { smiles: 'CCO', output_path: 'x.cdxml', return_cdxml: false });
  assert.match(cdxml.structuredContent.warnings[0], /output_path.*return_cdxml/);
  assert.match(cdxml.content.at(-1).text, /<CDXML/);
  // 没有要忽略的东西就不提
  assert.equal((await remote.tool('build_mechanism_page', { spec_json: fischer })).structuredContent.warnings, undefined);
  assert.equal((await remote.tool('export_cdxml', { smiles: 'CCO' })).structuredContent.warnings, undefined);
  // 本地：写了文件就照 return_* 办；什么都没写时文本是唯一的产出，照样附上
  const local = await stdio.tool('export_cdxml', { smiles: 'CCO', output_path: 'm.cdxml', return_cdxml: false });
  assert.ok(fs.existsSync(local.structuredContent.path));
  assert.equal(local.content.length, 1);
  assert.match((await stdio.tool('export_cdxml', { smiles: 'CCO', return_cdxml: false })).content.at(-1).text, /<CDXML/);
});
