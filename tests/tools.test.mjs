// tools/ 与 ochem 命令行的回归测试：安装脚本（参数检查、bash / zsh / PowerShell 下的命令行）、同步脚本、playground 构建、CLI 输出、文档里的命令行与环境变量表。
// 每个用例都在临时目录里放一份仓库副本（目录名故意带 shell 元字符和中文），不碰真实的 HOME 与仓库文件。
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WIN = process.platform === 'win32';
const SKILL = 'organic-chemistry-graph';
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-tools-')));
after(() => fs.rmSync(base, { recursive: true, force: true }));
// Windows 文件名不能含 * ? " < > |
const WEIRD = WIN ? `R&D (新) $x 'q' ;!~#{}` : `R&D (新) $HOME \`id\` 'q' ;|*?[]{}!~#`;

const skip = n => n.startsWith('._') || n === '.DS_Store' || n === 'node_modules';
const lf = s => s.replace(/\r\n?/g, '\n');
let seq = 0;

function copyTree(a, b, keep = () => true) {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    if (skip(e.name)) continue;
    const p = path.join(a, e.name), q = path.join(b, e.name);
    if (e.isDirectory()) copyTree(p, q, keep); else if (keep(p)) fs.copyFileSync(p, q);
  }
}
function countFiles(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) n += e.isDirectory() ? countFiles(path.join(d, e.name)) : 1;
  return n;
}
function toCRLF(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) toCRLF(p);
    else if (/\.(m?js|json|md|html)$/.test(e.name)) fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/\r?\n/g, '\r\n'));
  }
}
const run = (cwd, script, args = [], env = process.env) =>
  spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8', maxBuffer: 1 << 28 });

