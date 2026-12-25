// tests/mcp-*.test.mjs 共用的小客户端：stdio 与 HTTP 各一个，外加一个独立写的 JSON Schema 检查器（不借用服务器自己的）。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const server = path.join(root, 'mcp', 'server.mjs');
// 子进程不继承外面的 OCG_* 与 PORT / HOST，每个用例自己给
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('OCG_') && k !== 'PORT' && k !== 'HOST'));
export const sleep = ms => new Promise(r => setTimeout(r, ms));

export function tempRoot(test) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-mcp-'));
  test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return name => { const d = path.join(dir, name); fs.mkdirSync(d, { recursive: true }); return d; };
}

export function stdioClient(env = {}, args = []) {
  const p = spawn(process.execPath, [server, ...args], { env: { ...baseEnv, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  p.stdout.setEncoding('utf8');
  p.stderr.setEncoding('utf8');
  let buf = '', id = 0, err = '';
  const msgs = [], waiters = [];
  p.stderr.on('data', d => { err += d; });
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
  const exited = new Promise(resolve => p.on('close', resolve));
  const wait = pred => { const m = msgs.find(pred); return m ? Promise.resolve(m) : new Promise(resolve => waiters.push({ pred, resolve })); };
  const send = (...list) => p.stdin.write(list.map(x => JSON.stringify(x) + '\n').join('')); // 几条放进同一次写入
  const call = (method, params) => { const k = ++id; send({ jsonrpc: '2.0', id: k, method, params }); return wait(m => m.id === k); };
  return {
    msgs, send, call, wait, exited,
    reply: k => wait(m => m.id === k),
    stderr: () => err,
    init: version => call('initialize', { protocolVersion: version, capabilities: {}, clientInfo: { name: 't', version: '0' } }),
    tool: async (name, args) => (await call('tools/call', { name, arguments: args })).result,
    end: () => { p.stdin.end(); return exited; },
    close: () => p.kill(),
  };
}
export const toolCall = (id, name, args) => ({ jsonrpc: '2.0', id, method: 'tools/call', params: { name, arguments: args } });
export const cancelNote = (requestId, reason) => ({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId, ...(reason ? { reason } : {}) } });

// --port 0：系统分配空闲端口，从启动日志里读出来
export async function startHttp(env = {}) {
  const p = spawn(process.execPath, [server, '--http', '--port', '0'], { env: { ...baseEnv, ...env }, stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  p.stderr.setEncoding('utf8');
  const port = await new Promise((resolve, reject) => {
    p.stderr.on('data', d => { err += d; const m = /HTTP 就绪 http:\/\/[^/]*:(\d+)\/mcp/.exec(err); if (m) resolve(+m[1]); });
    p.on('exit', () => reject(new Error('HTTP 服务器没起来：' + err)));
  });
  const req = (method, p2, { headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const data = body == null ? null : JSON.stringify(body);
    const r = http.request({ host: '127.0.0.1', port, method, path: p2, agent: false, headers: { ...(data != null ? { 'Content-Type': 'application/json' } : {}), ...headers } }, res => {
      let d = '';
      res.setEncoding('utf8');
      res.on('data', c => { d += c; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: d, json: () => JSON.parse(d) }));
    });
    r.on('error', reject);
    r.end(data);
  });
  const rpc = (msg, headers) => req('POST', '/mcp', { body: msg, headers });
  return {
    port, req, rpc, stderr: () => err,
    tool: async (name, args) => (await rpc(toolCall(1, name, args))).json().result,
    stop: () => new Promise(r => { if (p.exitCode !== null || p.signalCode !== null) return r(); p.on('exit', r); p.kill(); }),
  };
}

// 按 JSON Schema 检查一个值，返回不符之处。只支持本项目用到的关键字；遇到别的关键字算不符，免得漏查
const typeOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
export function schemaErrors(schema, value, at = '$') {
  const out = [];
  for (const k of Object.keys(schema)) if (!['type', 'properties', 'required', 'items', 'enum', 'description'].includes(k)) out.push(`${at}: schema 用了 ${k}`);
  const types = [schema.type].flat(), t = typeOf(value);
  if (!types.some(x => x === t || (x === 'integer' && Number.isInteger(value)))) return [...out, `${at}: 应为 ${types.join(' / ')}，是 ${t}`];
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: ${value} 不在 enum 里`);
  if (t === 'object') {
    for (const k of schema.required || []) if (!Object.hasOwn(value, k)) out.push(`${at}.${k}: 缺少`);
    for (const [k, s] of Object.entries(schema.properties || {})) if (Object.hasOwn(value, k) && value[k] !== undefined) out.push(...schemaErrors(s, value[k], `${at}.${k}`));
  }
  if (t === 'array' && schema.items) value.forEach((v, i) => out.push(...schemaErrors(schema.items, v, `${at}[${i}]`)));
  return out;
}
