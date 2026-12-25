// 可选的立体化学护栏。只有 ochem stereo 与 MCP 的 check_stereochemistry 会启动 Python。
// OCG 的电子账只读连接方式，看不见 SMILES 里的 @ / @@ 与 / \；这一层把构型交给 RDKit 判。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./stereo_check.py', import.meta.url));
const install = '请用 Python ≥ 3.10 安装 rdkit（pip install rdkit 或 pip install "organic-chemistry-reaction[rdkit]"），或用 OCG_RDKIT_PYTHON 指定该环境的解释器。';

export const EXPECTATIONS = ['inversion', 'retention', 'racemize', 'any'];
export const INSTALL_HINT = install;

export function rdkitPython() {
  if (process.env.OCG_RDKIT_PYTHON) return process.env.OCG_RDKIT_PYTHON;
  const win = process.platform === 'win32';
  // 同一文件分别在 skills/organic-chemistry-graph/scripts/ 与 mcp/ 中独立分发。
  const root = new URL(import.meta.url.endsWith('/scripts/stereo.mjs') ? '../../../' : '../', import.meta.url);
  const venv = fileURLToPath(new URL('.venv/' + (win ? 'Scripts/python.exe' : 'bin/python'), root));
  if (existsSync(new URL('tools/sync.mjs', root)) && existsSync(venv)) return venv;
  return win ? 'python' : 'python3';
}

/**
 * 按原子映射号比对反应两侧的构型。
 * @param {string} reaction 反应 SMILES，"反应物>>产物" 或 "反应物>试剂>产物"，立体中心要带映射号
 * @param {'inversion'|'retention'|'racemize'|'any'} expect 对参与成键/断键的中心的预期
 * @param {number} [deadline] 绝对时限（Date.now() 口径）
 */
export function checkStereochemistry(reaction, expect = 'any', deadline) {
  if (typeof reaction !== 'string' || !reaction.trim()) throw new Error('stereo 需要反应 SMILES');
  if (!EXPECTATIONS.includes(expect)) throw new Error('expect 只能是 ' + EXPECTATIONS.join(' / '));
  // 时限包含子进程启动。CLI 下给 120 秒：从外接盘或在很忙的机器上第一次载入 RDKit 就可能超过 30 秒
  const timeout = deadline == null ? 120000 : deadline - Date.now();
  if (timeout <= 0) throw new Error('立体化学检查超时');
  const result = spawnSync(rdkitPython(), ['-I', '-X', 'utf8', script], {
    input: JSON.stringify({ reaction, expect }),
    encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 8 * 1024 * 1024, windowsHide: true,
  });
  if (result.error?.code === 'ETIMEDOUT') throw new Error('立体化学检查超时');
  if (result.error) throw new Error(`无法运行 RDKit（${result.error.message}）。${install}`);
  if (result.status !== 0) {
    const detail = result.stderr.trim();
    throw new Error(`立体化学检查失败：${detail}` + (result.status === 3 ? '。' + install : ''));
  }
  let parsed;
  try { parsed = JSON.parse(result.stdout); }
  catch { throw new Error('立体化学检查返回的不是 JSON：' + result.stdout.slice(0, 200)); }
  if (!parsed || typeof parsed !== 'object' || !parsed.summary) throw new Error('立体化学检查返回的结果不完整');
  return parsed;
}

/** RDKit 在不在：不抛错，给 { available, version, hint }，供 MCP 的工具说明与诊断用。 */
export function rdkitStatus() {
  const result = spawnSync(rdkitPython(), ['-I', '-c', 'import rdkit;print(rdkit.__version__)'], {
    encoding: 'utf8', timeout: 20000, windowsHide: true,
  });
  if (result.error || result.status !== 0) return { available: false, version: null, hint: install };
  return { available: true, version: result.stdout.trim(), hint: null };
}