// 仓库的最小副本：core、tools、MCP 入口、skill、各专题的 README / spec / verification，然后跑一次 sync。
// （别人正在改 core/ 时仓库本身可能暂时没同步；在副本里同步，测试只看工具本身。）
function makeRepo() {
  const dir = path.join(base, WEIRD, `repo-${++seq}`);
  copyTree(path.join(repo, 'core'), path.join(dir, 'core'), p => p.endsWith('.js'));
  copyTree(path.join(repo, 'tools'), path.join(dir, 'tools'), p => p.endsWith('.mjs'));
  copyTree(path.join(repo, 'skills'), path.join(dir, 'skills'));
  fs.mkdirSync(path.join(dir, 'mcp'), { recursive: true });
  fs.copyFileSync(path.join(repo, 'mcp/server.mjs'), path.join(dir, 'mcp/server.mjs'));
  for (const id of fs.readdirSync(path.join(repo, 'topics'))) {
    const t = path.join(repo, 'topics', id);
    if (skip(id) || !fs.statSync(t).isDirectory()) continue;
    fs.mkdirSync(path.join(dir, 'topics', id), { recursive: true });
    for (const f of fs.readdirSync(t)) if (!skip(f) && (f === 'README.md' || f === 'spec.json' || /^verification.*\.json$/.test(f))) fs.copyFileSync(path.join(t, f), path.join(dir, 'topics', id, f));
  }
  const r = run(dir, path.join(dir, 'tools/sync.mjs'));
  assert.equal(r.status, 0, r.stderr);
  return dir;
}
function fakeHome() {
  const h = path.join(base, `home-${++seq}`);
  fs.mkdirSync(h, { recursive: true });
  return h;
}
function install(dir, home, args, cwd = dir) {
  const env = { ...process.env, HOME: home, USERPROFILE: home };
  delete env.OCG_OUTPUT_DIR;
  return run(cwd, path.join(dir, 'tools/install.mjs'), args, env);
}
const link = (target, at) => { fs.mkdirSync(path.dirname(at), { recursive: true }); fs.symlinkSync(target, at, WIN ? 'junction' : 'dir'); };
const fakeSkill = (dir, name) => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\n---\n`); };

// commander（claude、codebuddy）的 `-e, --env <env...>`、`-H, --header <header...>` 与 yargs（gemini）的数组选项
// 会一直吃到下一个以 - 开头的词为止：名字或命令若紧跟在它们的值后面，就被当成另一个 KEY=value。
const VARIADIC = ['-e', '--env', '-H', '--header'];
function variadicProblem(argv) {
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--') return null;
    if (VARIADIC.includes(argv[i]) && argv[i + 2] != null && !argv[i + 2].startsWith('-')) return `${argv[i]} ${argv[i + 1]} 后面紧跟着位置参数 ${argv[i + 2]}`;
  }
  return null;
}
// 只用于文档里的示例命令：按空白切词，认得单引号 / 双引号。
function words(line) {
  const out = [];
  for (const m of line.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}
// 让真实的 shell 解析一行命令，返回它交给程序的 argv。
const shells = WIN ? [] : ['bash', 'zsh'].filter(s => spawnSync(s, ['-c', 'true']).status === 0);
function shellArgv(sh, line) {
  const stub = ['claude', 'gemini', 'codex', 'node'].map(f => `${f}() { printf '%s\\0' "$@"; }`).join('\n');
  const r = spawnSync(sh, ['-c', `${stub}\n${line}`], { encoding: 'utf8' });
  assert.equal(r.status, 0, `${sh} 解析失败：${line}\n${r.stderr}`);
  return r.stdout.split('\0').slice(0, -1);
}
// PowerShell：Windows 上 npm 全局安装的命令（claude、codex、gemini）是 cmd-shim 生成的 .ps1 包装脚本，核心就是
// `& node cli.js $args`。这里放同样形状的包装脚本，让真实的 pwsh 解析打印出来的命令行，记下最终交给程序的 argv。
const PWSH = ['pwsh', ...(WIN ? ['powershell'] : [])].find(c => spawnSync(c, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0']).status === 0);
function pwshArgv(lines) {
  const d = path.join(base, `ps-${++seq}`), bin = path.join(d, 'bin'), log = path.join(d, 'argv.jsonl');
  fs.mkdirSync(bin, { recursive: true });
  const rec = path.join(d, 'argv.cjs');
  fs.writeFileSync(rec, "require('fs').appendFileSync(process.env.ARGV_OUT, JSON.stringify(process.argv.slice(2)) + '\\n');\n");
  const psq = s => `'${s.replace(/'/g, "''")}'`;
  for (const f of ['claude', 'codex', 'gemini', 'node']) fs.writeFileSync(path.join(bin, f + '.ps1'), `& ${psq(process.execPath)} ${psq(rec)} $args\n`);
  const env = { ...process.env, ARGV_OUT: log };
  const pk = Object.keys(env).find(k => k.toUpperCase() === 'PATH') || 'PATH';
  env[pk] = bin + path.delimiter + (env[pk] || '');
  const r = spawnSync(PWSH, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', lines.join('\n')], { env, encoding: 'utf8' });
  assert.equal(r.status, 0, `${PWSH} 解析失败：\n${lines.join('\n')}\n${r.stderr}`);
  return fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l));
}

// ───────── install.mjs ─────────

test('install：目标经符号链接解析到源目录时不删不复制，源目录完好', () => {
  const dir = makeRepo(), home = fakeHome();
  const src = path.join(dir, 'skills', SKILL);
  const files = countFiles(src);
  link(path.join(dir, 'skills'), path.join(home, '.agents/skills'));          // 上级目录是链接：dest 就是 src
  link(src, path.join(home, '.claude/skills', SKILL));                       // skill 目录本身是链接
  for (const extra of [['--dry-run'], []]) {
    const r = install(dir, home, extra);
    assert.equal(r.status, 0, r.stderr);
    assert.equal((r.stdout.match(/跳过/g) || []).length, 2, r.stdout);
    assert.doesNotMatch(r.stdout, /✓|新装|替换/);
    assert.equal(countFiles(src), files, '源目录里的文件少了');
    assert.ok(fs.existsSync(path.join(src, 'SKILL.md')));
    assert.ok(fs.lstatSync(path.join(home, '.claude/skills', SKILL)).isSymbolicLink());
  }
});

