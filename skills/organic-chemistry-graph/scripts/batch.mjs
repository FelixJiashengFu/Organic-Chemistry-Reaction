// ochem batch：一个进程处理许多分子 / 反应 / 机理。输入一行一个 JSON 请求，输出一行一个 JSON 回复，顺序不变：
//   {"id":1,"op":"analyze","smiles":"CCO"}   →  {"id":1,"ok":true,"result":{…}}
//   {"id":2,"op":"analyze","smiles":"C("}    →  {"id":2,"ok":false,"error":{"type":"ChemError","message":"…"}}
// 坏行只让自己那一行失败；空行跳过。Python 包的 Engine 常驻的就是这个进程，所以每条回复都立刻写出。
// 也能直接运行：node batch.mjs …，参数与 ochem batch 相同。
import fs from 'node:fs';
import path from 'node:path';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import {
  ChemError, analyze, balanceReaction, buildPage, checkReaction, compareMolecules, descriptors, draftMechanism, externalResources,
  mechanismToCDXML, moleculeToCDXML, parseHighlight, readStructure, renderMolecule, standaloneSVG, suggestArrows, toMol, verifyMechanism,
} from './lib/index.js';

const HELP = `ochem batch — 一个进程处理许多分子、反应或机理，一行一个结果

用法:
  ochem batch < 请求.jsonl > 回复.jsonl
      每行一个请求：{"id":1,"op":"analyze","smiles":"CCO"}
      check 默认尝试为未编号的配平反应推断原子映射。关闭示例：
      {"op":"check","reaction":"CBr.[OH-]>>CO.[Br-]","options":{"autoMap":false}}
      {"op":"check","reaction":"CC(=O)O.CCO>>CC(=O)OCC.O","options":{"explainMapping":true}}
      {"op":"check","reaction":"CC(=O)O.CCO>>CC(=O)OCC.O","options":{"probeMap":4,"probeIndex":1}}
      每行一个回复：{"id":1,"ok":true,"result":{…}} 或 {"id":1,"ok":false,"error":{"type":"…","message":"…"}}
  ochem batch --op analyze --input molecules.csv --column smiles -o out.jsonl
      对表格的每一行做同一件事

选项:
  --op 操作       analyze、groups、render、cdxml（smiles）；compare（smiles_a、smiles_b）；
                  check、classify、balance、draft（reaction）；arrows（before、after）；verify、page（spec）
  --input 文件    .csv / .tsv（UTF-8，第一行是列名）；.jsonl；.sdf / .mol（每个结构一行回复，另带读到的 smiles 和没读入的内容 notes）；
                  其他文件每行一个 SMILES，空白后面可写名称。不写则读标准输入，有 --op 时也是每行一个 SMILES
  --column 列名   SMILES 或反应所在的列，默认就是上面括号里的字段名；compare 和 arrows 写两个，用逗号隔开
  --id 列名       用这一列作回复的 id，默认是第几条（从 1 开始，表头和空行不算）；.sdf 写数据字段名，默认是结构名称，没有名称时是第几个
  -o 文件         把回复写进文件，屏幕只报告总行数和失败行数

一行出错不影响其他行。退出码：0 全部成功；1 用法错误或文件读不了；2 有的行失败。`;

class UsageError extends Error { constructor(msg) { super(msg); this.name = 'UsageError'; } }

// 每个操作必填的字段；表格的列、纯文本的行也按这个顺序填
const FIELDS = {
  analyze: ['smiles'], groups: ['smiles'], render: ['smiles'], cdxml: ['smiles'], compare: ['smiles_a', 'smiles_b'],
  check: ['reaction'], classify: ['reaction'], balance: ['reaction'], draft: ['reaction'],
  arrows: ['before', 'after'], verify: ['spec'], page: ['spec'],
};

const errorsOf = r => r.checks.filter(c => !c.ok && c.level === 'error');

