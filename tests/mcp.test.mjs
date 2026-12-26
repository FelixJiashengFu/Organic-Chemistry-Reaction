import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nvkPython } from '../mcp/nvkchem.mjs';

const server = fileURLToPath(new URL('../mcp/server.mjs', import.meta.url));
const fischer = fs.readFileSync(fileURLToPath(new URL('../topics/fischer-esterification/spec.json', import.meta.url)), 'utf8');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-'));
const mkdir = name => { const d = path.join(tmpRoot, name); fs.mkdirSync(d, { recursive: true }); return d; };
test.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }));
// 子进程不继承外面的 OCG_* 设置，每个用例自己给
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('OCG_')));
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ───────── stdio 客户端：记下收到的每一条消息 ─────────
function stdioClient(env = {}, nodeArgs = []) {
  const p = spawn(process.execPath, [...nodeArgs, server], { env: { ...baseEnv, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  p.stdout.setEncoding('utf8');
  p.stderr.setEncoding('utf8');
  let buf = '', id = 0, err = '';
  p.stderr.on('data', d => { err += d; });
  const msgs = [], waiters = [];
  p.stdout.on('data', d => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const m = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      msgs.push(m);
      for (const w of [...waiters]) if (w.pred(m)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(m); }
    }
  });
  const wait = pred => msgs.find(pred) ? Promise.resolve(msgs.find(pred)) : new Promise(resolve => waiters.push({ pred, resolve }));
  const send = x => p.stdin.write((typeof x === 'string' ? x : JSON.stringify(x)) + '\n');
  const call = (method, params) => { const k = ++id; send({ jsonrpc: '2.0', id: k, method, params }); return wait(m => m.id === k); };
  return {
    msgs, send, call,
    stderr: () => err,
    tool: async (name, args) => (await call('tools/call', { name, arguments: args })).result,
    note: method => send({ jsonrpc: '2.0', method }),
    // 发一条（可能不合规的）消息，再跟一个 ping 作记号；除工具调用外都按顺序处理，记号之前收到的就是这条消息的全部回应
    probe: async x => {
      const start = msgs.length, mark = 'mark-' + ++id;
      send(x);
      send({ jsonrpc: '2.0', id: mark, method: 'ping' });
      const m = await wait(y => y.id === mark);
      return msgs.slice(start, msgs.indexOf(m));
    },
    close: () => p.kill(),
  };
}

// ───────── HTTP：随机端口 20000–29999，端口被占就换一个 ─────────
async function startHttp(env = {}) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const port = 20000 + Math.floor(Math.random() * 10000);
    const p = spawn(process.execPath, [server, '--http', '--port', String(port)], { env: { ...baseEnv, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.setEncoding('utf8');
    const ready = await new Promise(resolve => {
      p.stderr.on('data', d => { err += d; if (/HTTP 就绪/.test(err)) resolve(true); });
      p.on('exit', () => resolve(false));
    });
    if (ready) {
      return {
        port, base: `http://127.0.0.1:${port}`,
        alive: () => p.exitCode === null && p.signalCode === null,
        stderr: () => err,
        stop: () => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.on('exit', r); p.kill(); }),
      };
    }
    if (!/EADDRINUSE/.test(err)) throw new Error('HTTP 服务器没起来：' + err);
  }
  throw new Error('找不到空闲端口');
}

// 用 node:http 发请求：Host、Origin 都能自己定
function req(port, { method = 'GET', path: p = '/', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const data = body == null ? null : typeof body === 'string' ? body : JSON.stringify(body);
    const h = { Host: `127.0.0.1:${port}`, ...(data != null ? { 'Content-Type': 'application/json' } : {}), ...headers };
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: h, agent: false }, res => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', c => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d, json: () => JSON.parse(d) }));
    });
    r.on('error', reject);
    if (data != null) r.write(data);
    r.end();
  });
}
const rpc = (port, msg, headers = {}) => req(port, { method: 'POST', path: '/mcp', headers, body: msg });

// 原样写字节（不合规的请求行、latin1 请求头），返回原始响应
function raw(port, bytes) {
  return new Promise(resolve => {
    const s = net.connect(port, '127.0.0.1', () => s.write(Buffer.from(bytes, 'latin1')));
    let out = '';
    s.setEncoding('latin1');
    s.on('data', d => { out += d; });
    s.on('close', () => resolve(out));
    s.on('error', () => resolve(out));
    setTimeout(() => s.destroy(), 2000);
  });
}
const statusOf = rawResp => +(/^HTTP\/1\.[01] (\d{3})/.exec(rawResp)?.[1] || 0);

// JSON Schema 只能用这几个关键字（各家平台的严格解析）
const SCHEMA_KEYS = new Set(['type', 'properties', 'required', 'items', 'enum', 'description']);
function assertPlainSchema(s, where) {
  for (const k of Object.keys(s)) assert.ok(SCHEMA_KEYS.has(k), `${where} 用了不允许的关键字 ${k}`);
  for (const [k, v] of Object.entries(s.properties || {})) assertPlainSchema(v, `${where}.${k}`);
  if (s.items) assertPlainSchema(s.items, where + '[]');
}

// ═════════ 基本功能 ═════════
test('stdio：握手、列工具、调用', { timeout: 30000 }, async () => {
  const out = mkdir('basic');
  const c = stdioClient({ OCG_OUTPUT_DIR: out });
  try {
    const init = await c.call('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    const old = await c.call('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(old.result.protocolVersion, '2024-11-05');
    c.note('notifications/initialized');
    const tools = (await c.call('tools/list', {})).result.tools;
    assert.ok(tools.length >= 10);
    assert.ok(tools.some(t => t.name === 'research_reaction'));
    const prediction = await c.tool('classify_reaction', { reaction: 'CC(=O)O.CCO>>CC(=O)OCC.O' });
    assert.equal(prediction.structuredContent.label, 'esterification');
    assert.equal((await c.tool('research_reaction', { reaction: 'C>>C', map: 'true' })).isError, true);
    for (const t of tools) {
      assert.match(t.name, /^[a-z_]{1,64}$/);
      assert.equal(t.inputSchema.type, 'object');
      assertPlainSchema(t.inputSchema, t.name);
    }
    const a = await c.tool('analyze_molecule', { smiles: 'CC(=O)OCC' });
    assert.equal(a.structuredContent.formula, 'C4H8O2');
    const bad = await c.tool('analyze_molecule', { smiles: 'C1CC' });
    assert.equal(bad.isError, true);
    // Fischer 示例必须 0 错误 0 提醒
    const v = await c.tool('verify_mechanism', { spec_json: fischer });
    assert.equal(v.structuredContent.ok, true);
    assert.equal(v.structuredContent.summary.errors, 0);
    assert.equal(v.structuredContent.summary.warnings, 0);
    const b = await c.tool('build_mechanism_page', { spec: JSON.parse(fischer) });
    assert.ok(fs.existsSync(b.structuredContent.path));
    assert.ok(b.structuredContent.path.startsWith(out));
    const s = await c.tool('search', { query: 'Birch' });
    const hits = JSON.parse(s.content[0].text).results;
    assert.ok(hits.length && hits[0].id.startsWith('birch'));
    const f = await c.tool('fetch', { id: hits[0].id });
    assert.ok(JSON.parse(f.content[0].text).text.length > 100);
    const g = await c.tool('get_style_guide', {});
    assert.match(g.content[0].text, /弯箭头/);
    assert.ok((await c.call('prompts/get', { name: 'draw_mechanism', arguments: { reaction: 'SN2' } })).result.messages.length);
    const res = (await c.call('resources/list', {})).result.resources;
    assert.ok((await c.call('resources/read', { uri: res[0].uri })).result.contents[0].text.length > 50);
    assert.equal((await c.call('nope', {})).error.code, -32601);
  } finally { c.close(); }
});

test('NVKChem：stdio 支持可选渲染器，保留核验、输入和写入限制', { timeout: 30000 }, async () => {
  const out = mkdir('nvk-limits');
  const c = stdioClient({ OCG_OUTPUT_DIR: out, OCG_NVKCHEM_PYTHON: path.join(out, 'missing-python') });
  try {
    const tools = (await c.call('tools/list', {})).result.tools;
    for (const name of ['render_structure', 'build_mechanism_page']) {
      assert.deepEqual(tools.find(t => t.name === name).inputSchema.properties.renderer.enum, ['ocg', 'nvkchem']);
    }
    const plain = await c.tool('render_structure', { smiles: 'CCO', renderer: 'ocg' });
    assert.match(plain.structuredContent.svg, /<svg/);
    const render = args => c.tool('render_structure', { smiles: 'CCO', renderer: 'nvkchem', save_path: 'mol.svg', ...args });
    assert.match((await render({ renderer: 'unknown' })).content[0].text, /renderer/);
    assert.match((await render({ smiles: 'C'.repeat(151) })).content[0].text, /超过单个分子上限/);
    assert.match((await render({ save_path: '../escape.svg' })).content[0].text, /OCG_OUTPUT_DIR/);
    const build = args => c.tool('build_mechanism_page', { renderer: 'nvkchem', spec_json: fischer, ...args });
    assert.match((await build({ force: true })).content[0].text, /不能使用 force/);
    const invalid = await build({ spec: { title: 'bad', frames: [] } });
    assert.equal(invalid.structuredContent.built, false);
    for (const result of [await render({}), await build({})]) {
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, /OCG_NVKCHEM_PYTHON/);
    }
    assert.deepEqual(fs.readdirSync(out), []);
  } finally { c.close(); }
});