test('install：目标落在源目录里面时拒绝（否则会无限递归复制）', () => {
  const dir = makeRepo(), home = fakeHome();
  const src = path.join(dir, 'skills', SKILL);
  const files = countFiles(src);
  link(path.join(src, 'assets'), path.join(home, '.claude/skills'));
  const r = install(dir, home, ['--target', 'claude']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /拒绝/);
  assert.equal(countFiles(src), files);
  assert.ok(!fs.existsSync(path.join(src, 'assets', SKILL)));
});

test('install --dry-run：如实报告新装 / 替换 / 跳过，且不改任何文件；真正运行与之一致', () => {
  const dir = makeRepo(), home = fakeHome();
  const foreign = path.join(home, '.claude/skills', SKILL);
  fakeSkill(foreign, 'someone-else');
  const old = path.join(home, '.agents/skills', SKILL);
  copyTree(path.join(dir, 'skills', SKILL), old);
  fs.writeFileSync(path.join(old, 'local-edit.txt'), '本地改动');
  fs.mkdirSync(path.join(home, '.gemini'));
  const fresh = path.join(home, '.gemini/skills', SKILL);
  const args = ['--target', 'claude,agents,gemini'];

  const d = install(dir, home, ['--dry-run', ...args]);
  assert.equal(d.status, 0, d.stderr);
  const line = dest => d.stdout.split('\n').find(l => l.includes(dest)) || '';
  assert.match(line(foreign), /跳过.*不是本 skill/);
  assert.match(line(old), /替换已有安装/);
  assert.match(line(fresh), /新装/);
  assert.ok(fs.existsSync(path.join(old, 'local-edit.txt')), 'dry-run 删了东西');
  assert.ok(!fs.existsSync(fresh), 'dry-run 建了目录');

  const r = install(dir, home, args);
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(path.join(foreign, 'SKILL.md'), 'utf8'), /someone-else/);
  assert.ok(!fs.existsSync(path.join(old, 'local-edit.txt')));
  assert.ok(fs.existsSync(path.join(old, 'SKILL.md')) && fs.existsSync(path.join(fresh, 'SKILL.md')));
  assert.deepEqual(fs.readdirSync(path.dirname(old)), [SKILL], '留下了临时目录');
});

test('install：复制中途失败时保留原有安装，不留空目录或临时目录', { skip: WIN || process.getuid?.() === 0 }, () => {
  const dir = makeRepo(), home = fakeHome();
  const old = path.join(home, '.claude/skills', SKILL);
  copyTree(path.join(dir, 'skills', SKILL), old);
  fs.writeFileSync(path.join(old, 'marker.txt'), '旧版');
  const locked = path.join(dir, 'skills', SKILL, 'assets', 'locked.bin');
  fs.writeFileSync(locked, 'x');
  fs.chmodSync(locked, 0o000);
  try {
    const r = install(dir, home, ['--target', 'claude']);
    assert.equal(r.status, 1);
    assert.match(r.stderr, /✗/);
    assert.ok(fs.existsSync(path.join(old, 'marker.txt')), '原有安装被删了');
    assert.deepEqual(fs.readdirSync(path.dirname(old)), [SKILL]);
  } finally { fs.chmodSync(locked, 0o644); }
});

test('install：引擎副本未同步时装 skill 会停下，--mcp-only 只警告并照常打印', () => {
  const dir = makeRepo(), home = fakeHome();
  fs.appendFileSync(path.join(dir, 'core/elements.js'), '\n// 改了 core 还没 sync\n');
  const r = install(dir, home, []);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /没有同步/);
  assert.ok(!fs.existsSync(path.join(home, '.claude/skills', SKILL)));
  const m = install(dir, home, ['--mcp-only']);
  assert.equal(m.status, 0, m.stderr);
  assert.match(m.stderr, /警告/);
  assert.match(m.stdout, /claude mcp add/);
});