const OPS = {
  analyze: q => analyze(q.smiles),
  groups: q => descriptors(q.smiles),
  compare: q => compareMolecules(q.smiles_a, q.smiles_b),
  check: q => {
    const { autoMap = true, explainMapping = false, probeMap, probeIndex } = q.options;
    if (typeof autoMap !== 'boolean') throw new UsageError('options.autoMap 应为 true 或 false');
    if (typeof explainMapping !== 'boolean') throw new UsageError('options.explainMapping 应为 true 或 false');
    return checkReaction(q.reaction, { autoMap, explainMapping, probeMap, probeIndex });
  },
  classify: async q => (await import('./research.mjs')).classify(q.reaction), // 模型文件用到才读
  balance: q => balanceReaction(q.reaction, q.options),
  draft: q => draftMechanism(q.reaction, q.options),
  arrows: q => suggestArrows(q.before, q.after, q.options), // 每一帧：点号分隔的 SMILES，或规格里的物种数组
  // 与 ochem verify 的报告相同（引擎给出的其他字段原样带上）；svg: true 时每帧另带图
  verify: q => {
    const { frames, ...report } = verifyMechanism(q.spec);
    return { ...report, frames: frames.map(f => ({ title: f.title, species: f.species.map(s => ({ id: s.id, display: s.display })), error: f.error, ...(q.svg ? { svg: f.svg } : {}) })) };
  },
  // options.highlight：{"1":"teal"} 或 "1:teal"；颜色不认识、映射号不在分子里都报错，与 ochem render --hl 一致
  render: q => {
    const mol = toMol(q.smiles), { highlight: h } = q.options;
    const highlight = h == null ? undefined : parseHighlight(typeof h === 'string' ? h : Object.entries(h).map(pair => pair.join(':')).join(), mol);
    const svg = renderMolecule(mol, { ...q.options, highlight });
    return { svg: q.standalone ? standaloneSVG(svg) : svg };
  },
  // 核验没通过就不给页面，与 ochem page 一致；options.force 可跳过
  page: q => {
    const { force = false, homeUrl } = q.options, report = verifyMechanism(q.spec, { includeScene: true });
    if (!report.ok && force !== true) return { ok: false, summary: report.summary, errors: errorsOf(report) };
    const html = buildPage(q.spec, { report, cdxml: report.ok ? mechanismToCDXML(q.spec, { report }).cdxml : undefined, homeUrl });
    const ext = externalResources(html);
    if (ext.length) throw new Error('页面引用了在线资源：' + ext.join(', '));
    return { ok: report.ok, summary: report.summary, html };
  },
  cdxml: q => {
    if (q.spec === undefined) return { ok: true, cdxml: moleculeToCDXML(q.smiles, q.options) };
    const report = verifyMechanism(q.spec, { includeScene: true });
    if (!report.ok) return { ok: false, summary: report.summary, errors: errorsOf(report) };
    const { cdxml, frames } = mechanismToCDXML(q.spec, { ...q.options, report });
    return { ok: true, summary: report.summary, frames, cdxml };
  },
};

async function perform(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw new UsageError('一行应是一个 JSON 对象，如 {"id":1,"op":"analyze","smiles":"CCO"}');
  if (typeof q.op !== 'string' || !Object.hasOwn(OPS, q.op)) throw new UsageError(`op 应是 ${Object.keys(OPS).join(' / ')} 之一，收到 ${JSON.stringify(q.op)}`);
  for (const f of q.op === 'cdxml' && q.spec !== undefined ? ['spec'] : FIELDS[q.op]) {
    const v = q[f], text = typeof v === 'string' && v.trim() !== '', object = !!v && typeof v === 'object';
    if (!(f === 'spec' ? object : f === 'before' || f === 'after' ? text || object : text)) throw new UsageError(`${q.op} 需要 ${f}`);
  }
  const { options = {} } = q;
  if (!options || typeof options !== 'object' || Array.isArray(options)) throw new UsageError('options 应是 JSON 对象');
  return OPS[q.op]({ ...q, options });
}

// 只按 \n 分行：readline 会把 JSON 字符串里合法的 U+2028 / U+2029 也当成换行
async function* linesOf(chunks) {
  let rest = '';
  for await (const chunk of chunks) {
    let from = 0;
    for (let at; (at = chunk.indexOf('\n', from)) >= 0; from = at + 1) { yield rest + chunk.slice(from, at); rest = ''; }
    rest += chunk.slice(from);
  }
  if (rest) yield rest;
}

// CSV / TSV（RFC 4180）：引号里可以有分隔符、换行和 ""。空行给出 []；只有一列时，缺失值写成 ""（pandas 如此），给出 ['']
async function* rowsOf(chunks, sep) {
  let row = [], cell = '', open = false, quote = false, quoted = false;
  const end = () => { const done = row.length || quoted || cell.trim() ? [...row, cell] : []; row = []; cell = ''; quoted = false; return done; };
  for await (const chunk of chunks) for (const c of chunk) {
    if (open) {
      if (quote) { quote = false; if (c === '"') { cell += c; continue; } open = false; }
      else { if (c === '"') quote = true; else cell += c; continue; }
    }
    if (c === '"' && cell === '') open = quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') yield end();
    else if (c !== '\r') cell += c;
  }
  if (open && !quote) throw new Error('表格里有一个引号没有闭合，它后面的行都没有处理');
  const last = end();
  if (last.length) yield last;
}