test('NVKChem：stdio 实际导出 SVG 与双视图页面并报告 Br⁺ 差异', { timeout: 30000 }, async t => {
  const python = nvkPython();
  if (!process.env.OCG_NVKCHEM_PYTHON && spawnSync(python, ['-I', '-c', 'import nvkchem'], { windowsHide: true }).status !== 0) {
    return t.skip('可选测试需要 nvkchem==1.0.6');
  }
  const out = mkdir('nvk');
  const c = stdioClient({ OCG_OUTPUT_DIR: out, OCG_OFFLINE: '1', OCG_NVKCHEM_PYTHON: python });
  try {
    const args = { renderer: 'nvkchem', smiles: '[CH3:1][OH:2]', show_maps: true, highlight: '2:teal', save_path: 'methanol' };
    const r = await c.tool('render_structure', args);
    assert.equal(r.isError, undefined, r.content[0].text);
    const { svg, analysis, saved, renderer } = r.structuredContent;
    assert.equal(renderer, 'nvkchem');
    assert.equal(analysis.display, 'CH4O');
    assert.match(svg, /class="md-molecule"/);
    assert.match(svg, /#0f6e56/);
    assert.equal(fs.readFileSync(saved, 'utf8'), svg);
    assert.deepEqual(r.structuredContent.rendererWarnings, []);
    const bridged = await c.tool('render_structure', { smiles: 'C[Br+]C', renderer: 'nvkchem' });
    assert.match(bridged.structuredContent.rendererWarnings[0].message, /Br⁺/);
    assert.equal((await c.tool('render_structure', args)).isError, true);
    const spec_path = fileURLToPath(new URL('../topics/eas-bromination/spec.json', import.meta.url));
    const result = await c.tool('build_mechanism_page', { spec_path, renderer: 'nvkchem', return_html: true });
    assert.equal(result.isError, undefined, result.content[0].text);
    const page = result.structuredContent;
    assert.equal(page.renderer, 'nvkchem');
    assert.equal(page.built, true);
    assert.equal(page.summary.errors, 0);
    assert.deepEqual(page.rendererWarnings.map(w => w.frame), [2]);
    assert.match(page.rendererWarnings[0].message, /二配位 Br⁺/);
    const html = fs.readFileSync(page.path, 'utf8');
    assert.equal(result.content.at(-1).text, html);
    assert.equal(html.match(/data:image\/svg\+xml/g).length, 4);
    assert.match(html, /id="view-nvkchem"/);
  } finally { c.close(); }
});

test('NVKChem：HTTP / SSE 即使允许写文件也不能启动 Python', { timeout: 30000 }, async () => {
  const out = mkdir('nvk-http');
  const s = await startHttp({ OCG_OUTPUT_DIR: out, OCG_HTTP_WRITE: '1', OCG_NVKCHEM_PYTHON: path.join(out, 'missing-python') });
  try {
    const tools = (await rpc(s.port, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json().result.tools;
    assert.ok(tools.some(t => t.name === 'classify_reaction'));
    assert.ok(!tools.some(t => t.name === 'research_reaction'));
    const blocked = await rpc(s.port, { jsonrpc: '2.0', id: 8, method: 'tools/call', params: { name: 'research_reaction', arguments: { reaction: 'CCO>>CCO', map: true } } });
    assert.match(blocked.json().result.content[0].text, /仅支持本机 stdio/);
    for (const [name, args] of [['render_structure', { smiles: 'CCO', save_path: 'blocked.svg' }], ['build_mechanism_page', { spec_json: fischer }]]) {
      assert.deepEqual(tools.find(t => t.name === name).inputSchema.properties.renderer.enum, ['ocg']);
      const params = { name, arguments: { ...args, renderer: 'nvkchem' } };
      const result = (await rpc(s.port, { jsonrpc: '2.0', id: 2, method: 'tools/call', params })).json().result;
      assert.equal(result.isError, true);
      assert.match(result.content[0].text, /只支持本机 stdio/);
    }
    assert.deepEqual(fs.readdirSync(out), []);
  } finally { await s.stop(); }
});

test('HTTP：Streamable HTTP、SSE、令牌', { timeout: 30000 }, async () => {
  const s = await startHttp({ OCG_TOKEN: 'secret-token' });
  const H = { Accept: 'application/json, text/event-stream', Authorization: 'Bearer secret-token' };
  try {
    assert.equal((await rpc(s.port, {})).status, 401);
    const r = await rpc(s.port, { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '0' } } }, H);
    assert.equal(r.json().result.serverInfo.name, 'organic-chemistry-graph');
    assert.equal((await rpc(s.port, { jsonrpc: '2.0', method: 'notifications/initialized' }, H)).status, 202);
    const b = (await rpc(s.port, { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'build_mechanism_page', arguments: { spec_json: fischer } } }, H)).json();
    assert.equal(b.result.structuredContent.path, undefined); // 远程模式不写文件
    assert.match(b.result.content.at(-1).text, /^<!doctype html>/);
    // 远程只读模式：写文件的工具按只读标注
    const tools = (await rpc(s.port, { jsonrpc: '2.0', id: 3, method: 'tools/list' }, H)).json().result.tools;
    assert.equal(tools.find(t => t.name === 'build_mechanism_page').annotations.readOnlyHint, true);
    // 旧版 SSE（令牌放在查询串里，端点里会带上）
    const ctl = new AbortController();
    const sse = await fetch(s.base + '/sse?token=secret-token', { signal: ctl.signal });
    const reader = sse.body.getReader(), dec = new TextDecoder();
    let text = '';
    const until = async re => { while (!re.test(text)) text += dec.decode((await reader.read()).value); };
    await until(/data: (\/messages\S+)/);
    const ep = text.match(/data: (\/messages\S+)/)[1];
    assert.equal((await req(s.port, { method: 'POST', path: ep, body: { jsonrpc: '2.0', id: 7, method: 'tools/list' } })).status, 202);
    await until(/"id":7/);
    assert.match(text, /analyze_molecule/);
    ctl.abort();
  } finally { await s.stop(); }
});

// ═════════ HTTP 崩溃与认证 ═════════
test('HTTP：畸形请求目标不会让进程退出', { timeout: 30000 }, async () => {
  for (const env of [{}, { OCG_TOKEN: 'secret-token' }]) {
    const s = await startHttp(env);
    try {
      const h = `Host: 127.0.0.1:${s.port}\r\nConnection: close\r\n\r\n`;
      // 以前 new URL('//', base) 在 try 外抛错，未处理的 rejection 直接让进程退出
      const r1 = statusOf(await raw(s.port, `GET // HTTP/1.1\r\n${h}`));
      assert.ok(r1 >= 400 && r1 < 500, 'GET // → ' + r1);
      const r2 = statusOf(await raw(s.port, `OPTIONS * HTTP/1.1\r\n${h}`));
      assert.ok(r2 >= 400 && r2 < 500, 'OPTIONS * → ' + r2);
      await raw(s.port, `GET http://a:b:c/ HTTP/1.1\r\n${h}`);
      // '//host/mcp' 不能被当成主机名 + /mcp
      const r3 = await req(s.port, { method: 'POST', path: '//evil.example/mcp', body: { jsonrpc: '2.0', id: 1, method: 'ping' }, headers: { Authorization: 'Bearer secret-token' } });
      assert.equal(r3.status, 404);
      await sleep(100);
      assert.ok(s.alive(), s.stderr());
      assert.equal((await req(s.port, { path: '/health' })).status, 200);
    } finally { await s.stop(); }
  }
});

