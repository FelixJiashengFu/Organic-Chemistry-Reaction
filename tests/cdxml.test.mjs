// CDXML 导出（core/cdxml.js，零依赖）与 ChemDraw Skill 桥（需要其 Python 运行环境，缺失时跳过）。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { analyze, mechanismToCDXML, moleculeToCDXML, toMol, verifyMechanism, writeSmiles } from '../core/index.js';
import { cdxScript, checkCDXML, expectedSpecies } from '../skills/organic-chemistry-graph/scripts/chemdraw.mjs';
import { onlyStereoLost, specTopics } from '../tools/topic-facts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-cdxml-化学 '));
after(() => fs.rmSync(dir, { recursive: true, force: true }));
const load = id => JSON.parse(fs.readFileSync(path.join(root, 'topics', id, 'spec.json'), 'utf8'));
const TOPICS = specTopics(root);
const ochem = path.join(root, 'skills/organic-chemistry-graph/scripts/ochem.mjs');
const cli = args => spawnSync(process.execPath, [ochem, ...args], { encoding: 'utf8', cwd: dir, env: { ...process.env, OCG_OUTPUT_DIR: dir } });

// 不引入 XML 解析器：检查标签成对闭合、没有非有限数
function assertWellFormed(xml) {
  assert.match(xml, /^<\?xml version="1.0" encoding="UTF-8" \?>\n<!DOCTYPE CDXML/);
  const stack = [];
  for (const [, close, name, self] of xml.matchAll(/<(\/?)([A-Za-z][\w]*)\b[^>]*?(\/?)>/g)) {
    if (self) continue;
    if (close) assert.equal(stack.pop(), name, `标签 ${name} 未正确闭合`);
    else stack.push(name);
  }
  assert.deepEqual(stack, []);
  assert.doesNotMatch(xml, /NaN|Infinity|undefined/);
}

test('每个专题都能导出成结构完整的 CDXML：一根弯箭头一条曲线，物种一个片段', () => {
  for (const id of TOPICS) {
    const spec = load(id);
    const { cdxml, frames, ok } = mechanismToCDXML(spec);
    assert.ok(ok);
    assertWellFormed(cdxml);
    assert.deepEqual(frames, spec.frames.map((_, i) => i + 1));
    const arrows = spec.frames.reduce((n, f) => n + (f.arrows || []).length, 0);
    assert.equal(cdxml.match(/<curve /g).length, arrows, id);
    const species = spec.frames.reduce((n, f) => n + f.species.length, 0);
    assert.equal(cdxml.match(/<fragment /g).length, species, id);
    for (const f of frames) assert.ok(cdxml.includes(`>${f}. `), `${id} 第 ${f} 帧缺标题`);
  }
});

test('质子转移里被箭头指着的 H 保留为独立原子，电荷用绑定原子的 ⊕ 符号', () => {
  const { cdxml } = mechanismToCDXML(load('fischer-esterification'), { frames: [1] });
  assert.match(cdxml, /<n id="\d+" p="[\d. ]+" Z="\d+" Element="1" NumHydrogens="0"/);
  const plus = [...cdxml.matchAll(/SymbolType="CirclePlus"><represent attribute="Charge" object="(\d+)"\/>/g)];
  assert.equal(plus.length, 1);
  assert.match(cdxml, new RegExp(`<n id="${plus[0][1]}" [^>]*Charge="1"`));
  assert.match(cdxml, /ArrowheadHead="Full"/);
  assert.match(cdxml, /<font id="5" charset="Unicode" name="SimSun"\/>/);
});

test('只导出指定帧；越界帧号与未通过核验的规格都报错', () => {
  const spec = load('aldol-condensation');
  const { cdxml, frames } = mechanismToCDXML(spec, { frames: [2, 4] });
  assert.deepEqual(frames, [2, 4]);
  assert.equal(cdxml.match(/<curve /g).length, spec.frames[1].arrows.length + spec.frames[3].arrows.length);
  assert.throws(() => mechanismToCDXML(spec, { frames: [99] }), /超出范围/);
  const bad = structuredClone(load('alkene-hbr-addition'));
  bad.frames[0].arrows[0].to = bad.frames[0].arrows[0].from;
  assert.equal(verifyMechanism(bad).ok, false);
  assert.throws(() => mechanismToCDXML(bad), /核验未通过/);
});

