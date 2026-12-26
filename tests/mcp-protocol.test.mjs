// MCP 服务器的协议行为：参数检查、并发与取消、协议版本、启动选项、结果 schema。
// 规范：https://modelcontextprotocol.io/specification/2025-11-25 （tools、cancellation、transports 三节）
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { cancelNote, root, schemaErrors, server, sleep, startHttp, stdioClient, tempRoot, toolCall } from './mcp-client.mjs';
import { rdkitPython, rdkitStatus } from '../mcp/stereo.mjs';

const mkdir = tempRoot(test);
const read = rel => fs.readFileSync(path.join(root, rel), 'utf8');
const fischer = read('topics/fischer-esterification/spec.json');
const badSpec = { id: 'badspec', title: 't', frames: [{ title: 'f1', species: [{ id: 'a', smiles: 'CCO' }] }, { title: 'f2', species: [{ id: 'a', smiles: 'CC' }] }] };
const textOf = r => r.content[0].text;

// ═════════ 参数检查（OCI-06）═════════
test('参数检查：字符串 "false" 不能当成真，带错的 force 不会生成页面', { timeout: 30000 }, async () => {
  const out = mkdir('force');
  const c = stdioClient({ OCG_OUTPUT_DIR: out });
  try {
    for (const force of ['false', 'true', 0, 1, [], {}]) {
      const r = await c.tool('build_mechanism_page', { spec: badSpec, force });
      assert.equal(r.isError, true, JSON.stringify(force));
      assert.match(textOf(r), /^force 必须是布尔值/);
    }
    assert.deepEqual(fs.readdirSync(out), []);
    // 真正的布尔值照旧
    assert.equal((await c.tool('build_mechanism_page', { spec: badSpec, force: false })).structuredContent.built, false);
    assert.equal((await c.tool('build_mechanism_page', { spec: badSpec, force: true })).structuredContent.built, true);
    for (const [k, v] of [['show_maps', 'false'], ['lone_pairs', 'false'], ['overwrite', 'yes'], ['highlight', 1], ['save_path', 7]]) {
      const r = await c.tool('render_structure', { smiles: 'CCO', [k]: v });
      assert.equal(r.isError, true, k);
      assert.match(textOf(r), new RegExp(`^${k} 必须是`));
    }
  } finally { c.close(); }
});

test('参数检查：每个工具的每个参数都按声明的类型、枚举与必填项检查，错误是工具结果而不是协议错误', { timeout: 60000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('types'), OCG_OFFLINE: '1' });
  const wrong = { string: 12, boolean: 'true', integer: 1.5, array: 'x', object: [] };
  try {
    const { tools } = (await c.call('tools/list', {})).result;
    let checked = 0;
    for (const t of tools) {
      const props = t.inputSchema.properties || {}, required = t.inputSchema.required || [];
      const base = Object.fromEntries(required.map(k => [k, 'CCO']));
      for (const [k, s] of Object.entries(props)) {
        const m = await c.call('tools/call', { name: t.name, arguments: { ...base, [k]: wrong[s.type] } });
        assert.equal(m.error, undefined, `${t.name}.${k}`);
        assert.equal(m.result.isError, true, `${t.name}.${k}`);
        assert.ok(textOf(m.result).startsWith(k), `${t.name}.${k}：${textOf(m.result)}`);
        if (s.enum) {
          const e = (await c.tool(t.name, { ...base, [k]: 'nonsense' }));
          assert.match(textOf(e), new RegExp(`^${k} 只能是 ${s.enum.join(' / ')}，收到字符串 "nonsense"`), `${t.name}.${k}`);
        }
        checked++;
      }
      for (const k of required) {
        const { [k]: _, ...rest } = base;
        for (const args of [rest, { ...rest, [k]: null }]) {
          const r = await c.tool(t.name, args);
          assert.equal(r.isError, true, t.name);
          assert.match(textOf(r), new RegExp(`^缺少必填参数 .*${k}`), t.name);
        }
      }
    }
    assert.ok(checked >= 60, `只查了 ${checked} 个参数`);
  } finally { c.close(); }
});