test('HTTP 令牌：多字节 / latin1 令牌不崩溃，Bearer 不区分大小写', { timeout: 30000 }, async () => {
  const s = await startHttp({ OCG_TOKEN: 'secret-token' });
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  try {
    // 字符数与令牌相同（12）但字节数不同：以前 timingSafeEqual 抛 RangeError，进程退出
    assert.equal((await req(s.port, { method: 'POST', path: '/mcp?token=%C3%A9xxxxxxxxxxx', body: ping })).status, 401);
    const r = await raw(s.port, `POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:${s.port}\r\nAuthorization: Bearer \xE9xxxxxxxxxxx\r\nContent-Type: application/json\r\nContent-Length: 2\r\nConnection: close\r\n\r\n{}`);
    assert.equal(statusOf(r), 401);
    await sleep(100);
    assert.ok(s.alive(), s.stderr());
    assert.equal((await rpc(s.port, ping, { Authorization: 'Bearer wrong-token!' })).status, 401);
    assert.equal((await rpc(s.port, ping, { Authorization: 'Bearer secret-tokenx' })).status, 401);
    assert.equal((await rpc(s.port, ping, { Authorization: 'bearer secret-token' })).status, 200);
    assert.equal((await rpc(s.port, ping, { Authorization: 'BEARER   secret-token' })).status, 200);
    assert.equal((await req(s.port, { method: 'POST', path: '/mcp?token=secret-token', body: ping })).status, 200);
  } finally { await s.stop(); }
});

test('SSE：设了令牌时 /sse 与 /messages 都要认证', { timeout: 30000 }, async () => {
  const s = await startHttp({ OCG_TOKEN: 'secret-token' });
  const ctl = new AbortController();
  try {
    assert.equal((await req(s.port, { path: '/sse' })).status, 401);
    // 令牌放在请求头里：端点里不带令牌，POST /messages 必须自己带
    const sse = await fetch(s.base + '/sse', { headers: { Authorization: 'Bearer secret-token' }, signal: ctl.signal });
    assert.equal(sse.status, 200);
    const reader = sse.body.getReader(), dec = new TextDecoder();
    let text = '';
    const until = async re => { while (!re.test(text)) text += dec.decode((await reader.read()).value); };
    await until(/data: (\/messages\S+)/);
    const ep = text.match(/data: (\/messages\S+)/)[1];
    assert.doesNotMatch(ep, /token=/);
    const msg = { jsonrpc: '2.0', id: 9, method: 'ping' };
    assert.equal((await req(s.port, { method: 'POST', path: ep, body: msg })).status, 401);
    assert.equal((await req(s.port, { method: 'POST', path: ep, body: msg, headers: { Authorization: 'Bearer nope' } })).status, 401);
    assert.equal((await req(s.port, { method: 'POST', path: ep, body: msg, headers: { Authorization: 'bearer secret-token' } })).status, 202);
    await until(/"id":9/);
  } finally { ctl.abort(); await s.stop(); }
});

// ═════════ Origin / Host / CORS ═════════
test('HTTP：校验 Host 与 Origin，CORS 只回显放行的来源', { timeout: 30000 }, async () => {
  const out = mkdir('origin');
  const victim = path.join(out, 'victim.html');
  fs.writeFileSync(victim, 'ORIGINAL');
  const s = await startHttp({ OCG_HTTP_WRITE: '1', OCG_OUTPUT_DIR: out });
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  try {
    // DNS 重绑定：Host 是攻击者的域名；还用 text/plain 这种“简单请求”绕过预检
    const attack = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'build_mechanism_page', arguments: { spec_json: fischer, output_path: 'victim.html', overwrite: true, return_html: false } } };
    const r1 = await req(s.port, { method: 'POST', path: '/mcp', body: attack, headers: { Host: `evil.example:${s.port}`, Origin: `http://evil.example:${s.port}`, 'Content-Type': 'text/plain' } });
    assert.equal(r1.status, 403);
    assert.equal(r1.headers['access-control-allow-origin'], undefined);
    // CSRF：Host 是本机，但网页来源不是
    const r2 = await req(s.port, { method: 'POST', path: '/mcp', body: attack, headers: { Origin: 'https://evil.example', 'Content-Type': 'text/plain' } });
    assert.equal(r2.status, 403);
    assert.equal(r2.headers['access-control-allow-origin'], undefined);
    assert.equal(fs.readFileSync(victim, 'utf8'), 'ORIGINAL');
    assert.equal((await req(s.port, { method: 'OPTIONS', path: '/mcp', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'POST' } })).status, 403);
    assert.equal((await req(s.port, { path: '/health', headers: { Host: `evil.example:${s.port}` } })).status, 403);
    // Host：本机名字 + 本端口才行
    for (const h of [`127.0.0.1:${s.port}`, `localhost:${s.port}`, `[::1]:${s.port}`, `LOCALHOST:${s.port}`]) assert.equal((await rpc(s.port, ping, { Host: h })).status, 200, h);
    for (const h of [`127.0.0.1:${s.port + 1}`, '127.0.0.1', `localhost.evil.example:${s.port}`, `127.0.0.1.nip.io:${s.port}`]) assert.equal((await rpc(s.port, ping, { Host: h })).status, 403, h);
    // 不带 Origin（非浏览器客户端）：不发任何 CORS 放行头，更没有通配符
    const plain = await rpc(s.port, ping);
    assert.equal(plain.status, 200);
    assert.equal(plain.headers['access-control-allow-origin'], undefined);
    // 本机来源：回显
    const local = await rpc(s.port, ping, { Origin: 'http://localhost:6274' });
    assert.equal(local.status, 200);
    assert.equal(local.headers['access-control-allow-origin'], 'http://localhost:6274');
    assert.match(local.headers.vary, /Origin/);
    const pre = await req(s.port, { method: 'OPTIONS', path: '/mcp', headers: { Origin: 'http://127.0.0.1:5173', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type, authorization' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers['access-control-allow-origin'], 'http://127.0.0.1:5173');
    assert.match(pre.headers['access-control-allow-headers'], /Authorization/);
    assert.equal((await rpc(s.port, ping, { Origin: 'null' })).status, 403);
  } finally { await s.stop(); }

  const t = await startHttp({ OCG_ALLOWED_ORIGINS: 'https://App.Example.com/, chrome-extension://abcdef', OCG_ALLOWED_HOSTS: '*.trycloudflare.com, mcp.example.com:8443' });
  try {
    const app = await rpc(t.port, ping, { Origin: 'https://app.example.com' });
    assert.equal(app.status, 200);
    assert.equal(app.headers['access-control-allow-origin'], 'https://app.example.com');
    assert.equal((await rpc(t.port, ping, { Origin: 'chrome-extension://abcdef' })).status, 200);
    assert.equal((await rpc(t.port, ping, { Origin: 'chrome-extension://other' })).status, 403);
    assert.equal((await rpc(t.port, ping, { Origin: 'null' })).status, 403);
    assert.equal((await rpc(t.port, ping, { Origin: 'https://other.example' })).status, 403);
    assert.equal((await rpc(t.port, ping, { Host: 'abc-def.trycloudflare.com' })).status, 200);
    assert.equal((await rpc(t.port, ping, { Host: 'trycloudflare.com' })).status, 403);
    assert.equal((await rpc(t.port, ping, { Host: 'mcp.example.com:8443' })).status, 200);
    assert.equal((await rpc(t.port, ping, { Host: 'mcp.example.com:9999' })).status, 403);
    assert.equal((await rpc(t.port, ping, { Host: `127.0.0.1:${t.port}` })).status, 200);
  } finally { await t.stop(); }
});