test('install：--output-dir 相对路径与 ~ 都解析成绝对路径；JSON / TOML 配置可解析', () => {
  const dir = makeRepo(), home = fakeHome();
  const server = path.join(dir, 'mcp', 'server.mjs');
  for (const [arg, want] of [['out dir', path.join(dir, 'out dir')], ['~/ocg html', path.join(home, 'ocg html')]]) {
    const r = install(dir, home, ['--mcp-only', '--output-dir', arg]);
    assert.equal(r.status, 0, r.stderr);
    const vals = [...r.stdout.matchAll(/"?OCG_OUTPUT_DIR"?\s*[:=]\s*(".*")/g)].map(m => JSON.parse(m[1]));
    assert.equal(vals.length, 4, r.stdout);   // 三段 JSON + Codex 的 TOML
    for (const v of vals) assert.equal(v, want);
    const blocks = r.stdout.match(/^\{[\s\S]*?^\}$/gm);
    assert.equal(blocks.length, 3);
    for (const b of blocks) assert.equal(JSON.stringify(JSON.parse(b)).includes(JSON.stringify(server)), true);
  }
  const bad = install(dir, home, ['--mcp-only', '--output-dir']);
  assert.equal(bad.status, 1);
});

test('install：打印的 claude / gemini / codex / node 命令经真实 shell 解析后参数逐字不差', { skip: shells.length === 0 && '没有 POSIX shell' }, () => {
  const dir = makeRepo(), home = fakeHome();
  const outDir = path.join(dir, `out 'd' $x`);
  const r = install(dir, home, ['--mcp-only', '--shell', 'posix', '--output-dir', outDir]);
  assert.equal(r.status, 0, r.stderr);
  const server = path.join(dir, 'mcp', 'server.mjs'), env = `OCG_OUTPUT_DIR=${outDir}`;
  const want = {
    claude: ['mcp', 'add', '--scope', 'user', SKILL, '--env', env, '--', 'node', server],
    gemini: ['mcp', 'add', '--scope', 'user', SKILL, 'node', server, '--env', env],
    codex: ['mcp', 'add', SKILL, '--env', env, '--', 'node', server],
    node: [server, '--http', '--port', '8848'],
  };
  const lines = r.stdout.split('\n');
  for (const [prog, argv] of Object.entries(want)) {
    const l = lines.find(x => x.startsWith(prog + ' '));
    assert.ok(l, `没有打印 ${prog} 命令`);
    for (const sh of shells) assert.deepEqual(shellArgv(sh, l), argv, `${sh}：${l}`);
    assert.equal(variadicProblem(argv), null);
  }
});

test('install：参数有错时只报错退出（先于同步检查和任何安装），HOME 里什么都不建', () => {
  const dir = makeRepo(), home = fakeHome();
  const bad = [
    [['--target', 'claude', '--output-dir'], /--output-dir 后面要写一个值/],   // 旧版先装好 skill 才发现缺值
    [['--output-dir', '--target', 'claude'], /--output-dir 后面要写一个值/],
    [['--output-dir', ''], /--output-dir 的值不能为空/],
    [['--output-dir='], /--output-dir 的值不能为空/],
    [['--dryrun'], /未知选项 --dryrun/],                                       // 拼错的 --dry-run 不能变成真安装
    [['--dry-run=yes'], /--dry-run 不带值/],
    [['claude'], /多余的参数 claude/],
    [['--target', ' , '], /至少一个平台/],
    [['--target', 'claude,nope'], /未知平台 nope/],
    [['--all', '--target', 'claude'], /只能用一个/],
    [['--target', 'claude', '--target', 'agents'], /--target 写了两次/],
    [['--dry-run', '--dry-run'], /--dry-run 写了两次/],
    [['--shell', 'fish'], /--shell 只能是/],
    [['--shell', 'constructor'], /--shell 只能是/],
    [['--mcp-only', '--shell'], /--shell 后面要写一个值/],
  ];
  for (const [args, msg] of bad) {
    const r = install(dir, home, args);
    assert.equal(r.status, 1, `${args.join(' ')}：${r.stdout}`);
    assert.match(r.stderr, msg, args.join(' '));
    assert.match(r.stderr, /--help/);
    assert.equal(r.stdout, '', `${args.join(' ')} 不该有任何输出：${r.stdout}`);
    assert.deepEqual(fs.readdirSync(home), [], `${args.join(' ')} 在 HOME 里建了东西`);
  }
  // 引擎副本没同步时，参数错误仍然先报（而不是先报同步问题）
  fs.appendFileSync(path.join(dir, 'core/elements.js'), '\n// 改了 core 还没 sync\n');
  const r = install(dir, home, ['--target', 'claude', '--output-dir']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /后面要写一个值/);
  assert.doesNotMatch(r.stderr, /没有同步/);
  // --help：只打印用法
  const h = install(dir, home, ['--help']);
  assert.equal(h.status, 0, h.stderr);
  assert.match(h.stdout, /用法：node tools\/install\.mjs/);
  for (const k of ['--all', '--target', '--dry-run', '--mcp-only', '--output-dir', '--shell']) assert.ok(h.stdout.includes(k), k);
  assert.deepEqual(fs.readdirSync(home), []);
});

