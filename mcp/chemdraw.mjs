// 与 ChemDraw Skill（仓库 chemdraw/ 目录）的桥：导出 CDXML 之后用它的 cdxml_toolkit 读回核对，
// 读取 .cdxml/.cdx/.mol/.sdf 里的结构，或在装有 ChemDraw 桌面版时渲染原生 PNG。
// 只有显式调用这些功能时才启动 Python；导出 CDXML 本身（core/cdxml.js）不需要 Python。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeSmiles } from './lib/index.js';

const checker = fileURLToPath(new URL('./cdxml_check.py', import.meta.url));
export const INSTALL_HINT = '请先安装 ChemDraw Skill 的运行环境：在仓库根目录运行 npm run chemdraw:install'
  + '（即 python3 chemdraw/scripts/install.py --runtime --apply；也可 node tools/install.mjs --with-chemdraw），'
  + '或用 OCG_CHEMDRAW_CDX 指向已装好的 chemdraw/skill/chemdraw/scripts/cdx.py。';

// cdx.py 的位置：环境变量 → 本仓库 chemdraw/ → 已安装的 skill
export function cdxScript() {
  if (process.env.OCG_CHEMDRAW_CDX) return process.env.OCG_CHEMDRAW_CDX;
  // 同一文件分别在 skills/organic-chemistry-graph/scripts/ 与 mcp/ 中独立分发。
  const root = new URL(import.meta.url.endsWith('/scripts/chemdraw.mjs') ? '../../../' : '../', import.meta.url);
  const candidates = [
    fileURLToPath(new URL('chemdraw/skill/chemdraw/scripts/cdx.py', root)),
    path.join(os.homedir(), '.claude/skills/chemdraw/scripts/cdx.py'),
    path.join(os.homedir(), '.agents/skills/chemdraw/scripts/cdx.py'),
  ];
  return candidates.find(p => existsSync(p)) || null;
}

const hostPython = () => process.env.OCG_CHEMDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');

function run(args, { input, timeout = 120000, deadline } = {}) {
  const script = cdxScript();
  if (!script) throw new Error('找不到 ChemDraw Skill 的 cdx.py。' + INSTALL_HINT);
  const limit = deadline == null ? timeout : Math.min(timeout, deadline - Date.now());
  if (limit <= 0) throw new Error('ChemDraw 工具包运行超时');
  const r = spawnSync(hostPython(), [script, ...args], {
    input, encoding: 'utf8', timeout: limit, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, windowsHide: true,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', CHEMDRAW_OFFLINE: process.env.CHEMDRAW_OFFLINE ?? '1' },
  });
  if (r.error?.code === 'ETIMEDOUT') throw new Error('ChemDraw 工具包运行超时');
  if (r.error) throw new Error(`无法运行 cdx.py（${r.error.message}）。${INSTALL_HINT}`);
  const text = (r.stdout || '').trim();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON 输出按失败处理 */ }
  if (!json) {
    const detail = (r.stderr || text || '').trim().split('\n').slice(-6).join('\n');
    throw new Error(`cdx.py ${args[0]} 失败（退出码 ${r.status}）：${detail}` + (/No module named|ModuleNotFoundError|install\.py|doctor/i.test(detail) ? '\n' + INSTALL_HINT : ''));
  }
  return json;
}

// 读出文件里每个结构的 SMILES / InChIKey / 分子式（cdx.py inspect）
export function inspectFile(file, opts = {}) {
  const res = run(['inspect', path.resolve(file)], opts);
  if (res.ok === false) throw new Error(res.error?.message || 'cdx.py inspect 失败');
  return res.result ?? res;
}

// 逐个比对导出文件中的结构与机理各帧物种（按 InChIKey，忽略原子映射号）
export function checkCDXML(file, expected, opts = {}) {
  const script = cdxScript();
  if (!script) throw new Error('找不到 ChemDraw Skill 的 cdx.py。' + INSTALL_HINT);
  // -I ignores PYTHONIOENCODING. Keep JSON paths and labels UTF-8 on Windows too.
  return run(['py', '-I', '-X', 'utf8', checker], { ...opts, input: JSON.stringify({ cdxml: path.resolve(file), expected }) });
}

// 需要本机装有 ChemDraw 桌面版：在 CDXML 旁生成 300 dpi 原生 PNG
export function renderNative(file, opts = {}) {
  return run(['render', path.resolve(file)], { timeout: 300000, ...opts });
}

// 机理规格 → 期望的物种清单（与 core/cdxml.js 写出 fragment 的顺序一致）
export function expectedSpecies(spec, frames) {
  const picked = frames?.length ? frames : spec.frames.map((_, i) => i + 1);
  return picked.flatMap(k => (spec.frames[k - 1].species || []).map(s => ({
    frame: k, id: s.id, smiles: typeof s === 'string' ? s : s.smiles ?? writeSmiles(s.mol),
  })));
}