test('参数检查：null 等于没传；没有歧义的写法照旧接受', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('lenient') });
  try {
    // null、枚举的空字符串：当成没传
    const r = await c.tool('render_structure', { smiles: 'CCO', highlight: null, show_maps: null, lone_pairs: null, save_path: null, overwrite: null, renderer: '' });
    assert.equal(r.isError, undefined, textOf(r));
    assert.equal(r.structuredContent.argumentWarnings, undefined);
    assert.equal((await c.tool('get_style_guide', { part: '' })).isError, undefined);
    // spec 写成 JSON 字符串、frames 只写一个数、整数写成字符串
    assert.equal((await c.tool('verify_mechanism', { spec: fischer })).structuredContent.ok, true);
    assert.deepEqual((await c.tool('export_cdxml', { spec_json: fischer, frames: 2, return_cdxml: false })).structuredContent.frames, [2]);
    assert.deepEqual((await c.tool('suggest_arrows', { spec_json: fischer, frame: '3' })).structuredContent.steps.map(s => s.frame), [3]);
    // 带 BOM 的规格文件
    const file = path.join(mkdir('bom'), 'spec.json');
    fs.writeFileSync(file, '\uFEFF' + fischer);
    assert.equal((await c.tool('verify_mechanism', { spec_path: file })).structuredContent?.ok, true);
  } finally { c.close(); }
});

test('参数检查：没填的参数发成空字符串时等于没传', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('blank') });
  const good = async (name, args) => { const r = await c.tool(name, args); assert.equal(r.isError, undefined, `${name}：${textOf(r)}`); return r.structuredContent; };
  try {
    const plain = await good('render_structure', { smiles: 'CCO' });
    assert.equal((await good('render_structure', { smiles: 'CCO', highlight: '', show_maps: '', lone_pairs: '', save_path: '', overwrite: '', renderer: '' })).svg, plain.svg);
    assert.equal((await good('verify_mechanism', { spec: '', spec_json: fischer, spec_path: '' })).ok, true);
    assert.equal((await good('suggest_arrows', { spec_json: fischer, frame: '' })).steps.length, 6);
    assert.equal((await good('export_cdxml', { smiles: 'CCO', spec: '', spec_json: '', spec_path: '', frames: '', output_path: '', check: '' })).exported, true);
    assert.equal((await good('export_cdxml', { smiles: '', spec_json: fischer, frames: [1], overwrite: '' })).exported, true);
    const mol = '\n  test\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 O   0  0\nM  END\n';
    assert.equal((await good('read_structure_file', { path: '', text: mol, format: '' })).structures[0].formula, 'H2O');
    // 必填的、几选一里全空的仍然是错
    for (const [name, args] of [['analyze_molecule', { smiles: '' }], ['export_cdxml', { smiles: '', spec_json: '' }], ['read_structure_file', { path: '', text: '' }]]) assert.equal((await c.tool(name, args)).isError, true, name);
  } finally { c.close(); }
});

test('参数检查：不认识的参数在结果里提醒，两份内容保持一致；拼错必填参数时一并指出', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('unknown') });
  try {
    const r = await c.tool('analyze_molecule', { smiles: 'CCO', smile: 'CC', __proto__x: 1 });
    assert.equal(r.isError, undefined);
    assert.equal(r.structuredContent.formula, 'C2H6O');
    assert.match(r.structuredContent.argumentWarnings[0], /忽略了不认识的参数 smile、__proto__x。analyze_molecule 的参数：smiles/);
    assert.deepEqual(JSON.parse(textOf(r)), r.structuredContent);
    assert.equal(r.content.length, 1);
    const missing = await c.tool('analyze_molecule', { smile: 'CCO' });
    assert.match(textOf(missing), /^缺少必填参数 smiles；收到了不认识的参数 smile/);
    const guide = await c.tool('get_style_guide', { part: 'conventions', section: 3 }); // 纯文本结果：另加一段
    assert.match(guide.content.at(-1).text, /^提醒：忽略了不认识的参数 section/);
    // 页面放在最后一段的约定不变
    const page = await c.tool('build_mechanism_page', { spec_json: fischer, return_html: true, colour: 'x' });
    assert.match(page.content.at(-1).text, /^<!doctype html>/);
  } finally { c.close(); }
});