test('install：--output-dir=值 的写法与分开写等价', () => {
  const dir = makeRepo(), home = fakeHome();
  const r = install(dir, home, ['--mcp-only', '--output-dir=out dir']);
  assert.equal(r.status, 0, r.stderr);
  const vals = [...r.stdout.matchAll(/"?OCG_OUTPUT_DIR"?\s*[:=]\s*(".*")/g)].map(m => JSON.parse(m[1]));
  assert.equal(vals.length, 4, r.stdout);
  for (const v of vals) assert.equal(v, path.join(dir, 'out dir'));
});

test("install --shell powershell：-- 写成 '--'（npm 的 .ps1 包装会吞掉裸 --），经真实 PowerShell 解析后参数逐字不差", () => {
  const dir = makeRepo(), home = fakeHome();
  const outDir = path.join(dir, `out 'd' \u2019s $x @(1)`);   // 含 PowerShell 也当单引号用的弯引号 ’
  const server = path.join(dir, 'mcp', 'server.mjs'), env = `OCG_OUTPUT_DIR=${outDir}`;
  const get = args => {
    const r = install(dir, home, ['--mcp-only', '--output-dir', outDir, ...args]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.split('\n');
    return prog => lines.find(x => x.startsWith(prog + ' ')) || assert.fail(`没有打印 ${prog} 命令`);
  };
  const ps = get(['--shell', 'powershell']), sh = get(['--shell', 'posix']);
  for (const prog of ['claude', 'codex']) {
    assert.match(ps(prog), / '--' node '/, ps(prog));
    assert.match(sh(prog), / -- node '/, sh(prog));
  }
  if (!PWSH) return;   // 没装 PowerShell 时只查文本
  const want = {
    claude: ['mcp', 'add', '--scope', 'user', SKILL, '--env', env, '--', 'node', server],
    gemini: ['mcp', 'add', '--scope', 'user', SKILL, 'node', server, '--env', env],
    codex: ['mcp', 'add', SKILL, '--env', env, '--', 'node', server],
    node: [server, '--http', '--port', '8848'],
  };
  const got = pwshArgv(Object.keys(want).map(ps));
  assert.deepEqual(got, Object.values(want));
});

// ───────── sync.mjs / build-playground.mjs ─────────

test('sync：CRLF 检出（Git for Windows 默认）下 --check 通过，生成的 catalog 与 LF 时逐字相同', () => {
  const dir = makeRepo();
  const catalog = path.join(dir, 'mcp/catalog.json');
  const before = fs.readFileSync(catalog, 'utf8');
  toCRLF(dir);
  let r = run(dir, path.join(dir, 'tools/sync.mjs'), ['--check']);
  assert.equal(r.status, 0, r.stderr);
  fs.rmSync(catalog);
  r = run(dir, path.join(dir, 'tools/sync.mjs'));
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(catalog, 'utf8'), before, '从 CRLF 的 README 生成的 catalog 不一样');
  for (const t of JSON.parse(before).topics) assert.ok(!t.readme.includes('\r'), t.id);
  // 真有改动时仍然查得出来
  fs.appendFileSync(path.join(dir, 'core/elements.js'), '// 新改动\r\n');
  r = run(dir, path.join(dir, 'tools/sync.mjs'), ['--check']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /elements\.js/);
});

// 工作台构建还需要离线模型与双语类别表。
function pgCopy(name) {
  const d = path.join(base, WEIRD, name);
  copyTree(path.join(repo, 'core'), path.join(d, 'core'), p => p.endsWith('.js'));
  copyTree(path.join(repo, 'tools'), path.join(d, 'tools'), p => p.endsWith('build-playground.mjs'));
  for (const rel of ['app/reaction-labels.json', 'app/mapping-inspector.js', 'app/mapping-inspector.css',
    'skills/organic-chemistry-graph/assets/reaction-model.json']) {
    fs.mkdirSync(path.dirname(path.join(d, rel)), { recursive: true });
    fs.copyFileSync(path.join(repo, rel), path.join(d, rel));
  }
  return d;
}

test('build-playground：CRLF 的 core/ 也能内联，输出与 LF 时逐字相同', () => {
  const a = pgCopy(`pg-lf-${++seq}`), b = pgCopy(`pg-crlf-${seq}`);
  toCRLF(b);
  for (const d of [a, b]) { const r = run(d, path.join(d, 'tools/build-playground.mjs')); assert.equal(r.status, 0, r.stderr); }
  const ha = fs.readFileSync(path.join(a, 'playground/index.html'), 'utf8');
  assert.equal(fs.readFileSync(path.join(b, 'playground/index.html'), 'utf8'), ha);
  assert.ok(!ha.includes('\r'));
  const script = ha.slice(ha.indexOf('<script>'), ha.indexOf('</script>'));
  assert.doesNotMatch(script, /^\s*(import|export)\b/m);
  assert.match(script, /function renderMolecule\b/);
});

test('build-playground：标签写“不饱和度”（不再写“环 + π”），notes 逐条显示，画法相关的环 + π 不同时另列', async () => {
  const d = pgCopy(`pg-vm-${++seq}`);
  const b = run(d, path.join(d, 'tools/build-playground.mjs'));
  assert.equal(b.status, 0, b.stderr);
  const html = fs.readFileSync(path.join(d, 'playground/index.html'), 'utf8');
  assert.doesNotMatch(html, /不饱和度（环 \+ π）/);
  const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
  const { analyze } = await import(pathToFileURL(path.join(d, 'core/index.js')).href);
  const esc = x => String(x).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  let withNotes = 0, differs = 0;
  // 页面脚本放进 vm，用最小的假 DOM 跑一遍：地址栏 #SMILES 决定首次计算的分子
  for (const smi of ['CS(C)=O', 'C[S+](C)[O-]', '[13CH4]', 'C[C+](C)C', 'F[P-](F)(F)(F)(F)F', 'COc1ccccc1C(=O)O']) {
    const els = {};
    const el = id => els[id] || (els[id] = { value: id === 'rx' ? 'CC>>CC' : '', checked: id === 'lp', innerHTML: '', appendChild() {}, addEventListener() {} });
    vm.runInNewContext(script, { document: { getElementById: el, createElement: () => ({}) }, location: { hash: '#' + encodeURIComponent(smi) }, history: { replaceState() {} }, console });
    const a = analyze(smi);
    assert.match(els.fig.innerHTML, /<svg/, smi);
    assert.ok(els.kv.innerHTML.includes(`<b>不饱和度</b><span>${esc(a.unsaturation)}</span>`), `${smi}：${els.kv.innerHTML}`);
    const shown = els.kv.innerHTML.includes('<b>环 + π 键（按此画法）</b>');
    assert.equal(shown, typeof a.ringsPlusPi === 'number' && a.ringsPlusPi !== a.unsaturation, smi);
    if (shown) { differs++; assert.ok(els.kv.innerHTML.includes(`<b>环 + π 键（按此画法）</b><span>${esc(a.ringsPlusPi)}</span>`), smi); }
    const notes = a.notes || [];
    assert.equal((els.nt.innerHTML.match(/<li /g) || []).length, notes.length, smi);
    for (const n of notes) assert.ok(els.nt.innerHTML.includes(esc(n)), `${smi}：缺少说明 ${n}`);
    if (notes.length) withNotes++;
  }
  assert.ok(withNotes > 0, '没有一个例子带 notes，测不到显示');
  assert.ok(differs > 0, '没有一个例子的环 + π 与不饱和度不同');
});

// ───────── ochem 命令行 ─────────

test('ochem page：几百条错误的失败报告经管道也完整输出（不被 process.exit 截断）', () => {
  const dir = makeRepo();
  const frames = Array.from({ length: 600 }, (_, i) => ({ title: 'f' + i, species: [{ id: 'a', smiles: 'C(C)(C)(C)(C)C' }, { id: 'b', smiles: '[NH4]' }] }));
  const spec = path.join(base, `big-${++seq}.json`);
  fs.writeFileSync(spec, JSON.stringify({ id: 'big', title: 'big', frames }));
  const r = run(base, path.join(dir, 'skills', SKILL, 'scripts/ochem.mjs'), ['page', spec]);
  assert.equal(r.status, 2);
  assert.ok(r.stdout.length > 65536, `只有 ${r.stdout.length} 字节`);
  const j = JSON.parse(r.stdout);
  assert.equal(j.ok, false);
  assert.ok(j.errors.length >= 600);
});

test('ochem render / verify -o：自动建上级目录，报告的字节数与文件一致', () => {
  const dir = makeRepo();
  const ochem = path.join(dir, 'skills', SKILL, 'scripts/ochem.mjs');
  const o = path.join(base, `out-${++seq}`, '新 目录', 'a.svg');
  let r = run(base, ochem, ['render', 'CCO', '-o', o]);
  assert.equal(r.status, 0, r.stderr);
  let j = JSON.parse(r.stdout);
  assert.equal(j.written, o);
  assert.equal(j.bytes, fs.statSync(o).size);
  assert.match(fs.readFileSync(o, 'utf8'), /^<\?xml/);
  const rep = path.join(base, `out-${seq}`, 'deep', 'er', 'report.json');
  r = run(base, ochem, ['verify', path.join(dir, 'topics/fischer-esterification/spec.json'), '-o', rep]);
  assert.equal(r.status, 0, r.stderr);
  j = JSON.parse(r.stdout);
  assert.equal(j.bytes, fs.statSync(rep).size);
  assert.equal(JSON.parse(fs.readFileSync(rep, 'utf8')).summary.errors, 0);
  r = run(base, ochem, ['render', 'CCO', '-o']);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /-o 后面要写一个值/);
});

test('ochem --help：check 的写法照着写就能通过', () => {
  const dir = makeRepo();
  const ochem = path.join(dir, 'skills', SKILL, 'scripts/ochem.mjs');
  const help = run(base, ochem, ['--help']).stdout;
  const line = help.split('\n').find(l => l.includes('ochem check'));
  const forms = [...line.matchAll(/"([^"]+)"/g)].map(m => m[1]);
  assert.deepEqual(forms, ['反应物>>产物', '反应物>试剂>产物']);
  const fill = f => f.replace('反应物', 'CC(=O)O.OCC').replace('试剂', '[H+]').replace('产物', 'CC(=O)OCC.O');
  for (const f of forms) {
    const r = run(base, ochem, ['check', fill(f)]);
    assert.equal(r.status, 0, `${fill(f)}：${r.stderr}`);
    assert.equal(JSON.parse(r.stdout).balanced, true);
  }
  // 帮助里的例子本身也要能跑通
  const example = help.match(/例：ochem check "([^"]+)"/)[1];
  assert.equal(run(base, ochem, ['check', example]).status, 0);
});