async function* textOf(stream) {
  stream.setEncoding('utf8');
  let first = true;
  for await (const chunk of stream) { yield first ? chunk.replace(/^\uFEFF/, '') : chunk; first = false; }
}

// SDF / MOL：内存里一次只留一条记录；坏记录只影响自己，报错里的行号换算成整个文件的行号
async function* recordsOf(chunks) {
  let record = [], before = 0;
  const read = () => {
    if (!record.some(s => s.trim())) return [];
    try { return readStructure(record.join('\n'), { format: 'sdf', tolerant: true }).records; }
    catch (e) { return [{ name: record[0], data: {}, notes: [], error: e.message }]; }
  };
  const inFile = r => (r.error ? { ...r, error: r.error.replace(/第 (\d+) 行/g, (_, k) => `第 ${+k + before} 行`) } : r);
  for await (const line of linesOf(chunks)) {
    if (!line.startsWith('$$$$')) { record.push(line); continue; }
    yield* read().map(inFile);
    before += record.length + 1;
    record = [];
  }
  yield* read().map(inFile);
}

// 逐条给出 { q }；一条里没有能用的请求时给出 { id, error }；more 是回复里要多写的字段
async function* requestsOf(stream, { op, input, column, id }) {
  const chunks = textOf(stream), ext = path.extname(input || '').toLowerCase();
  const fields = op ? FIELDS[op] : [], columns = !column ? fields : fields.length > 1 ? column.split(',').map(s => s.trim()) : [column.trim()]; // 只要一列时，列名里可以有逗号
  if (op && columns.length !== fields.length) throw new UsageError(`${op} 需要 ${fields.length} 列（${fields.join('、')}），--column 写了 ${columns.length} 列`);
  const table = ext === '.csv' || ext === '.tsv', json = !op || ext === '.jsonl' || ext === '.ndjson', mdl = /^\.(sdf?|mol)$/.test(ext);
  if (/^\.(xlsx?|ods|numbers|json|rxn|rdf|cdxml|cdx)$/.test(ext)) throw new UsageError(`batch 不读 ${ext} 文件；请另存为 .csv、.tsv、.jsonl、.sdf 或每行一个 SMILES 的文本`);
  if ((table || mdl) && !op) throw new UsageError(`${ext} 输入要用 --op 写明做什么，如 --op analyze`);
  if (!json && fields[0] === 'spec') throw new UsageError(`${op} 的规格是 JSON，请用 .jsonl 输入，每行 {"spec":{…}}`);
  let n = 0, found = false, missing = false;
  if (table) {
    let find;
    for await (const row of rowsOf(chunks, ext === '.csv' ? ',' : '\t')) {
      if (!row.length) continue;
      if (find) { n++; yield { q: { op, id: find.id < 0 ? n : row[find.id] ?? null, ...Object.fromEntries(fields.map((f, i) => [f, (row[find.columns[i]] ?? '').trim()])) } }; continue; }
      const names = row.map(s => s.trim()), lower = names.map(s => s.toLowerCase());
      const at = name => {
        const i = names.includes(name) ? names.indexOf(name) : lower.indexOf(name.toLowerCase());
        if (i < 0) throw new UsageError(`表格没有 ${name} 列，只有：${names.join('、')}`);
        return i;
      };
      find = { columns: columns.map(at), id: id ? at(id) : -1 };
    }
    if (!find) throw new UsageError('表格是空的，第一行应是列名');
    return;
  }
  if (mdl) {
    if (column || fields.join() !== 'smiles') throw new UsageError(column ? '--column 不用于 .sdf 和 .mol 输入' : `${ext} 里是分子，${op} 需要 ${fields.join(' 和 ')}`);
    for await (const { name, smiles, data, notes, error } of recordsOf(chunks)) {
      n++;
      if (id && Object.hasOwn(data, id)) found = true; else if (!error) missing = true;
      const key = (id ? data[id] : name.trim()) || (id ? null : n), more = { ...(smiles && { smiles }), ...(notes.length && { notes }) };
      yield error ? { id: key, error: new ChemError(error) } : { q: { op, id: key, smiles }, more };
    }
    if (!n) throw new UsageError(`${ext} 文件里没有结构`);
    if (id && missing && !found) throw new UsageError(`没有一个结构有数据字段 ${id}，回复里的 id 都是 null；字段名要与文件里 > <…> 中的一字不差`);
    return;
  }
  if (!json && fields.length > 1) throw new UsageError(`${op} 每行需要 ${fields.join(' 和 ')}，请用 .csv 或 .jsonl 输入`);
  if (!json && (column || id)) throw new UsageError('--column 和 --id 不用于每行一个 SMILES 的输入，请用 .csv、.tsv 或 .jsonl');
  for await (const line of linesOf(chunks)) {
    if (!line.trim()) continue;
    n++;
    if (!json) { const [value, ...name] = line.trim().split(/\s+/); yield { q: { op, id: name.join(' ') || n, [fields[0]]: value } }; continue; }
    let q;
    try { q = JSON.parse(line); } catch (error) { yield { id: op ? n : null, error }; continue; }
    if (op) {
      if (typeof q === 'string') q = { [columns[0]]: q };
      if (q && typeof q === 'object' && !Array.isArray(q)) q = { ...q, op, id: q[id || 'id'] ?? n, ...Object.fromEntries(fields.map((f, i) => [f, q[columns[i]]])) };
    }
    yield { q, id: op ? n : null };
  }
}