// ═════════ 写文件 ═════════
test('写文件：限制在 OCG_OUTPUT_DIR 之内，默认不覆盖', { timeout: 60000 }, async t => {
  const base = mkdir('confine/out'), outside = mkdir('confine/outside');
  const c = stdioClient({ OCG_OUTPUT_DIR: base });
  const build = args => c.tool('build_mechanism_page', { spec_json: fischer, return_html: false, ...args });
  try {
    const tools = (await c.call('tools/list', {})).result.tools;
    for (const name of ['build_mechanism_page', 'render_structure']) {
      const t = tools.find(x => x.name === name);
      assert.equal(t.annotations.destructiveHint, true, name);
      assert.equal(t.annotations.readOnlyHint, false, name);
      assert.equal(t.inputSchema.properties.overwrite.type, 'boolean', name);
    }
    // “..” 与绝对路径逃出去
    for (const p of ['../outside/dotdot.html', path.join(outside, 'abs.html'), '../../../../../../../../tmp/x.html']) {
      const r = await build({ output_path: p });
      assert.equal(r.isError, true, p);
      assert.match(r.content[0].text, /OCG_OUTPUT_DIR/);
    }
    assert.deepEqual(fs.readdirSync(outside), []);
    // 以 “..” 开头的普通文件名不算逃逸；目录内的绝对路径可以
    assert.equal((await build({ output_path: '..notes.html' })).structuredContent.path, path.join(base, '..notes.html'));
    assert.equal((await build({ output_path: path.join(base, 'abs-inside.html') })).isError, undefined);
    // 补扩展名；子目录自动创建
    const sub = await build({ output_path: 'sub/dir/page' });
    assert.equal(sub.structuredContent.path, path.join(base, 'sub', 'dir', 'page.html'));
    assert.ok(fs.existsSync(sub.structuredContent.path));
    // 已存在：默认报错，原文件不动；overwrite: true 才替换
    const keep = path.join(base, 'keep.html');
    fs.writeFileSync(keep, 'ORIGINAL');
    const again = await build({ output_path: 'keep.html' });
    assert.equal(again.isError, true);
    assert.match(again.content[0].text, /已存在.*overwrite/);
    assert.equal(fs.readFileSync(keep, 'utf8'), 'ORIGINAL');
    assert.equal((await build({ output_path: 'keep.html', overwrite: true })).structuredContent.path, keep);
    assert.match(fs.readFileSync(keep, 'utf8'), /^<!doctype html>/);
    // 默认文件名第二次生成也不会悄悄覆盖
    assert.equal((await build({})).isError, undefined);
    assert.equal((await build({})).isError, true);
    // 目录里的符号链接指向外面：不能借道写出去
    fs.symlinkSync(outside, path.join(base, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    const viaLink = await build({ output_path: 'link/x.html' });
    assert.equal(viaLink.isError, true);
    assert.match(viaLink.content[0].text, /符号链接/);
    assert.equal(fs.existsSync(path.join(outside, 'x.html')), false);
    // 目标本身是指向外面文件的符号链接：不覆盖时报已存在；覆盖时只替换链接，外面的文件不动
    const target = path.join(outside, 'target.html');
    fs.writeFileSync(target, 'OUTSIDE');
    const link = path.join(base, 'ln.html');
    try { fs.symlinkSync(target, link, 'file'); }
    catch (e) {
      if (process.platform !== 'win32' || e.code !== 'EPERM') throw e;
      // Windows 未开启开发者模式时普通用户不能创建文件符号链接。用同卷硬链接验证原子替换。
      fs.linkSync(target, link);
      t.diagnostic('无 Windows 文件符号链接权限，使用硬链接检查覆盖保护');
    }
    assert.equal((await build({ output_path: 'ln.html' })).isError, true);
    assert.equal((await build({ output_path: 'ln.html', overwrite: true })).isError, undefined);
    assert.equal(fs.readFileSync(target, 'utf8'), 'OUTSIDE');
    assert.match(fs.readFileSync(link, 'utf8'), /^<!doctype html>/);
    assert.equal(fs.lstatSync(path.join(base, 'ln.html')).isSymbolicLink(), false);
    // 不留临时文件
    assert.deepEqual(fs.readdirSync(base).filter(f => f.endsWith('.tmp')), []);
    // render_structure 的 save_path 同样处理
    assert.equal((await c.tool('render_structure', { smiles: 'CCO', save_path: '../outside/mol' })).isError, true);
    assert.equal((await c.tool('render_structure', { smiles: 'CCO', save_path: path.join(outside, 'abs') })).isError, true);
    const svg = await c.tool('render_structure', { smiles: 'CCO', save_path: 'mol' });
    assert.equal(svg.structuredContent.saved, path.join(base, 'mol.svg'));
    assert.equal((await c.tool('render_structure', { smiles: 'CCC', save_path: 'mol.svg' })).isError, true);
    assert.equal((await c.tool('render_structure', { smiles: 'CCC', save_path: 'mol.svg', overwrite: true })).isError, undefined);
    assert.deepEqual(fs.readdirSync(outside).sort(), ['target.html']);
  } finally { c.close(); }

  // OCG_ALLOW_ANY_PATH=1：本机明确放开以后可以写到外面（仍然不悄悄覆盖）
  const anyDir = mkdir('confine/any');
  const d = stdioClient({ OCG_OUTPUT_DIR: base, OCG_ALLOW_ANY_PATH: '1' });
  try {
    const p = path.join(anyDir, 'free.html');
    assert.equal((await d.tool('build_mechanism_page', { spec_json: fischer, output_path: p, return_html: false })).structuredContent.path, p);
    assert.equal((await d.tool('build_mechanism_page', { spec_json: fischer, output_path: p, return_html: false })).isError, true);
  } finally { d.close(); }
});

test('HTTP 写文件模式：output_path 同样受限', { timeout: 30000 }, async () => {
  const base = mkdir('http-write/out'), outside = mkdir('http-write/outside');
  const s = await startHttp({ OCG_HTTP_WRITE: '1', OCG_OUTPUT_DIR: base });
  const call = (name, args) => rpc(s.port, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }).then(r => r.json().result);
  try {
    const tools = (await rpc(s.port, { jsonrpc: '2.0', id: 1, method: 'tools/list' })).json().result.tools;
    assert.equal(tools.find(t => t.name === 'build_mechanism_page').annotations.destructiveHint, true);
    assert.equal((await call('build_mechanism_page', { spec_json: fischer, output_path: '../outside/dotdot.txt', return_html: false })).isError, true);
    assert.equal((await call('build_mechanism_page', { spec_json: fischer, output_path: path.join(outside, 'x.rc'), return_html: false })).isError, true);
    assert.equal((await call('render_structure', { smiles: 'CCO', save_path: path.join(outside, 'abs') })).isError, true);
    assert.deepEqual(fs.readdirSync(outside), []);
    const ok = await call('build_mechanism_page', { spec_json: fischer, output_path: 'page.txt', return_html: false });
    assert.equal(ok.structuredContent.path, path.join(base, 'page.txt.html')); // 一律以 .html 结尾
  } finally { await s.stop(); }
});

// ═════════ 输入上限 ═════════
test('输入上限：超大 SMILES / 规格立即报错，不卡住事件循环', { timeout: 60000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('limits') });
  const timed = async (name, args) => { const t0 = performance.now(); const r = await c.tool(name, args); return { r, ms: performance.now() - t0 }; };
  try {
    for (const [name, args] of [
      ['render_structure', { smiles: 'C'.repeat(1200) }],
      ['render_structure', { smiles: 'C'.repeat(151) }],
      ['render_structure', { smiles: 'C'.repeat(12000) }],
      ['analyze_molecule', { smiles: 'C'.repeat(501) }],
      ['check_reaction', { reaction: 'C'.repeat(32767) + '>>' + 'C'.repeat(32768) }],
    ]) {
      const { r, ms } = await timed(name, args);
      assert.equal(r.isError, true, name);
      assert.match(r.content[0].text, /上限/, name);
      assert.ok(ms < 1000, `${name} 用了 ${ms} ms`);
    }
    assert.equal((await c.tool('render_structure', { smiles: 'c1ccccc1O' })).isError, undefined);
    const chain = n => ({ id: 'c' + n + Math.random(), smiles: 'C'.repeat(n) });
    const specs = {
      frames: { title: 't', frames: Array.from({ length: 61 }, () => ({ species: [{ id: 'a', smiles: 'C' }] })) },
      perFrame: { title: 't', frames: [{ species: Array.from({ length: 31 }, (_, k) => ({ id: 's' + k, smiles: 'C' })) }] },
      hidden: { title: 't', frames: [{ species: [{ id: 'a', smiles: 'C' }], hidden: Array.from({ length: 31 }, () => 'O') }] },
      atoms: { title: 't', frames: [{ species: [chain(151)] }] },
      molObject: { title: 't', frames: [{ species: [{ id: 'm', mol: { atoms: Array.from({ length: 151 }, () => ({ el: 'C' })), bonds: [] } }] }] },
      layout: { title: 't', frames: [{ species: [chain(150), chain(150), chain(150)] }] },
      total: { title: 't', frames: Array.from({ length: 30 }, () => ({ species: [{ id: 'a', smiles: 'C' }], hidden: ['C'.repeat(140)] })) },
      arrows: { title: 't', frames: [{ species: [{ id: 'a', smiles: 'C' }], arrows: Array.from({ length: 61 }, () => ({ from: 'a:1', to: 'a:2' })) }] },
    };
    for (const [k, spec] of Object.entries(specs)) {
      const { r, ms } = await timed('verify_mechanism', { spec });
      assert.equal(r.isError, true, k);
      assert.match(r.content[0].text, /上限/, k);
      assert.ok(ms < 1000, `${k} 用了 ${ms} ms`);
    }
    const huge = await timed('verify_mechanism', { spec_json: JSON.stringify({ title: 'x'.repeat(1000001), frames: [] }) });
    assert.equal(huge.r.isError, true);
    assert.match(huge.r.content[0].text, /上限/);
    const hugeBuild = await timed('build_mechanism_page', { spec: { title: 't', frames: [{ species: [chain(150), chain(150), chain(150)] }] } });
    assert.equal(hugeBuild.r.isError, true);
  } finally { c.close(); }

  // HTTP：以前一条 12 KB 的 SMILES 卡住事件循环约 20 s 后 OOM 退出
  const s = await startHttp({});
  try {
    const t0 = performance.now();
    const heavy = rpc(s.port, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'render_structure', arguments: { smiles: 'C'.repeat(12000) } } });
    const health = await req(s.port, { path: '/health' });
    assert.equal(health.status, 200);
    const r = (await heavy).json();
    assert.equal(r.result.isError, true);
    assert.ok(performance.now() - t0 < 2000);
    // 请求体超限：413，进程不退出
    const big = await req(s.port, { method: 'POST', path: '/mcp', body: 'x'.repeat(4.1e6) }).catch(e => ({ status: 'err ' + e.code }));
    assert.ok(big.status === 413 || String(big.status).startsWith('err'), String(big.status));
    await sleep(100);
    assert.ok(s.alive(), s.stderr());
  } finally { await s.stop(); }
});