test('ochem groups / compare：输出完整化学信息学描述符与结构对比 JSON', () => {
  const dir = makeRepo();
  const ochem = path.join(dir, 'skills', SKILL, 'scripts/ochem.mjs');
  for (const cmd of ['groups', 'describe']) {
    const r = run(base, ochem, [cmd, 'CC(=O)Oc1ccccc1C(=O)O']);
    assert.equal(r.status, 0, r.stderr);
    const j = JSON.parse(r.stdout);
    assert.equal(j.tpsa, 63.6);
    assert.ok(j.functionalGroups.some(g => g.id === 'carboxylic_acid'));
    assert.ok(j.functionalGroups.some(g => g.id === 'ester'));
  }
  const cmp = run(base, ochem, ['compare', 'CCO', 'COC']);
  assert.equal(cmp.status, 0, cmp.stderr);
  const cj = JSON.parse(cmp.stdout);
  assert.equal(cj.relationship, '构造异构体（同分异构）');
  assert.equal(cj.sameFormula, true);
});

// ───────── 文档、配置 ─────────

test('文档里的 claude / gemini / codebuddy mcp add 命令：名字不会被变长选项吞掉', () => {
  const docs = ['docs/platforms.md', 'README.md', 'mcp/README.md', `skills/${SKILL}/SKILL.md`];
  let n = 0;
  for (const f of docs) {
    const text = fs.readFileSync(path.join(repo, f), 'utf8');
    const cmds = [...text.matchAll(/(?:^|`)((?:claude|gemini|codex|codebuddy) mcp add [^`\n]+)/gm)].map(m => m[1].replace(/\s+#.*$/, ''));
    for (const c of cmds) { n++; assert.equal(variadicProblem(words(c).slice(1)), null, `${f}：${c}`); }
  }
  assert.ok(n >= 4, `只找到 ${n} 条命令`);
});

test('package.json 的 npm test 包含 tests/ 下所有测试文件', () => {
  const script = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).scripts.test;
  for (const f of fs.readdirSync(path.join(repo, 'tests')).filter(f => f.endsWith('.test.mjs') && !skip(f))) assert.ok(script.includes(`tests/${f}`), f);
  assert.match(script, /^node tools\/sync\.mjs --check && node --test /);
});