function parseOptions(argv) {
  const names = { '--op': 'op', '--input': 'input', '--column': 'column', '--id': 'id', '-o': 'output' }, o = {};
  for (let i = 0; i < argv.length; i += 2) {
    const key = Object.hasOwn(names, argv[i]) ? names[argv[i]] : null, value = argv[i + 1];
    if (!key || key in o) throw new UsageError(`batch 的参数无效或重复：${argv[i]}`);
    if (!value || value.startsWith('-')) throw new UsageError(`${argv[i]} 后面要写一个值`);
    o[key] = value;
  }
  if (o.op && !Object.hasOwn(OPS, o.op)) throw new UsageError(`--op 应是 ${Object.keys(OPS).join(' / ')} 之一，收到 ${o.op}`);
  if (!o.op && (o.column || o.id)) throw new UsageError('--column 和 --id 要与 --op 一起用');
  return o;
}

/**
 * `ochem batch` 的入口。
 * @param {string[]} argv “batch” 之后的参数
 * @param {{ stdin?: import('node:stream').Readable, stdout?: import('node:stream').Writable }} [io] 测试时可换掉
 * @returns {Promise<number>} 退出码：0 全部成功，2 有的行失败。用法错误、文件读不了时抛出 Error，由调用者报告并以 1 退出
 */
export async function runBatch(argv, { stdin = process.stdin, stdout = process.stdout } = {}) {
  if (argv.length === 1 && ['-h', '--help'].includes(argv[0])) { stdout.write(HELP + '\n'); return 0; }
  const o = parseOptions(argv), file = o.output && path.resolve(o.output);
  let source = stdin, sink = null, broken = null, total = 0, failed = 0, bytes = 0;
  if (o.input) { source = fs.createReadStream(o.input); await once(source, 'open'); }
  if (file && o.input && fs.existsSync(file) && fs.realpathSync(file) === fs.realpathSync(o.input)) throw new UsageError('-o 不能和 --input 是同一个文件');
  const open = () => {
    if (file) fs.mkdirSync(path.dirname(file), { recursive: true });
    sink = file ? fs.createWriteStream(file) : stdout;
    sink.on('error', e => { broken = e; });
  };
  for await (const { q, id = null, error, more } of requestsOf(source, o)) {
    if (!sink) open(); // 第一条请求读出来才建文件：列名写错时不会清空已有的文件
    let reply;
    try { if (error) throw error; reply = { id: q?.id ?? null, ok: true, ...more, result: await perform(q) }; }
    catch (e) { failed++; reply = { id: q?.id ?? id, ok: false, ...more, error: { type: e?.name || 'Error', message: e?.message ?? String(e) } }; }
    const text = JSON.stringify(reply) + '\n';
    total++;
    bytes += Buffer.byteLength(text);
    if (!sink.write(text) && !broken) await once(sink, 'drain').catch(e => { broken = e; });
    if (broken) break;
  }
  if (file) {
    if (!sink) open();
    if (!broken) { sink.end(); await once(sink, 'finish').catch(e => { broken = e; }); }
    if (!broken) stdout.write(JSON.stringify({ written: file, bytes, total, failed }, null, 2) + '\n');
  }
  if (broken && broken.code !== 'EPIPE') throw broken; // EPIPE：下游（如 head）不再读了，正常结束
  return failed ? 2 : 0;
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Python 常驻的进程能开几小时：不占着用户的当前目录（Windows 删不掉被占用的目录，外接盘也推不出）
  if (process.argv.length === 2) process.chdir(path.parse(process.cwd()).root);
  try { process.exitCode = await runBatch(process.argv.slice(2)); }
  catch (e) { process.stderr.write((e.name === 'UsageError' ? '用法错误：' : '错误：') + e.message + '\n'); process.exitCode = 1; }
}