// ═════════ 并发与取消（OCI-07、OCI-F4）═════════
// 只收请求、从不回应的上游：模拟卡住的 PubChem / OPSIN
async function silentUpstream() {
  const live = new Set();
  let peak = 0, total = 0;
  const srv = http.createServer((req, res) => {
    live.add(res);
    total++;
    peak = Math.max(peak, live.size);
    res.on('close', () => live.delete(res));
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  return {
    env: { OCG_OPSIN_BASE: base, OCG_PUBCHEM_BASE: base },
    live, peak: () => peak, total: () => total,
    until: async n => { while (live.size !== n) await sleep(5); },
    answer: (status, obj) => { for (const res of live) { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); } },
    stop: () => { srv.closeAllConnections?.(); return new Promise(r => srv.close(r)); },
  };
}

test('stdio：慢查询不挡 ping 与别的调用；取消后立刻断开上游、不回应', { timeout: 30000 }, async () => {
  const up = await silentUpstream();
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('cancel-net'), ...up.env, OCG_NET_TIMEOUT_MS: '20000' });
  try {
    c.send(toolCall('name', 'name_to_smiles', { name: 'aspirin' }), { jsonrpc: '2.0', id: 'ping', method: 'ping' }, toolCall('mol', 'analyze_molecule', { smiles: 'CCO' }));
    assert.deepEqual((await c.reply('ping')).result, {});
    assert.equal((await c.reply('mol')).result.structuredContent.formula, 'C2H6O');
    assert.equal(c.msgs.some(m => m.id === 'name'), false);
    await up.until(1);
    const t0 = performance.now();
    c.send(cancelNote('name', '用户\n取消'));
    await up.until(0); // 上游连接断开了，不是等超时
    assert.ok(performance.now() - t0 < 5000);
    // 关 stdin 后很快退出：没有留下在等的请求，也没有补发回应
    assert.equal(await c.end(), 0);
    assert.ok(performance.now() - t0 < 10000);
    assert.deepEqual(c.msgs.map(m => m.id).sort(), ['mol', 'ping']);
    assert.match(c.stderr(), /客户端取消了请求 "name"：用户 取消/);
    assert.equal(up.total(), 1); // 取消以后不再回退去查 PubChem
  } finally { c.close(); await up.stop(); }
});

test('stdio：取消正在算或排队的重计算，不写文件、不回应，之后照常', { timeout: 60000 }, async () => {
  const out = mkdir('cancel-heavy');
  const c = stdioClient({ OCG_OUTPUT_DIR: out });
  try {
    await c.tool('analyze_molecule', { smiles: 'C' });
    const build = (id, file) => toolCall(id, 'build_mechanism_page', { spec_json: fischer, output_path: file, return_html: false });
    // 同一次写入：前几个占满线程，后几个排队；全部取消
    const ids = Array.from({ length: 8 }, (_, i) => 'b' + i);
    c.send(...ids.map(id => build(id, id + '.html')), ...ids.map(id => cancelNote(id)));
    assert.equal((await c.tool('analyze_molecule', { smiles: 'CCO' })).structuredContent.formula, 'C2H6O');
    assert.equal((await c.tool('build_mechanism_page', { spec_json: fischer, output_path: 'after.html', return_html: false })).structuredContent.built, true);
    assert.equal(await c.end(), 0);
    assert.deepEqual(c.msgs.filter(m => String(m.id).startsWith('b')), []);
    assert.deepEqual(fs.readdirSync(out), ['after.html']);
  } finally { c.close(); }
});