// ═════════ stdio 退出 ═════════
test('stdio：stdin 关闭后先把输出写完再退出（管道读得慢也不截断）', { timeout: 60000 }, async () => {
  const dir = mkdir('drain');
  const input = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } },
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'build_mechanism_page', arguments: { spec_json: fischer, return_html: true } } },
    { jsonrpc: '2.0', id: 3, method: 'ping' },
  ].map(m => JSON.stringify(m)).join('\n'); // 最后一行没有换行符：也要处理
  const child = spawn(process.execPath, [server], {
    env: { ...baseEnv, OCG_OUTPUT_DIR: path.join(dir, 'out') }, stdio: ['pipe', 'pipe', 'ignore'],
  });
  const closed = new Promise((resolve, reject) => child.once('error', reject).once('close', resolve));
  child.stdin.end(input);
  // 暂停消费 stdout，模拟使用管道且读取缓慢的 MCP 客户端，Windows 上不依赖 /bin/sh。
  let out = '';
  child.stdout.setEncoding('utf8');
  for await (const chunk of child.stdout) {
    if (!out) await sleep(1000);
    out += chunk;
  }
  const code = await closed;
  assert.equal(code, 0);
  const lines = out.trim().split('\n').map(l => JSON.parse(l));
  // 工具调用不再挡住后面的消息：ping 先答（v2.5.0 起，见 mcp/README.md “并发”），页面照样完整写出
  assert.deepEqual(lines.map(m => m.id), [1, 3, 2]);
  assert.ok(out.length > 65536, `输出只有 ${out.length} 字节`);
  assert.match(lines[2].result.content.at(-1).text, /<\/html>\s*$/);
});

// ═════════ JSON-RPC 边界 ═════════
test('JSON-RPC：id:null、带 id 的通知、空批量、继承属性当工具名', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('rpc') });
  try {
    let r = await c.probe({ jsonrpc: '2.0', id: null, method: 'ping' });
    assert.equal(r.length, 1);
    assert.equal(r[0].id, null);
    assert.equal(r[0].error.code, -32600);
    r = await c.probe({ jsonrpc: '2.0', id: 5, method: 'notifications/initialized' });
    assert.equal(r.length, 1);
    assert.equal(r[0].id, 5);
    assert.equal(r[0].error.code, -32600);
    r = await c.probe({ jsonrpc: '2.0', method: 'notifications/initialized' });
    assert.equal(r.length, 0);
    // 请求类方法不带 id 就是通知：不回应
    r = await c.probe({ jsonrpc: '2.0', method: 'tools/list' });
    assert.equal(r.length, 0);
    // 空批量：一条 Invalid Request（不是数组）
    r = await c.probe('[]');
    assert.equal(r.length, 1);
    assert.equal(Array.isArray(r[0]), false);
    assert.equal(r[0].error.code, -32600);
    r = await c.probe('[1]');
    assert.ok(Array.isArray(r[0]) && r[0][0].error.code === -32600);
    r = await c.probe(JSON.stringify(Array.from({ length: 51 }, (_, k) => ({ jsonrpc: '2.0', id: k, method: 'ping' }))));
    assert.equal(r[0].error.code, -32600);
    r = await c.probe(JSON.stringify([{ jsonrpc: '2.0', id: 'a', method: 'ping' }, { jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 'b', method: 'ping' }]));
    assert.deepEqual(r[0].map(m => m.id), ['a', 'b']);
    // id 类型不对：不回显它
    r = await c.probe({ jsonrpc: '2.0', id: { a: [1] }, method: 'ping' });
    assert.equal(r[0].id, null);
    assert.equal(r[0].error.code, -32600);
    r = await c.probe({ jsonrpc: '2.0', id: 'x', method: 'tools/list', params: 'nope' });
    assert.equal(r[0].error.code, -32602);
    r = await c.probe({ jsonrpc: '2.0', id: 'y', method: 'tools/list', params: null });
    assert.ok(r[0].result.tools.length);
    r = await c.probe('{not json');
    assert.equal(r[0].error.code, -32700);
    // Object.prototype 上的成员不是工具
    for (const name of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) {
      const m = await c.call('tools/call', { name, arguments: { secret: 1 } });
      assert.equal(m.error?.code, -32602, name);
      assert.match(m.error.message, /Unknown tool/);
    }
    assert.equal((await c.call('tools/call', { name: 'analyze_molecule', arguments: ['CCO'] })).error.code, -32602);
    assert.equal((await c.call('resources/read', {})).error.code, -32602);
  } finally { c.close(); }

  const s = await startHttp({});
  try {
    let r = await rpc(s.port, { jsonrpc: '2.0', id: null, method: 'tools/list' });
    assert.equal(r.status, 200);
    assert.equal(r.json().error.code, -32600);
    r = await rpc(s.port, '[]');
    assert.equal(r.status, 200);
    assert.equal(r.json().error.code, -32600);
    r = await rpc(s.port, { jsonrpc: '2.0', id: 3, method: 'notifications/initialized' });
    assert.equal(r.json().error.code, -32600);
    assert.equal((await rpc(s.port, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
    assert.equal((await rpc(s.port, '{bad')).status, 400);
  } finally { await s.stop(); }
});

// ═════════ worker 线程与超时 ═════════
// 都在输入上限内、却曾在主线程里一卡好几秒的输入（核心库以后变快了，这里就退化成普通调用，超时分支由下一个用例兜底）：
//   kekSmiles：176 个字符、98 个原子；凯库勒化回溯曾是指数级的，analyze 卡 5 s、render 卡 11 s
//   denseSmiles：272 个字符、150 个原子、210 根键的密集成环骨架；排版曾要 5 s
const kekSmiles = 'c1ccccc1.'.repeat(19) + 'c1cc1';
const denseSmiles = 'CCC1C2C3CC4CC21CC3C1C4C23CCC1C2CC1C23C3CC3C3C2C1C31CCCCC1C1CCCCCC11CC2C3CCCC1C3C2C12CC342CC3231CC1C4C22C45C3C5CC421CC1CC1C12C3C2C13CC12CC345C1C24C5C1CC2C311C2CC1C1CC1CC1C2CC2CCC1CC1CC2CC21C1CCCC2C34CC14CCC3C2CC1CC11CC23C4CC2C3C1CC1C4C2CCC2C2C1CCCC12C2C34CC3C31C4C23CC1CC1C';
const TIMEOUT_RE = /运行超过.*仍未完成，已中止/;
const timed = async f => { const t0 = performance.now(); const v = await f(); return { v, ms: performance.now() - t0 }; };

test('HTTP：慢输入在 worker 里限时跑，健康检查与其他请求 100 ms 内照常回应', { timeout: 60000 }, async t => {
  const s = await startHttp({ OCG_TOOL_TIMEOUT_MS: '1500' });
  const call = (name, args, id = 1) => rpc(s.port, { jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } }).then(r => r.json().result);
  let timedOut = 0;
  try {
    for (const [name, smiles] of [['render_structure', kekSmiles], ['analyze_molecule', kekSmiles], ['render_structure', denseSmiles]]) {
      const t0 = performance.now();
      const heavy = call(name, { smiles }).then(r => ({ r, ms: performance.now() - t0 }));
      await sleep(50);
      for (let i = 0; i < 5; i++) {
        const h = await timed(() => req(s.port, { path: '/health' }));
        assert.equal(h.v.status, 200);
        assert.ok(h.ms < 100, `${name} 进行中 /health 用了 ${h.ms.toFixed(1)} ms`);
      }
      for (const method of ['ping', 'tools/list']) {
        const m = await timed(() => rpc(s.port, { jsonrpc: '2.0', id: 2, method }));
        assert.equal(m.v.status, 200);
        assert.ok(m.ms < 100, `${name} 进行中 ${method} 用了 ${m.ms.toFixed(1)} ms`);
      }
      // 别的小计算换一个 worker 跑，不排在慢输入后面
      const small = await timed(() => call('analyze_molecule', { smiles: 'CCO' }, 3));
      assert.equal(small.v.structuredContent.formula, 'C2H6O');
      assert.ok(small.ms < 1000, `小计算用了 ${small.ms.toFixed(0)} ms`);
      // 慢输入：到点就中止（核心库变快了就是很快算完或报错），总之不超过时限太多
      const { r, ms } = await heavy;
      assert.ok(ms < 1500 + 1500, `${name} 用了 ${ms.toFixed(0)} ms`);
      if (TIMEOUT_RE.test(r.content[0].text)) {
        timedOut++;
        assert.equal(r.isError, true, name);
        assert.match(r.content[0].text, new RegExp(`^${name} 运行超过 1\\.5 秒`));
        assert.match(r.content[0].text, /OCG_TOOL_TIMEOUT_MS/);
        // 超时的 worker 被终止、换了新的：之后的调用照常
        assert.equal((await call('analyze_molecule', { smiles: 'CC(=O)O' }, 4)).structuredContent.formula, 'C2H4O2');
      } else t.diagnostic(`${name}（${smiles.length} 个字符）在 ${ms.toFixed(0)} ms 内算完了（核心库变快了）`);
    }
    if (!timedOut) t.diagnostic('这几个输入都没有超时：超时与换 worker 由下一个用例（时限 1 ms）覆盖');
    await sleep(100);
    assert.ok(s.alive(), s.stderr());
  } finally { await s.stop(); }
});