test('单电子箭头导出为半箭头，自由基原子标 Radical', () => {
  const spec = {
    id: 'radical', title: 'Br· 夺氢',
    frames: [
      { title: '夺氢', species: [{ id: 'br', smiles: '[Br:1]' }, { id: 'me', smiles: '[H:2][CH3:3]' }],
        arrows: [
          { from: 'br:1', to: ['br:1', 'me:2'], kind: 'single' },
          { from: ['me:2', 'me:3'], to: ['br:1', 'me:2'], kind: 'single' },
          { from: ['me:2', 'me:3'], to: 'me:3', kind: 'single' },
        ] },
      { title: '产物', species: [{ id: 'hbr', smiles: '[Br:1][H:2]' }, { id: 'me', smiles: '[CH3:3]' }] },
    ],
  };
  const report = verifyMechanism(spec);
  assert.ok(report.ok, JSON.stringify(report.checks.filter(c => !c.ok)));
  const { cdxml } = mechanismToCDXML(spec);
  // 倒钩画在弧鼓出的一侧，与 SVG 一致，所以左半、右半都可能出现（v2.5.0 起；以前一律 HalfLeft）
  assert.equal(cdxml.match(/ArrowheadHead="Half(Left|Right)"/g).length, 3);
  assert.match(cdxml, /Radical="Doublet"/);
});

test('单个分子与 writeSmiles：写出的 SMILES 读回是同一个分子', () => {
  assertWellFormed(moleculeToCDXML('CC(=O)Oc1ccccc1C(=O)O'));
  for (const smi of ['CC(=O)Oc1ccccc1C(=O)O', 'C1CC2CCC1CC2', '[CH3:1][13CH2][O-].[Na+]', 'C[N+](C)(C)C', 'c1ccc2ccccc2c1', '[CH2]C=C']) {
    const a = analyze(smi), b = analyze(writeSmiles(smi));
    assert.equal(b.display, a.display, smi);
    assert.equal(b.unsaturation, a.unsaturation, smi);
    assert.equal(toMol(writeSmiles(smi)).atoms.length, toMol(smi).atoms.length, smi);
  }
  // 用坐标对象给出的物种（diels-alder 第 2 帧）也能写成 SMILES
  const expected = expectedSpecies(load('diels-alder'));
  assert.ok(expected.every(e => typeof e.smiles === 'string' && e.smiles.length));
});

test('ochem cdxml：规格写到 OCG_OUTPUT_DIR，SMILES 输出文本，参数错误退出码 1', () => {
  const spec = path.join(root, 'topics/diels-alder/spec.json');
  const r = cli(['cdxml', spec, '--frame', '1,3']);
  assert.equal(r.status, 0, r.stderr);
  const res = JSON.parse(r.stdout);
  assert.deepEqual(res.frames, [1, 3]);
  assert.equal(res.written, path.join(dir, 'diels-alder.cdxml'));
  assertWellFormed(fs.readFileSync(res.written, 'utf8'));
  const s = cli(['cdxml', 'CCO']);
  assert.equal(s.status, 0, s.stderr);
  assertWellFormed(s.stdout.trim() + '\n');
  assert.equal(cli(['cdxml', spec, '--frame', 'x']).status, 1);
  assert.equal(cli(['cdxml', 'CCO', '--frame', '1']).status, 1);
  assert.equal(cli(['cdxml', 'CCO', '--nvkchem']).status, 1);
});

// ───────── 需要 ChemDraw Skill 运行环境 ─────────
const script = cdxScript();
const runtime = script && spawnSync(process.env.OCG_CHEMDRAW_PYTHON || 'python3', [script, 'doctor', '--text'], { encoding: 'utf8', timeout: 120000 });
const optional = { skip: !(runtime && /healthy=True/.test(runtime.stdout)) && '可选测试需要 ChemDraw Skill 运行环境（npm run chemdraw:install）' };