test('.gitattributes 把源文件固定为 LF', () => {
  const g = spawnSync('git', ['check-attr', 'eol', '--', 'core/index.js', 'tools/sync.mjs', 'mcp/catalog.json', 'README.md', 'index.html'], { cwd: repo, encoding: 'utf8' });
  if (g.status !== 0) {
    const text = fs.readFileSync(path.join(repo, '.gitattributes'), 'utf8');
    for (const ext of ['js', 'mjs', 'json', 'md', 'html']) assert.match(text, new RegExp(`^\\*\\.${ext}\\s+text eol=lf$`, 'm'));
    return;
  }
  const lines = g.stdout.trim().split('\n');
  assert.equal(lines.length, 5);
  for (const l of lines) assert.match(l, /: eol: lf$/, l);
});

test('MCP 服务器读取的每个 OCG_* 环境变量，docs/platforms.md 与 mcp/README.md 的变量表里都有', () => {
  const src = fs.readFileSync(path.join(repo, 'mcp/server.mjs'), 'utf8');
  const vars = [...new Set([...src.matchAll(/\bOCG_[A-Z][A-Z0-9_]*\b/g)].map(m => m[0]))].sort();
  assert.ok(vars.length >= 5, vars.join(', '));
  for (const f of ['docs/platforms.md', 'mcp/README.md']) {
    const rows = fs.readFileSync(path.join(repo, f), 'utf8').split('\n').filter(l => /^\| `OCG_/.test(l)).map(l => l.match(/^\| `(OCG_[A-Z0-9_]+)`/)[1]);
    for (const v of vars) assert.ok(rows.includes(v), `${f} 的变量表里没有 ${v}`);
  }
});

test('Fischer 示例的 summary 与规格里的弯箭头数一致', () => {
  const spec = JSON.parse(fs.readFileSync(path.join(repo, 'topics/fischer-esterification/spec.json'), 'utf8'));
  const arrows = spec.frames.reduce((n, f) => n + (f.arrows || []).length, 0);
  const steps = spec.frames.filter(f => (f.arrows || []).length).length;
  assert.equal(arrows, 12);
  assert.ok(spec.summary.includes(`共 ${arrows} 根`), spec.summary);
  assert.ok(spec.summary.includes(`${steps} 步`), spec.summary);
  assert.doesNotMatch(spec.summary, new RegExp(`(^|[^0-9])${steps} 根`));
});