test('超时：终止并换掉 worker，返回中文 isError，不留下写了一半的文件', { timeout: 30000 }, async () => {
  const out = mkdir('timeout');
  // Fischer 核验要几十毫秒：时限 1 ms 必然超时，与核心库快慢无关
  const c = stdioClient({ OCG_OUTPUT_DIR: out, OCG_TOOL_TIMEOUT_MS: '1' });
  try {
    for (let k = 0; k < 2; k++) { // 第二次用的是补上的新 worker：照样限时，不会卡住也不会报“线程不可用”
      const r = await c.tool('verify_mechanism', { spec_json: fischer });
      assert.equal(r.isError, true);
      assert.match(r.content[0].text, /^verify_mechanism 运行超过 1 毫秒仍未完成，已中止/);
    }
    const b = await c.tool('build_mechanism_page', { spec_json: fischer, output_path: 'late.html', return_html: false });
    assert.equal(b.isError, true);
    assert.match(b.content[0].text, TIMEOUT_RE);
    // 不走 worker 的工具与方法不受影响
    assert.ok((await c.tool('list_topics', {})).structuredContent.topics.length);
    assert.deepEqual((await c.call('ping', {})).result, {});
    await sleep(500);
    assert.deepEqual(fs.readdirSync(out), []); // 写文件推迟到主线程，超时的调用什么都不写
    assert.equal(c.stderr().match(/已终止这个 worker 线程/g)?.length, 3, c.stderr());
  } finally { c.close(); }
  // 时限写错了：用默认值（15 s）并提示
  const d = stdioClient({ OCG_OUTPUT_DIR: out, OCG_TOOL_TIMEOUT_MS: 'abc' });
  try {
    assert.equal((await d.tool('verify_mechanism', { spec_json: fischer })).structuredContent.summary.errors, 0);
    await sleep(100);
    assert.match(d.stderr(), /OCG_TOOL_TIMEOUT_MS=abc 不是正数/);
  } finally { d.close(); }
});

test('建不了 worker（或 worker 起不来）时退回主线程里算', { timeout: 60000 }, async () => {
  const dir = mkdir('fallback');
  const noWorker = path.join(dir, 'no-worker.cjs'), badWorker = path.join(dir, 'bad-worker.cjs');
  // 模拟不支持 worker 的运行时：Worker 一构造就抛错（同步给 ESM 的具名导出）
  fs.writeFileSync(noWorker, "const wt = require('node:worker_threads'); wt.Worker = function () { throw new Error('不支持 worker'); }; require('node:module').syncBuiltinESMExports();\n");
  // worker 线程一启动就抛错（--require 会被 worker 继承）
  fs.writeFileSync(badWorker, "if (!require('node:worker_threads').isMainThread) throw new Error('worker 启动失败');\n");
  for (const [k, pre, re] of [[0, noWorker, /无法创建 worker 线程（不支持 worker）/], [1, badWorker, /worker 线程起不来（worker 启动失败）/]]) {
    const c = stdioClient({ OCG_OUTPUT_DIR: path.join(dir, 'out' + k) }, ['--require', pre]);
    try {
      assert.equal((await c.tool('analyze_molecule', { smiles: 'CC(=O)OCC' })).structuredContent.formula, 'C4H8O2');
      const v = await c.tool('verify_mechanism', { spec_json: fischer });
      assert.equal(v.structuredContent.summary.errors, 0);
      assert.equal(v.structuredContent.summary.passed, v.structuredContent.summary.total);
      const b = await c.tool('build_mechanism_page', { spec_json: fischer, return_html: false });
      assert.ok(fs.existsSync(b.structuredContent.path));
      await sleep(100);
      assert.match(c.stderr(), re);
      assert.match(c.stderr(), /改在主线程里跑/);
    } finally { c.close(); }
  }
});

// ═════════ Host 检查与隧道 ═════════
test('HTTP：设了令牌就不查 Host（隧道 / 反向代理直接可用），没设令牌时 403 说明怎么做', { timeout: 30000 }, async () => {
  const ping = { jsonrpc: '2.0', id: 1, method: 'ping' };
  const auth = { Authorization: 'Bearer secret-token' };
  const s = await startHttp({ OCG_TOKEN: 'secret-token', OCG_ALLOWED_HOSTS: 'mcp.example.com' });
  try {
    // cloudflared 默认把公网域名原样转发成 Host
    for (const Host of ['abcd-efgh.trycloudflare.com', 'mcp.example.com', `127.0.0.1:${s.port}`]) assert.equal((await rpc(s.port, ping, { Host, ...auth })).status, 200, Host);
    const h0 = await req(s.port, { path: '/health', headers: { Host: 'abcd-efgh.trycloudflare.com' } });
    assert.equal(h0.status, 200);
    // 没带令牌：只回 ok，不泄露版本与工具列表
    assert.deepEqual(JSON.parse(h0.body), { ok: true });
    const h1 = await req(s.port, { path: '/health', headers: { Host: 'abcd-efgh.trycloudflare.com', ...auth } });
    assert.ok(JSON.parse(h1.body).tools.includes('verify_mechanism'));
    // 重绑定的网页拿不到令牌：401，什么都做不了
    assert.equal((await rpc(s.port, ping, { Host: `evil.example:${s.port}` })).status, 401);
    assert.equal((await rpc(s.port, ping, { Host: `evil.example:${s.port}`, Origin: `http://evil.example:${s.port}`, 'Content-Type': 'text/plain' })).status, 403);
    // Origin 照查：带着令牌也不放行陌生网页来源
    const bad = await rpc(s.port, ping, { Host: 'abcd-efgh.trycloudflare.com', Origin: 'https://evil.example', ...auth });
    assert.equal(bad.status, 403);
    assert.equal(bad.headers['access-control-allow-origin'], undefined);
    await sleep(100);
    assert.match(s.stderr(), /OCG_ALLOWED_HOSTS 不起作用/);
  } finally { await s.stop(); }
  const t = await startHttp({});
  try {
    const r = await rpc(t.port, ping, { Host: 'abcd-efgh.trycloudflare.com' });
    assert.equal(r.status, 403);
    assert.equal(r.json().error, 'forbidden host');
    assert.match(r.json().detail, /OCG_TOKEN/);
    assert.match(r.json().detail, /OCG_ALLOWED_HOSTS/);
    assert.equal((await rpc(t.port, ping)).status, 200);
  } finally { await t.stop(); }
});

