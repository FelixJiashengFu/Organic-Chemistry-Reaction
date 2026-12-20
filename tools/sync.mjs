// 把 core/ 复制进 MCP 包与 skill（两者都要能单独分发），并由各专题 README 生成 catalog.json。
// 运行：node tools/sync.mjs      检查是否同步：node tools/sync.mjs --check
//
// 换行符：所有读入的文本先统一成 LF（去掉 BOM）再生成、再比较，写出的一律是 LF。
// 这样 Windows 默认的 CRLF 检出（core.autocrlf=true）不会让 --check 误报，也不会把 \r 写进 catalog.json。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const check = process.argv.includes('--check');
const SITE = 'https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/';
const targets = ['mcp/lib', 'skills/organic-chemistry-graph/scripts/lib'];
const coreFiles = fs.readdirSync(path.join(root, 'core')).filter(f => f.endsWith('.js') && !f.startsWith('._'));
let drift = [];

const lf = s => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const read = p => lf(fs.readFileSync(p, 'utf8'));

function write(rel, content) {
  const p = path.join(root, rel);
  content = lf(content);
  const cur = fs.existsSync(p) ? read(p) : null;
  if (cur === content) return;
  if (check) { drift.push(rel); return; }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

for (const t of targets) {
  for (const f of coreFiles) write(`${t}/${f}`, read(path.join(root, 'core', f)));
  const dir = path.join(root, t);
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.js') && !f.startsWith('._') && !coreFiles.includes(f)) { if (check) drift.push(`${t}/${f}（多余）`); else fs.unlinkSync(path.join(dir, f)); }
}

// MCP 包也能单独绘制 NVKChem 图、调用 ChemDraw Skill、查 RDKit 立体化学；两个入口共用同一份桥接脚本。
for (const file of ['nvkchem.mjs', 'nvkchem_render.py', 'chemdraw.mjs', 'cdxml_check.py', 'stereo.mjs', 'stereo_check.py', 'research.mjs', 'research.py']) {
  write('mcp/' + file, read(path.join(root, 'skills/organic-chemistry-graph/scripts', file)));
}

// MCP 包与 skill 都单独分发，各自带一份与仓库根目录相同的许可文件。
for (const t of ['mcp', 'skills/organic-chemistry-graph']) {
  for (const file of ['LICENSE', 'LICENSE-CC-BY-SA-4.0.txt', 'LICENSING']) {
    if (fs.existsSync(path.join(root, file))) write(`${t}/${file}`, read(path.join(root, file)));
  }
}

// ───────── 专题目录 ─────────
const topics = [];
for (const id of fs.readdirSync(path.join(root, 'topics')).sort()) {
  const dir = path.join(root, 'topics', id);
  if (!fs.statSync(dir).isDirectory() || id.startsWith('.') || id.startsWith('_')) continue;
  const readme = fs.existsSync(path.join(dir, 'README.md')) ? read(path.join(dir, 'README.md')) : '';
  const title = (readme.match(/^#\s+(.+)$/m) || [, id])[1].trim();
  const para = readme.split(/\n\s*\n/).map(s => s.trim()).find(s => s && !s.startsWith('#') && !s.startsWith('|') && !s.startsWith('```') && !s.startsWith('>')) || '';
  const ver = {};
  for (const f of fs.readdirSync(dir).filter(f => /^verification.*\.json$/.test(f))) {
    try {
      const j = JSON.parse(read(path.join(dir, f)));
      const c = Array.isArray(j.checks) ? j.checks : [];
      ver[f] = { passed: c.filter(x => x.ok).length, total: c.length, ok: j.ok ?? c.every(x => x.ok) };
    } catch { ver[f] = { error: 'unreadable' }; }
  }
  const spec = fs.existsSync(path.join(dir, 'spec.json')) ? JSON.parse(read(path.join(dir, 'spec.json'))) : null;
  topics.push({
    id, title, summary: para.replace(/\s+/g, ' ').slice(0, 400),
    url: `${SITE}topics/${id}/`, source: `https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/tree/main/topics/${id}`,
    verification: ver, hasSpec: !!spec, readme,
    ...(fs.existsSync(path.join(dir, `${id}.cdxml`)) ? { cdxml: `${SITE}topics/${id}/${id}.cdxml` } : {}),
  });
}
const catalog = JSON.stringify({ site: SITE, generated: 'tools/sync.mjs', topics }, null, 2) + '\n';
write('mcp/catalog.json', catalog);
write('skills/organic-chemistry-graph/references/catalog.json', catalog);
const example = read(path.join(root, 'topics/fischer-esterification/spec.json'));
write('skills/organic-chemistry-graph/assets/fischer-esterification.json', example);
write('mcp/docs/example-spec.json', example);
write('mcp/docs/reaction-model.json', read(path.join(root, 'skills/organic-chemistry-graph/assets/reaction-model.json')));
for (const f of ['spec-format.md', 'conventions.md']) {
  const src = path.join(root, 'skills/organic-chemistry-graph/references', f);
  if (fs.existsSync(src)) write(`mcp/docs/${f}`, read(src));
}

if (check) {
  if (drift.length) { console.error('未同步：\n  ' + drift.join('\n  ') + '\n运行 node tools/sync.mjs'); process.exit(1); }
  console.log('core / catalog 已同步');
} else console.log(`已同步 ${coreFiles.length} 个 core 文件到 ${targets.length} 处；catalog 收录 ${topics.length} 个专题`);