test('stdio：等 Python 子进程的调用取消后不回应，也不占住别的调用', { timeout: 60000, skip: process.platform === 'win32' && '用 sh 脚本冒充 Python' }, async () => {
  const dir = mkdir('slow-python'), py = path.join(dir, 'python');
  fs.writeFileSync(py, '#!/bin/sh\ncat > /dev/null\nsleep 2\necho x >> "' + path.join(dir, 'done') + '"\necho \'{"ok":true,"summary":{},"centers":[]}\'\n', { mode: 0o755 });
  const c = stdioClient({ OCG_OUTPUT_DIR: dir, OCG_RDKIT_PYTHON: py });
  try {
    c.send(toolCall('s', 'check_stereochemistry', { reaction: 'CCBr.[OH-]>>CCO.[Br-]' }));
    await sleep(500);
    c.send(cancelNote('s'));
    assert.equal((await c.tool('analyze_molecule', { smiles: 'CCO' })).structuredContent.formula, 'C2H6O');
    assert.equal(await c.end(), 0);
    assert.equal(c.msgs.some(m => m.id === 's'), false);
  } finally { c.close(); }
});

test('取消通知：不认识、已完成、格式不对的都忽略；initialize 不能取消', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('cancel-ignore') });
  try {
    c.send({ jsonrpc: '2.0', id: 'init', method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 't', version: '0' } } }, cancelNote('init'));
    assert.equal((await c.reply('init')).result.protocolVersion, '2025-11-25');
    assert.equal((await c.tool('analyze_molecule', { smiles: 'C' })).structuredContent.formula, 'CH4');
    // 数字 7 与字符串 "7" 是两个 id
    c.send(toolCall(7, 'analyze_molecule', { smiles: 'CC' }), cancelNote('7'));
    assert.equal((await c.reply(7)).result.structuredContent.formula, 'C2H6');
    c.send(cancelNote(7), cancelNote('没有这个'), cancelNote({ a: 1 }), { jsonrpc: '2.0', method: 'notifications/cancelled' }, { jsonrpc: '2.0', method: 'notifications/cancelled', params: null });
    assert.deepEqual((await c.call('ping')).result, {});
    // 带 id 的取消通知仍然是错的请求
    c.send({ jsonrpc: '2.0', id: 'n', method: 'notifications/cancelled', params: { requestId: 7 } });
    assert.equal((await c.reply('n')).error.code, -32600);
    assert.doesNotMatch(c.stderr(), /客户端取消了请求/);
  } finally { c.close(); }
});

test('批量请求：能取消其中排在后面的一条，其余照答', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('cancel-batch') });
  try {
    c.send([toolCall('x', 'verify_mechanism', { spec_json: fischer }), toolCall('y', 'analyze_molecule', { smiles: 'CC' }), { jsonrpc: '2.0', id: 'z', method: 'ping' }], cancelNote('y'));
    const batch = await c.wait(Array.isArray);
    assert.deepEqual(batch.map(m => m.id), ['x', 'z']);
  } finally { c.close(); }
});

test('stdio：一次发来 100 个计算全部有答复；联网查询同时最多 3 个', { timeout: 60000 }, async () => {
  const up = await silentUpstream();
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('many'), ...up.env, OCG_NET_TIMEOUT_MS: '20000' });
  try {
    c.send(...Array.from({ length: 100 }, (_, i) => toolCall('a' + i, 'analyze_molecule', { smiles: 'C'.repeat(i + 1) })));
    for (let i = 0; i < 100; i++) assert.equal((await c.reply('a' + i)).result.structuredContent?.elements.C, i + 1);
    const names = Array.from({ length: 8 }, (_, i) => 'n' + i);
    c.send(...names.map(n => toolCall(n, 'name_to_smiles', { name: n, source: 'opsin' })));
    await up.until(3);
    c.send(cancelNote('n7'), cancelNote('n0')); // 一个还在排队，一个占着名额
    await sleep(200);
    const answered = () => names.filter(n => c.msgs.some(m => m.id === n)).length;
    while (answered() < 6) { up.answer(200, { status: 'SUCCESS', smiles: 'CCO' }); await sleep(20); }
    assert.equal(up.peak(), 3);
    assert.deepEqual(names.filter(n => !c.msgs.some(m => m.id === n)), ['n0', 'n7']);
    // 名额没有漏掉：还能再同时跑 3 个
    c.send(...['p', 'q', 'r'].map(n => toolCall(n, 'name_to_smiles', { name: n, source: 'opsin' })));
    await up.until(3);
  } finally { c.close(); await up.stop(); }
});