// ═════════ 输出路径是目录 ═════════
test('写文件：output_path / save_path 指向目录（含 "."）时写成目录里的默认文件名', { timeout: 30000 }, async () => {
  const base = mkdir('dirs/out');
  fs.mkdirSync(path.join(base, 'sub'));
  const c = stdioClient({ OCG_OUTPUT_DIR: base });
  const build = args => c.tool('build_mechanism_page', { spec_json: fischer, return_html: false, ...args });
  const page = 'fischer-esterification.html';
  try {
    assert.equal((await build({ output_path: '.' })).structuredContent.path, path.join(base, page)); // 以前写成 “..html”
    assert.equal((await build({ output_path: 'sub' })).structuredContent.path, path.join(base, 'sub', page));
    assert.equal((await build({ output_path: './new/' })).structuredContent.path, path.join(base, 'new', page));
    assert.equal((await build({ output_path: 'sub/..', overwrite: true })).structuredContent.path, path.join(base, page));
    assert.equal((await build({ output_path: path.join(base, 'sub'), overwrite: true })).structuredContent.path, path.join(base, 'sub', page));
    const up = await build({ output_path: '..' }); // 仍然逃不出 OCG_OUTPUT_DIR
    assert.equal(up.isError, true);
    assert.match(up.content[0].text, /OCG_OUTPUT_DIR/);
    // spec.id 只有点：不生成隐藏文件
    const dotted = await c.tool('build_mechanism_page', { spec: { ...JSON.parse(fischer), id: '.' }, return_html: false });
    assert.equal(dotted.structuredContent.path, path.join(base, 'mechanism.html'));
    assert.equal((await c.tool('render_structure', { smiles: 'CCO', save_path: '.' })).structuredContent.saved, path.join(base, 'structure.svg'));
    assert.equal((await c.tool('render_structure', { smiles: 'CCO', save_path: 'sub' })).structuredContent.saved, path.join(base, 'sub', 'structure.svg'));
    assert.deepEqual(fs.readdirSync(base).filter(f => f.startsWith('.')), []);
  } finally { c.close(); }
});

// ═════════ render_structure 只解析一次；说明文字 ═════════
test('render_structure：解析一次复用分子，结果与 analyze_molecule 一致', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('render') });
  try {
    for (const smi of ['c1ccccc1O', 'C[N+](C)(C)C', 'CC(=O)[O-]', '[CH3:1][OH:2]']) {
      const r = await c.tool('render_structure', { smiles: smi, highlight: '1:purple', show_maps: true });
      const a = (await c.tool('analyze_molecule', { smiles: smi })).structuredContent;
      assert.equal(r.isError, undefined, smi);
      assert.match(r.structuredContent.svg, /^<\?xml[\s\S]*<svg[\s\S]*<\/svg>\s*$/);
      assert.deepEqual(r.structuredContent.analysis, { display: a.display, molecularWeight: a.molecularWeight, ok: a.ok, issues: a.issues }, smi);
    }
    const bad = await c.tool('render_structure', { smiles: 'C1CC' });
    assert.equal(bad.isError, true);
    assert.match(bad.content[0].text, /^化学错误：/);
    const many = await c.tool('render_structure', { smiles: 'C'.repeat(151) });
    assert.match(many.content[0].text, /151 个原子，超过单个分子上限 150/);
  } finally { c.close(); }
});

test('工具说明与 draw_mechanism prompt：新的弯箭头写法、与共振式无关的不饱和度', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('desc') });
  try {
    const tools = (await c.call('tools/list', {})).result.tools;
    const d = n => tools.find(t => t.name === n).description;
    assert.match(d('verify_mechanism'), /to: \[B, X\]/);
    assert.match(d('verify_mechanism'), /写成 to: X 会报错/);
    assert.match(d('verify_mechanism'), /非键电子/);
    assert.match(d('analyze_molecule'), /与共振式.*无关/);
    assert.match(d('analyze_molecule'), /ringsPlusPi/);
    assert.match(tools.find(t => t.name === 'build_mechanism_page').inputSchema.properties.output_path.description, /"\."/);
    for (const t of tools) assertPlainSchema(t.inputSchema, t.name);
    const text = (await c.call('prompts/get', { name: 'draw_mechanism', arguments: { reaction: 'HBr 加成丙烯' } })).result.messages[0].content.text;
    assert.match(text, /"to": \["ene:1", "hbr:3"\]/);
    assert.match(text, /to: \[B, X\]/);
    assert.match(text, /凯库勒式/);
    assert.match(text, /不饱和度/);
    assert.doesNotMatch(text, /弯箭头从孤对电子或键出发/);
  } finally { c.close(); }
});

test('化学信息学工具与新 Prompts：analyze_functional_groups / compare_molecules 及工作流提示词', { timeout: 30000 }, async () => {
  const c = stdioClient({ OCG_OUTPUT_DIR: mkdir('chemtools') });
  try {
    const tools = (await c.call('tools/list', {})).result.tools;
    assert.ok(tools.length >= 16, `应有 ≥ 16 个工具，实际 ${tools.length}`);
    for (const t of tools) assertPlainSchema(t.inputSchema, t.name);

    const fg = await c.tool('analyze_functional_groups', { smiles: 'COc1ccccc1C(=O)O' });
    assert.equal(fg.isError, undefined);
    assert.equal(fg.structuredContent.tpsa, 46.53);
    assert.ok(fg.structuredContent.functionalGroups.some(g => g.id === 'carboxylic_acid'));
    assert.ok(fg.structuredContent.irBands.some(b => /2500–3300/.test(b.range)));

    const badFg = await c.tool('analyze_functional_groups', { smiles: 'C'.repeat(151) });
    assert.equal(badFg.isError, true);

    const cmp = await c.tool('compare_molecules', { smiles_a: 'CCO', smiles_b: 'COC' });
    assert.equal(cmp.isError, undefined);
    assert.equal(cmp.structuredContent.relationship, '构造异构体（同分异构）');
    assert.equal(cmp.structuredContent.delta.tpsaDiff, -11);

    const p1 = await c.call('prompts/get', { name: 'spectroscopy_and_structure', arguments: { target: 'aspirin' } });
    assert.match(p1.result.messages[0].content.text, /analyze_functional_groups/);
    const p2 = await c.call('prompts/get', { name: 'lab_safety_prep', arguments: { reaction: 'benzil + NaBH4' } });
    assert.match(p2.result.messages[0].content.text, /get_compound_safety/);
  } finally { c.close(); }
});