test('cdxml_toolkit 读回每个专题的每个物种，InChIKey 与规格一致；只有写了 @ 的物种丢掉四面体构型', optional, () => {
  for (const id of TOPICS) {
    const spec = load(id);
    const file = path.join(dir, id + '.cdxml');
    fs.writeFileSync(file, mechanismToCDXML(spec).cdxml);
    const r = checkCDXML(file, expectedSpecies(spec));
    // 引擎不存 @ / @@，这些物种（也只有这些）读回来没有立体层；连接、氢数、电荷仍要一致，读成另一种构型仍算错
    const flat = r.checks.filter(onlyStereoLost).map(c => `${c.frame}:${c.id}`);
    const marked = spec.frames.flatMap((f, i) => f.species.filter(s => /@/.test(s.smiles || '')).map(s => `${i + 1}:${s.id}`));
    assert.deepEqual(flat, marked, id);
    assert.deepEqual(r.checks.filter(c => !c.ok && !onlyStereoLost(c)), [], id);
    assert.equal(r.matched + flat.length, r.expected);
    assert.deepEqual(r.extra, []);
  }
});

test('读回能发现结构被改错', optional, () => {
  const spec = load('alkene-hbr-addition');
  const file = path.join(dir, 'tampered.cdxml');
  // 把第一个溴换成氯：读回的结构不再是规格里的物种
  const xml = mechanismToCDXML(spec).cdxml.replace('Element="35"', 'Element="17"');
  fs.writeFileSync(file, xml);
  const r = checkCDXML(file, expectedSpecies(spec));
  assert.equal(r.ok, false);
  assert.equal(r.matched, r.expected - 1);
  // 片段读不成分子时报出原因，不抛异常
  fs.writeFileSync(file, xml.replace(/<n id="(\d+)" p="([\d. ]+)" Z="(\d+)"\/>/, '<n id="$1" p="$2" Z="$3" Element="7" NumHydrogens="4" NeedsClean="yes"/>'));
  const broken = checkCDXML(file, expectedSpecies(spec));
  assert.equal(broken.ok, false);
  assert.match(broken.error, /unreadable_chemical_fragment/);
});

test('MCP export_cdxml（check）与 read_structure_file', optional, async () => {
  const server = path.join(root, 'mcp/server.mjs');
  const out = fs.mkdtempSync(path.join(dir, 'mcp-'));
  const p = spawn(process.execPath, [server], { env: { ...process.env, OCG_OUTPUT_DIR: out }, stdio: ['pipe', 'pipe', 'ignore'] });
  const lines = [];
  let buf = '';
  const waiters = new Map();
  p.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const msg = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); lines.push(msg);
      waiters.get(msg.id)?.(msg);
    }
  });
  const call = (id, method, params) => new Promise(res => { waiters.set(id, res); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  try {
    await call(1, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
    const list = await call(2, 'tools/list', {});
    const names = list.result.tools.map(t => t.name);
    assert.ok(names.includes('export_cdxml') && names.includes('read_structure_file'));
    const ex = await call(3, 'tools/call', { name: 'export_cdxml', arguments: { spec_path: path.join(root, 'topics/eas-bromination/spec.json'), check: true } });
    const res = ex.result.structuredContent;
    assert.equal(ex.result.isError, undefined, JSON.stringify(ex.result.content));
    assert.equal(res.path, path.join(out, 'eas-bromination.cdxml'));
    assert.ok(res.check.ok);
    const again = await call(4, 'tools/call', { name: 'export_cdxml', arguments: { spec_path: path.join(root, 'topics/eas-bromination/spec.json') } });
    assert.equal(again.result.isError, true); // 不覆盖已有文件
    const rd = await call(5, 'tools/call', { name: 'read_structure_file', arguments: { path: 'eas-bromination.cdxml' } });
    const st = rd.result.structuredContent;
    assert.equal(st.count, 10);
    assert.ok(st.structures.every(s => s.ocg?.ok));
  } finally { p.kill(); }
});