test('旧版 SSE：同一会话里可以取消', { timeout: 30000 }, async () => {
  const up = await silentUpstream();
  const s = await startHttp({ ...up.env, OCG_NET_TIMEOUT_MS: '20000' });
  const ctl = new AbortController();
  try {
    const open = async () => {
      const reader = (await fetch(`http://127.0.0.1:${s.port}/sse`, { signal: ctl.signal })).body.getReader(), dec = new TextDecoder();
      const st = { text: '', until: async re => { while (!re.test(st.text)) st.text += dec.decode((await reader.read()).value); } };
      await st.until(/data: (\/messages\S+)/);
      st.post = body => s.req('POST', /data: (\/messages\S+)/.exec(st.text)[1], { body });
      return st;
    };
    const a = await open(), b = await open();
    await a.post(toolCall(1, 'name_to_smiles', { name: 'aspirin' }));
    await up.until(1);
    await b.post(cancelNote(1)); // 别人的会话：id 相同也取消不了
    await b.post({ jsonrpc: '2.0', id: 2, method: 'ping' });
    await b.until(/"id":2/);
    assert.equal(up.live.size, 1);
    const t0 = performance.now();
    await a.post(cancelNote(1));
    await up.until(0);
    assert.ok(performance.now() - t0 < 5000); // 是取消断开的，不是 20 秒后超时
    await a.post({ jsonrpc: '2.0', id: 3, method: 'ping' });
    await a.until(/"id":3/);
    assert.doesNotMatch(a.text, /"id":1/);
  } finally { ctl.abort(); await s.stop(); await up.stop(); }
});

// ═════════ 协议版本（OCI-21）与 outputSchema ═════════
test('HTTP：MCP-Protocol-Version 不支持时 400，initialize 与没带版本头的照常', { timeout: 30000 }, async () => {
  const s = await startHttp();
  const ping = { jsonrpc: '2.0', id: 5, method: 'ping' };
  try {
    for (const v of ['1900-01-01', '2026-07-28', 'garbage', '2025-06-18, 2025-06-18']) {
      const r = await s.rpc(ping, { 'MCP-Protocol-Version': v });
      assert.equal(r.status, 400, v);
      const { id, error } = r.json();
      assert.equal(id, 5);
      assert.match(error.message, /Unsupported protocol version.*2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05/);
      // 2026-07-28 版客户端看到这几个码会认定是新式服务器，不再退回 initialize
      assert.ok(![-32020, -32021, -32022].includes(error.code), String(error.code));
    }
    assert.equal((await s.rpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, { 'MCP-Protocol-Version': 'x' })).status, 400);
    assert.equal((await s.req('DELETE', '/mcp', { headers: { 'MCP-Protocol-Version': 'x' } })).status, 400);
    assert.equal((await s.req('DELETE', '/mcp')).status, 200);
    assert.equal((await s.rpc(ping)).status, 200);
    for (const v of ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']) assert.equal((await s.rpc(ping, { 'MCP-Protocol-Version': v })).status, 200, v);
    // 版本在 initialize 的正文里协商：更新的客户端得到我们支持的最新版
    const init = await s.rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2026-07-28', capabilities: {}, clientInfo: { name: 't', version: '0' } } }, { 'MCP-Protocol-Version': '2026-07-28' });
    assert.equal(init.status, 200);
    assert.equal(init.json().result.protocolVersion, '2025-11-25');
  } finally { await s.stop(); }
});