test('开源化学服务（OPSIN / PubChem 模拟）：解析、检索、GHS 安全、2D 相似、缓存、离线与超时', { timeout: 30000 }, async () => {
  const hits = new Map();
  const count = key => hits.set(key, (hits.get(key) || 0) + 1);
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const jsonRes = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (u.pathname === '/opsin/2-methoxybenzoic%20acid.json') {
      count('opsin-anisic');
      return jsonRes(200, { status: 'SUCCESS', smiles: 'COC1=C(C(=O)O)C=CC=C1', inchi: 'InChI=1S/C8H8O3/test', stdinchikey: 'ILUJQPXNXACGAN-UHFFFAOYSA-N' });
    }
    if (u.pathname === '/opsin/slow.json') {
      setTimeout(() => jsonRes(200, { status: 'SUCCESS', smiles: 'C' }), 400);
      return;
    }
    if (u.pathname.startsWith('/opsin/')) return jsonRes(404, { status: 'FAILURE', message: 'not found' });
    if (u.pathname.startsWith('/rest/pug/compound/name/aspirin/property/')) {
      count('pc-aspirin');
      return jsonRes(200, { PropertyTable: { Properties: [{ CID: 2244, IUPACName: '2-acetyloxybenzoic acid', MolecularFormula: 'C9H8O4', MolecularWeight: '180.16', SMILES: 'CC(=O)Oc1ccccc1C(=O)O', ConnectivitySMILES: 'CC(=O)Oc1ccccc1C(=O)O', InChIKey: 'BSYNRYMUTXBXSQ-UHFFFAOYSA-N', XLogP: 1.2, TPSA: 63.6, HBondDonorCount: 1, HBondAcceptorCount: 4, RotatableBondCount: 3 }] } });
    }
    if (u.pathname.startsWith('/rest/pug/compound/smiles/property/') && req.method === 'POST') {
      let b = '';
      req.on('data', d => { b += d; });
      req.on('end', () => {
        count('pc-smiles-post');
        const smi = new URLSearchParams(b).get('smiles');
        if (smi === 'COc1ccccc1C(=O)O') return jsonRes(200, { PropertyTable: { Properties: [{ CID: 11370, IUPACName: '2-methoxybenzoic acid', MolecularFormula: 'C8H8O3', MolecularWeight: '152.15', SMILES: 'COC1=CC=CC=C1C(=O)O', ConnectivitySMILES: 'COC1=CC=CC=C1C(=O)O', InChIKey: 'ILUJQPXNXACGAN-UHFFFAOYSA-N', XLogP: 1.6, TPSA: 46.5, HBondDonorCount: 1, HBondAcceptorCount: 3, RotatableBondCount: 2 }] } });
        return jsonRes(404, { Fault: { Message: 'Not found' } });
      });
      return;
    }
    if (u.pathname === '/rest/pug/compound/cid/2244/synonyms/JSON') {
      return jsonRes(200, { InformationList: { Information: [{ CID: 2244, Synonym: ['aspirin', 'ACETYLSALICYLIC ACID', '50-78-2'] }] } });
    }
    if (u.pathname === '/rest/pug_view/data/compound/2244/JSON/' && u.searchParams.get('heading') === 'GHS Classification') {
      return jsonRes(200, {
        Record: {
          RecordNumber: 2244,
          RecordTitle: 'Aspirin',
          Section: [{
            Section: [
              { Information: [{ Name: 'Pictogram(s)', Value: { StringWithMarkup: [{ String: '', Markup: [{ Extra: 'Irritant' }, { Extra: 'Irritant' }] }] } }, { Name: 'Signal', Value: { StringWithMarkup: [{ String: 'Warning' }] } }] },
              { Information: [{ Name: 'GHS Hazard Statements', Value: { StringWithMarkup: [{ String: 'H302: Harmful if swallowed' }, { String: 'H302: Harmful if swallowed' }] } }, { Name: 'Precautionary Statement Codes', Value: { StringWithMarkup: [{ String: 'P264, P270, and P301+P312' }] } }] },
            ],
          }],
        },
      });
    }
    if (u.pathname === '/rest/pug_view/data/compound/11370/JSON/') return jsonRes(404, { Fault: { Message: 'No GHS' } });
    if (u.pathname === '/rest/pug/compound/fastsimilarity_2d/smiles/cids/JSON' && req.method === 'POST') {
      return jsonRes(200, { IdentifierList: { CID: [2244, 338] } });
    }
    if (u.pathname.startsWith('/rest/pug/compound/cid/2244,338/property/')) {
      return jsonRes(200, {
        PropertyTable: {
          Properties: [
            { CID: 2244, IUPACName: '2-acetyloxybenzoic acid', MolecularFormula: 'C9H8O4', MolecularWeight: '180.16', SMILES: 'CC(=O)Oc1ccccc1C(=O)O', XLogP: 1.2, TPSA: 63.6 },
            { CID: 338, IUPACName: '2-hydroxybenzoic acid', MolecularFormula: 'C7H6O3', MolecularWeight: '138.12', SMILES: 'Oc1ccccc1C(=O)O', XLogP: 2.3, TPSA: 57.5 },
          ],
        },
      });
    }
    jsonRes(404, { Fault: { Message: 'Not found' } });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const env = { OCG_OUTPUT_DIR: mkdir('net'), OCG_OPSIN_BASE: `http://127.0.0.1:${port}/opsin`, OCG_PUBCHEM_BASE: `http://127.0.0.1:${port}/rest`, OCG_NET_TIMEOUT_MS: '3000' };
  const c = stdioClient(env);
  try {
    // 1. name_to_smiles: OPSIN 命中 + 缓存
    const n1 = await c.tool('name_to_smiles', { name: '2-methoxybenzoic acid' });
    assert.equal(n1.structuredContent.source, 'opsin');
    assert.equal(n1.structuredContent.localAnalysis.formula, 'C8H8O3');
    const n1c = await c.tool('name_to_smiles', { name: '2-methoxybenzoic acid' });
    assert.equal(n1c.structuredContent.cached, true);
    assert.equal(hits.get('opsin-anisic'), 1);

    // 2. name_to_smiles: OPSIN 未命中 → 回退 PubChem
    const n2 = await c.tool('name_to_smiles', { name: 'aspirin' });
    assert.equal(n2.structuredContent.source, 'pubchem');
    assert.equal(n2.structuredContent.cid, 2244);
    assert.equal(n2.structuredContent.localAnalysis.unsaturation, 6);

    // 3. lookup_compound: name + POST smiles + synonyms + 本地官能团
    const lk1 = await c.tool('lookup_compound', { query: 'aspirin', query_type: 'name' });
    assert.equal(lk1.structuredContent.cid, 2244);
    assert.ok(lk1.structuredContent.synonyms.includes('aspirin'));
    assert.ok(lk1.structuredContent.localFunctionalGroups.some(g => g.id === 'ester'));
    const lk2 = await c.tool('lookup_compound', { query: 'COc1ccccc1C(=O)O', query_type: 'smiles' });
    assert.equal(lk2.structuredContent.cid, 11370);
    assert.equal(hits.get('pc-smiles-post'), 1);

    // 4. get_compound_safety: GHS 去重提取，以及无 GHS 记录时返回 foundGhs: false
    const sf1 = await c.tool('get_compound_safety', { query: 'aspirin', query_type: 'name' });
    assert.equal(sf1.structuredContent.foundGhs, true);
    assert.equal(sf1.structuredContent.signal, 'Warning');
    assert.equal(sf1.structuredContent.pictograms.length, 1);
    assert.equal(sf1.structuredContent.hazardStatements.length, 1);
    assert.deepEqual(sf1.structuredContent.precautionaryCodes, ['P264', 'P270', 'P301+P312']);
    const sf2 = await c.tool('get_compound_safety', { query: '11370', query_type: 'cid' });
    assert.equal(sf2.structuredContent.foundGhs, false);

    // 5. search_similar_compounds: POST + 本地 Tanimoto
    const sim = await c.tool('search_similar_compounds', { smiles: 'CC(=O)Oc1ccccc1C(=O)O', threshold: 85, max_records: 5 });
    assert.equal(sim.structuredContent.count, 2);
    assert.equal(sim.structuredContent.results[0].localTanimoto, 1);
    assert.ok(sim.structuredContent.results[1].localTanimoto > 0);
  } finally { c.close(); }

  // 6. OCG_OFFLINE=1 禁用联网工具；OCG_NET_TIMEOUT_MS 生效
  const off = stdioClient({ ...env, OCG_OFFLINE: '1' });
  const slow = stdioClient({ ...env, OCG_NET_TIMEOUT_MS: '50' });
  try {
    for (const [tool, args] of [['name_to_smiles', { name: 'aspirin' }], ['lookup_compound', { query: 'aspirin' }], ['get_compound_safety', { query: 'aspirin' }], ['search_similar_compounds', { smiles: 'CCO' }]]) {
      const r = await off.tool(tool, args);
      assert.equal(r.isError, true, tool);
      assert.match(r.content[0].text, /离线模式/);
    }
    const rSlow = await slow.tool('name_to_smiles', { name: 'slow', source: 'opsin' });
    assert.equal(rSlow.isError, true);
    assert.match(rSlow.content[0].text, /超时/);
  } finally {
    off.close();
    slow.close();
    await new Promise(r => srv.close(r));
  }
});
