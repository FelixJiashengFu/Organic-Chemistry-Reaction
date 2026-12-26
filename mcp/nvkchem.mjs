// 可选的本地导出器。只有显式选择 NVKChem 的 CLI 或 stdio MCP 才会启动 Python。
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyze, scene, toMol } from './lib/index.js';
import { lonePairPoint } from './lib/svg.js';

const script = fileURLToPath(new URL('./nvkchem_render.py', import.meta.url));
const install = '请用 Python ≥ 3.10 安装 nvkchem==1.0.6，或用 OCG_NVKCHEM_PYTHON 指定该环境的解释器。';

export function nvkPython() {
  if (process.env.OCG_NVKCHEM_PYTHON) return process.env.OCG_NVKCHEM_PYTHON;
  const win = process.platform === 'win32';
  // 同一文件分别在 skills/organic-chemistry-graph/scripts/ 与 mcp/ 中独立分发。
  const root = new URL(import.meta.url.endsWith('/scripts/nvkchem.mjs') ? '../../../' : '../', import.meta.url);
  const venv = fileURLToPath(new URL('.venv/' + (win ? 'Scripts/python.exe' : 'bin/python'), root));
  if (existsSync(new URL('tools/sync.mjs', root)) && existsSync(venv)) return venv;
  return win ? 'python' : 'python3';
}

// 用同一批已排版的原子解析映射号 / 下标，不让第二个解析器重排芳香键、显式氢和物种。
function drawing(sc) {
  const { pluses, labels, halos, curves } = sc.geometry;
  const species = Object.values(sc.species);
  const atom = ref => {
    const { m, A } = sc.resolve(ref);
    return { molecule: 'm' + species.indexOf(m), kind: 'atom', index: A.i };
  };
  function anchor(ref, curve, isSource) {
    if (!Array.isArray(ref)) {
      const result = atom(ref);
      if (isSource && curve.kind !== 'single') {
        const { A } = sc.resolve(ref);
        const k = A.lpAngles.findIndex((_, i) => {
          const p = lonePairPoint(A, i);
          return p.x === curve.p0.x && p.y === curve.p0.y;
        });
        if (k >= 0) return { ...result, kind: 'lone_pair', lp_index: k };
      }
      return result;
    }
    const [a, b] = ref.map(sc.resolve);
    const idx = a.m === b.m ? a.m.bonds.findIndex(({ a: x, b: y }) =>
      (a.A.i === x && b.A.i === y) || (a.A.i === y && b.A.i === x)) : -1;
    if (idx >= 0) return { ...atom(ref[0]), kind: 'bond', index: idx };
    // NVKChem 要求锚点已存在，引用对端原子，曲线仍停在新键中点的各自一侧。
    if (!isSource && curve.kind === 'single') {
      const source = [curve.from].flat().map(r => sc.resolve(r).A);
      if (source.includes(a.A) !== source.includes(b.A)) return atom(source.includes(a.A) ? ref[1] : ref[0]);
    }
    throw new Error('NVKChem 无法锚定不存在的键：' + ref.join('–'));
  }
  return {
    pluses, labels, halos,
    molecules: species.map(m => ({
      atoms: m.atoms.map(({ x, y, el, charge, chargeAngle, h, hBox, isotope, isoBox, map, mapPoint, showLabel, lpAngles, lpR, radAngles, radR, chargeR }) =>
        ({ x, y, el, charge, chargeAngle, h, hBox, isotope, isoBox, map, mapPoint, showLabel, lpAngles, lpR, radAngles, radR, chargeR })),
      bonds: m.bonds.map(({ a, b, order }) => [a, b, order]),
    })),
    arrows: curves.map(g => ({
      source: anchor(g.from, g, true), target: anchor(g.to, g, false),
      kind: g.kind === 'single' ? 'fishhook' : 'full', curve: [g.p0, g.c, g.p2],
      half: g.half, transfer: g.transfer,
    })),
  };
}

function render(frames, deadline) {
  const input = JSON.stringify(frames.map(f => drawing(f.scene)));
  // MCP 的时限包含排版与核验。即使计算线程被终止，子进程也不能继续跑满 CLI 的 30 秒。
  const timeout = deadline == null ? 30000 : deadline - Date.now();
  if (timeout <= 0) throw new Error('NVKChem 绘图超时');
  const result = spawnSync(nvkPython(), ['-I', '-X', 'utf8', script], {
    input, encoding: 'utf8', timeout, killSignal: 'SIGKILL', maxBuffer: 32 * 1024 * 1024, windowsHide: true,
  });
  if (result.error?.code === 'ETIMEDOUT') throw new Error('NVKChem 绘图超时');
  if (result.error) throw new Error(`无法运行 NVKChem（${result.error.message}）。${install}`);
  if (result.status !== 0) {
    const detail = result.stderr.trim();
    throw new Error(`NVKChem 绘图失败：${detail}` + (result.status === 3 ? '。' + install : ''));
  }
  const output = JSON.parse(result.stdout);
  if (!Array.isArray(output) || output.length !== frames.length) throw new Error('NVKChem 返回的图与请求帧数不符');
  return output.map(({ svg, warning }, i) => {
    if (warning) {
      frames[i].nvkchemWarning = warning;
      frames[i].onWarning?.(warning);
      process.stderr.write(`NVKChem · ${frames[i].title}：${warning}\n`);
    }
    return svg;
  });
}

export function renderNVKMolecule(input, opts = {}, deadline) {
  const mol = input?.atoms?.[0]?.idx === 0 ? input : toMol(input);
  const analysis = analyze(mol);
  if (!analysis.ok) throw new Error(analysis.issues.filter(x => x.level === 'error').map(x => x.msg).join('；'));
  const sc = scene([{ id: 'm', mol }], [], { ...opts, bondLength: 38, includeScene: true });
  return render([{ scene: sc, title: analysis.display, onWarning: opts.onWarning }], deadline)[0];
}

export function renderNVKFrames(spec, report, indices = report.frames.map((_, i) => i), deadline) {
  if (!report.ok || report.frames.length !== spec.frames.length) throw new Error('NVKChem 需要通过核验的完整机理');
  const frames = indices.map(i => {
    const frame = report.frames[i];
    if (!frame?.scene) throw new Error('缺少已排版的帧，请用 verifyMechanism(spec, { includeScene: true })');
    return frame;
  });
  return render(frames, deadline);
}