test('outputSchema 只发给协商到 2025-06-18 或更新版本的客户端', { timeout: 30000 }, async () => {
  const withOutput = tools => tools.filter(t => t.outputSchema).map(t => t.name);
  for (const [version, want] of [[null, false], ['2024-11-05', false], ['2025-03-26', false], ['2025-06-18', true], ['2025-11-25', true]]) {
    const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('schema-gate') });
    try {
      if (version) await c.init(version);
      const got = withOutput((await c.call('tools/list', {})).result.tools);
      assert.equal(got.length > 0, want, String(version));
      if (want) for (const n of ['analyze_molecule', 'check_reaction', 'classify_reaction', 'compare_molecules', 'check_stereochemistry', 'verify_mechanism', 'search', 'fetch']) assert.ok(got.includes(n), n);
    } finally { c.close(); }
  }
  const s = await startHttp();
  try {
    const list = headers => s.rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, headers).then(r => withOutput(r.json().result.tools).length);
    assert.equal(await list({}), 0);
    assert.equal(await list({ 'MCP-Protocol-Version': '2025-03-26' }), 0);
    assert.ok(await list({ 'MCP-Protocol-Version': '2025-06-18' }) >= 8);
  } finally { await s.stop(); }
});

test('结构化结果都符合声明的 outputSchema，正文里的 JSON 与它一致', { timeout: 120000 }, async t => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('schema'), OCG_RDKIT_PYTHON: rdkitPython() });
  try {
    await c.init('2025-11-25');
    const { tools } = (await c.call('tools/list', {})).result;
    const check = tools.find(t => t.name === 'check_reaction');
    assert.equal(check.inputSchema.properties.auto_map.type, 'boolean');
    assert.equal(check.inputSchema.properties.explain_mapping.type, 'boolean');
    assert.ok(check.outputSchema.properties.center.required.includes('mapping'));
    const topics = fs.readdirSync(path.join(root, 'topics')).filter(id => fs.existsSync(path.join(root, 'topics', id, 'spec.json')));
    const ids = (await c.tool('list_topics', {})).structuredContent.topics.map(x => x.id);
    const mol = '\n  test\n\n  2  1  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0\n    1.2990    0.7500    0.0000 O   0  0\n  1  2  1  0\nM  END\n';
    const cases = {
      analyze_molecule: [{ smiles: 'CC(=O)O' }, { smiles: '[13CH3:1][O-].[Na+]' }, { smiles: 'C[CH2]' }, { smiles: 'FS(F)(F)(F)(F)F' }, { smiles: 'C(C)(C)(C)(C)C' }, { smiles: '[Fe+2]' }],
      check_reaction: [{ reaction: 'CC(=O)O.OCC>>CC(=O)OCC.O' }, { reaction: '[CH3:1]Br>O>[CH3:2]O' },
        { reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O', explain_mapping: true },
        { reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O', probe_map: 4, probe_index: 1 },
        { reaction: 'CC(=O)O.CC[18OH]>>CC(=O)[18O]CC.O', explain_mapping: true },
        { reaction: 'CBr.[OH-]>>CO.[Br-]', auto_map: true }, { reaction: 'CBr.[OH-]>>CO.[Br-]', auto_map: false },
        { reaction: 'C>>CC' }, { reaction: '[CH4:1].[CH4:1]>>[CH4:1].[CH4:2]' }],
      classify_reaction: [{ reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O' }, { reaction: 'C>>C' }, { reaction: 'CC>>CCC' }],
      compare_molecules: [{ smiles_a: 'CCO', smiles_b: 'COC' }, { smiles_a: 'c1ccccc1O', smiles_b: 'CC' }],
      check_stereochemistry: rdkitStatus().available ? [
        { reaction: '[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]', expect: 'inversion' },
        { reaction: 'CCBr.[OH-]>>CCO.[Br-]' }, { reaction: '[CH3:1]/[CH:2]=[CH:3]/[CH3:4]>>[CH3:1]/[CH:2]=[CH:3]\\[CH3:4]' }] : [],
      verify_mechanism: [...topics.map(id => ({ spec_path: path.join(root, 'topics', id, 'spec.json') })), { spec: badSpec }, { spec: {} }, { spec: { title: 't', frames: [{ species: [{ id: 'a', smiles: 'C1C' }] }] } }],
      balance_reaction: [{ reaction: 'CC(=O)O.OCC>>CC(=O)OCC' }, { reaction: 'CCO>>CC=O', medium: 'acid' }, { reaction: 'CC(=O)O.CO.OCC>>CC(=O)OC.CC(=O)OCC.O' }, { reaction: 'CCO>>CCN', extra: false }],
      suggest_arrows: [...topics.map(id => ({ spec_path: path.join(root, 'topics', id, 'spec.json') })), { spec: { frames: [{ species: [{ id: 'a', smiles: '[CH3:1]Br.[OH-:2]' }] }, { species: [{ id: 'a', smiles: '[CH3:1][OH:2].[Br-]' }] }] } }],
      draft_mechanism: [{ reaction: '[OH-:1].[CH3:2][Br:3]>>[OH:1][CH3:2].[Br-:3]' }, { reaction: 'CCO>>CC=O' }],
      read_structure_file: [{ text: mol }, { text: `${mol}$$$$\n${mol}$$$$\n` }],
      search: [{ query: 'Birch' }, { query: '没有这种反应 zzz' }],
      fetch: ids.map(id => ({ id })),
    };
    if (!cases.check_stereochemistry.length) t.diagnostic('没有 RDKit：check_stereochemistry 的结果没有核对');
    let n = 0;
    for (const tool of tools.filter(x => x.outputSchema)) {
      assert.equal(tool.outputSchema.type, 'object', tool.name);
      assert.ok(cases[tool.name], `${tool.name} 声明了 outputSchema，但这里没有用例`);
      for (const args of cases[tool.name]) {
        const r = await c.tool(tool.name, args);
        assert.ok(r.structuredContent, `${tool.name} ${JSON.stringify(args).slice(0, 80)}：${textOf(r)}`);
        assert.deepEqual(schemaErrors(tool.outputSchema, r.structuredContent), [], `${tool.name} ${JSON.stringify(args).slice(0, 80)}`);
        assert.deepEqual(JSON.parse(textOf(r)), JSON.parse(JSON.stringify(r.structuredContent)), tool.name);
        n++;
      }
    }
    assert.equal(tools.filter(x => x.outputSchema).length, Object.keys(cases).length);
    t.diagnostic(`核对了 ${n} 个结果`);
  } finally { c.close(); }
});

// ═════════ 启动选项（OCI-20）═════════
test('启动选项：写错的给一行说明并以 1 退出，不当成 stdio 启动', { timeout: 60000 }, () => {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'PORT' && k !== 'HOST'));
  const run = (args, more = {}) => spawnSync(process.execPath, [server, ...args], { input: '', encoding: 'utf8', timeout: 20000, env: { ...env, ...more } });
  for (const [args, re, more] of [
    [['--http', '--port', 'abc'], /--port 必须是 0–65535 的整数，收到 abc/],
    [['--http', '--port', '70000'], /收到 70000/],
    [['--http', '--port', '80.5'], /收到 80\.5/],
    [['--http', '--port'], /--port 后面缺少值/],
    [['--port', '--http'], /--port 后面缺少值/],
    [['--http', '--host='], /--host 后面缺少值/],
    [['--htpp', '--port', '18934'], /不认识的启动选项 --htpp/],
    [['http'], /不认识的启动选项 http/],
    [['--http=1'], /--http 后面不用跟值/],
    [['--stdio', '--http'], /只能选一个/],
    [['--http'], /环境变量 PORT 必须是.*收到 xyz/, { PORT: 'xyz' }],
  ]) {
    const r = run(args, more);
    assert.equal(r.status, 1, args.join(' ') + r.stderr);
    assert.match(r.stderr, re, args.join(' '));
    assert.equal(r.stderr.trim().split('\n').length, 1, r.stderr);
    assert.match(r.stderr, /用法：/);
    assert.equal(r.stdout, '');
  }
  for (const args of [[], ['--stdio']]) assert.match(run(args).stderr, /stdio 就绪/);
  const stray = run(['--port', '1234']); // 以前就能启动，照旧，但说一声
  assert.equal(stray.status, 0);
  assert.match(stray.stderr, /只在 --http 模式下有用/);
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+\n$/);
  assert.match(run(['--help']).stdout, /balance_reaction/);
});
