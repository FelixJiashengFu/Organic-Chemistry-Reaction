#!/usr/bin/env node
// Organic Chemistry Graph 命令行：分析分子、画结构式、查反应守恒、核验机理、生成单文件机理页。
// 默认零依赖；Node ≥ 18 或 Deno（deno run -A ochem.mjs …）。--nvkchem 另需 Python 与 NVKChem；
// cdxml --check、read、chemdraw 调用仓库 chemdraw/ 里的 ChemDraw Skill（需其 Python 运行环境）。
//
// 退出码一律用 process.exitCode 设置、不调用 process.exit()：macOS 上 stdout 接管道时是异步写，
// 写完立刻 exit 会把超过管道缓冲（64 KiB）的输出截断，智能体拿到的 JSON 就解析不了。
import fs from 'node:fs';
import path from 'node:path';
import { analyze, renderMolecule, standaloneSVG, checkReaction, verifyMechanism, buildPage, externalResources, descriptors, compareMolecules, mechanismToCDXML, moleculeToCDXML, VERSION } from './lib/index.js';

const HELP = `ochem ${VERSION} — Organic Chemistry Graph

用法:
  ochem analyze <SMILES>                     分子式、分子量、不饱和度、逐原子电子账
  ochem groups  <SMILES>                     官能团、Ertl TPSA、Lipinski、杂化、IR 与 pKa 参考
  ochem compare <SMILES_A> <SMILES_B>        Morgan 指纹 Tanimoto 相似度与结构对比
  ochem render  <SMILES> [-o a.svg] [--hl 1:purple,4:teal] [--maps] [--no-lp] [--nvkchem]
  ochem check   <反应 SMILES>                元素 / 电荷 / 电子 / 映射号守恒；写成 "反应物>>产物" 或 "反应物>试剂>产物"
                                             例：ochem check "CC(=O)O.OCC>>CC(=O)OCC.O"
  ochem classify <反应 SMILES> [--model 文件]  离线反应分类、近邻和拒判原因
  ochem research <反应 SMILES> [--expect inversion|retention|racemize|any] [选项]
  ochem research --input <批量.json|批量.jsonl|反应.rsk> [选项]
  ochem research --spec <机理.json> [选项]     核验机理后分析总反应
  ochem research --verify <结果.zip>           离线校验工作流包
    选项：--map 用 Chython 补全无编号反应，--nmr 预测含碳产物的 ¹H/¹³C 位移
          -o 新文件.zip 打包结果，--reshiki 同时导出可编辑的 .rsk 反应图
    依赖：pip install "organic-chemistry-reaction[mapping,reshiki]"，基础分析只需要 [rdkit]
  ochem stereo  <反应 SMILES> [--expect inversion|retention|racemize|any]
                                             按映射号比对两侧构型：参与反应的中心是否按预期翻转 / 保持，
                                             旁观的中心有没有悄悄变，顺反双键的 E/Z 有没有动。需要 Python 与 rdkit
                                             例：ochem stereo "C[C@@H:1](Br)CC.[OH-]>>C[C@H:1](O)CC.[Br-]" --expect inversion
  ochem verify  <spec.json> [-o report.json] 逐帧核验机理规格
  ochem frame   <spec.json> --frame N [-o step.svg] [--nvkchem]  核验整条机理并导出第 N 帧（从 1 开始）
  ochem page    <spec.json> [-o out.html] [--home URL] [--nvkchem | --force]  生成单文件离线机理页
  ochem cdxml   <spec.json | SMILES> [-o out.cdxml] [--frame 1,3] [--no-lp] [--check]
                                             导出 ChemDraw 可编辑的 CDXML（弯箭头、孤对、⊕/⊖、追踪圈原位保留）；
                                             --check 用 ChemDraw Skill 把每个结构读回，按 InChIKey 与规格比对
  ochem read    <file.cdxml|.cdx|.mol|.sdf|.docx|.pptx>  读出文件里每个结构的 SMILES，并逐个做电子账核对
  ochem chemdraw <cdx.py 的参数…>            直接调用合并进来的 ChemDraw Skill，如 ochem chemdraw doctor --text

  --nvkchem 使用 NVKChem 绘制 SVG，page 会内嵌两套可切换的图。需要 Python ≥ 3.10 与 nvkchem==1.0.6。
  stereo 需要 Python ≥ 3.10 与 rdkit（pip install "organic-chemistry-reaction[rdkit]"）；check 不看构型，stereo 才看。
  核验失败时 frame 和 page 不输出文件。仅原生 page 支持 --force 强制输出。

  未给 -o 时：page 写到 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.html；-o 的上级目录不存在时自动创建。
  cdxml 的规格未给 -o 时写到 $OCG_OUTPUT_DIR（或当前目录）/<spec.id>.cdxml；SMILES 未给 -o 时输出 CDXML 文本。
  所有命令输出 JSON（render、frame 不带 -o 时输出 SVG 文本）。
  退出码：0 成功；1 用法或输入错误；2 核验未通过 / 反应不守恒。`;

class UsageError extends Error {}

const argv = process.argv.slice(2);
const cmd = argv[0];
const has = (name) => argv.includes(name);
const nvk = has('--nvkchem');
// 取选项的值；选项写了但后面没有值（或紧跟另一个选项）时报错，而不是把 true 当成路径。
const flag = (name) => {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const v = argv[i + 1];
  if (v == null || (v.startsWith('-') && v.length > 1)) throw new UsageError(`${name} 后面要写一个值`);
  return v;
};
const out = (o) => process.stdout.write(typeof o === 'string' ? o + '\n' : JSON.stringify(o, null, 2) + '\n');
const readSpec = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const hl = (s) => (s ? Object.fromEntries(String(s).split(',').map(x => x.split(':')).map(([k, v]) => [+k, v || 'purple'])) : undefined);
const need = (arg, what) => { if (arg == null || arg === '') throw new UsageError(`${cmd} 需要 ${what}`); return arg; };
// 写文件前先建好上级目录（与 page 的行为一致），返回绝对路径与实际写入的字节数。
function writeOut(p, content) {
  const abs = path.resolve(p);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  return { written: abs, bytes: Buffer.byteLength(content) };
}

function outputSVG(svg) {
  const o = flag('-o');
  if (o) out(writeOut(o, nvk ? svg : standaloneSVG(svg))); else out(svg);
  return 0;
}

function checkDrawingOptions() {
  const options = {
    render: ['--hl', '--maps', '--no-lp'],
    frame: ['--frame'],
    page: ['--force', '--home'],
    cdxml: ['--frame', '--no-lp', '--check'],
  };
  if (!Object.hasOwn(options, cmd)) {
    if (nvk || has('--frame')) throw new UsageError(`${cmd} 不支持 ${nvk ? '--nvkchem' : '--frame'}`);
    return;
  }
  if (nvk && has('--force')) throw new UsageError('--nvkchem 不能与 --force 同时使用');
  const allowed = new Set(['-o', '--nvkchem', ...options[cmd]]);
  if (cmd === 'cdxml' && nvk) throw new UsageError('cdxml 不支持 --nvkchem');
  if (argv[1]?.startsWith('--') || argv[1] === '-o') throw new UsageError(`${cmd} 需要先写${cmd === 'render' ? ' SMILES' : cmd === 'cdxml' ? ' spec.json 路径或 SMILES' : ' spec.json 路径'}`);
  for (let i = 2; i < argv.length; i++) {
    const name = argv[i];
    if (!allowed.delete(name)) throw new UsageError(`${cmd} 的参数无效或重复：${name}`);
    if (['-o', '--hl', '--frame', '--home'].includes(name)) { flag(name); i++; }
  }
}

async function main() {
  if (!cmd || cmd === '-h' || cmd === '--help') { out(HELP); return 0; }
  if (cmd === '--version') { out(VERSION); return 0; }
  if (cmd === 'classify' || cmd === 'research') {
    const { runWorkflow } = await import('./workflow.mjs');
    const result = runWorkflow(cmd, argv.slice(1));
    out(result);
    return result.ok === false || result.reason === 'unbalanced' ? 2 : 0;
  }
  if (cmd === 'chemdraw') {
    // 原样转给 cdx.py，输出与退出码也原样返回
    const { cdxScript, INSTALL_HINT } = await import('./chemdraw.mjs');
    const script = cdxScript();
    if (!script) throw new Error('找不到 ChemDraw Skill 的 cdx.py。' + INSTALL_HINT);
    const { spawnSync } = await import('node:child_process');
    const r = spawnSync(process.env.OCG_CHEMDRAW_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), [script, ...argv.slice(1)], { stdio: 'inherit' });
    if (r.error) throw new Error(`无法运行 cdx.py（${r.error.message}）。${INSTALL_HINT}`);
    return r.status ?? 1;
  }
  checkDrawingOptions();
  const backend = nvk ? await import('./nvkchem.mjs') : null;
  const arg = argv[1];
  if (cmd === 'analyze') { out(analyze(need(arg, 'SMILES'))); return 0; }
  if (cmd === 'groups' || cmd === 'describe') { out(descriptors(need(arg, 'SMILES'))); return 0; }
  if (cmd === 'compare') { out(compareMolecules(need(arg, '第一个 SMILES'), need(argv[2], '第二个 SMILES'))); return 0; }
  if (cmd === 'render') {
    const render = nvk ? backend.renderNVKMolecule : renderMolecule;
    return outputSVG(render(need(arg, 'SMILES'), { highlight: hl(flag('--hl')), showMaps: has('--maps'), lonePairs: has('--no-lp') ? false : undefined }));
  }
  if (cmd === 'check') { const r = checkReaction(need(arg, '反应 SMILES')); out(r); return r.balanced ? 0 : 2; }
  if (cmd === 'stereo') {
    const reaction = need(arg, '反应 SMILES');
    const { checkStereochemistry, EXPECTATIONS } = await import('./stereo.mjs');
    const allowed = new Set(['--expect']);
    for (let i = 2; i < argv.length; i++) {
      if (!allowed.delete(argv[i])) throw new UsageError(`stereo 的参数无效或重复：${argv[i]}`);
      flag(argv[i]); i++;
    }
    const expect = flag('--expect') || 'any';
    if (!EXPECTATIONS.includes(expect)) throw new UsageError('--expect 只能是 ' + EXPECTATIONS.join(' / '));
    // 守恒先于构型：映射号对不上时构型也无从比起，先把 check 的结论一起给出来
    const balance = checkReaction(reaction);
    const r = checkStereochemistry(reaction, expect);
    out({ ...r, balance: { balanced: balance.balanced, issues: balance.issues } });
    return r.ok && balance.balanced ? 0 : 2;
  }
  if (cmd === 'verify') {
    const r = verifyMechanism(readSpec(need(arg, 'spec.json 路径')));
    const slim = { ok: r.ok, summary: r.summary, coverage: r.coverage, checks: r.checks, frames: r.frames.map(f => ({ title: f.title, species: f.species.map(s => ({ id: s.id, display: s.display })), error: f.error })) };
    const o = flag('-o');
    if (o) { const w = writeOut(o, JSON.stringify(slim, null, 2) + '\n'); out({ ...w, ok: r.ok, summary: r.summary }); } else out(slim);
    return r.ok ? 0 : 2;
  }
  if (cmd === 'page' || cmd === 'frame') {
    const spec = readSpec(need(arg, 'spec.json 路径')), report = verifyMechanism(spec, { includeScene: nvk || cmd === 'page' });
    if (!report.ok && !has('--force')) {
      out({ ok: false, summary: report.summary, errors: report.checks.filter(c => !c.ok && c.level === 'error') });
      return 2;
    }
    if (cmd === 'frame') {
      const num = need(flag('--frame'), '--frame N');
      if (!/^[1-9]\d*$/.test(num) || +num > report.frames.length) throw new UsageError(`--frame 应为 1 到 ${report.frames.length} 之间的整数`);
      const i = Number(num) - 1;
      return outputSVG(nvk ? backend.renderNVKFrames(spec, report, [i])[0] : report.frames[i].svg);
    }
    const nvkchem = backend?.renderNVKFrames(spec, report);
    const nvkchemWarnings = nvk ? report.frames.map(f => f.nvkchemWarning || '') : undefined;
    // 核验通过的页面内嵌一份 CDXML，读者可直接下载到 ChemDraw 里改
    const cdxml = report.ok ? mechanismToCDXML(spec, { report }).cdxml : undefined;
    const html = buildPage(spec, { report, nvkchem, nvkchemWarnings, cdxml, homeUrl: flag('--home') || undefined });
    const ext = externalResources(html);
    if (ext.length) throw new Error('页面引用了在线资源：' + ext.join(', '));
    const o = flag('-o') || path.join(process.env.OCG_OUTPUT_DIR || process.cwd(), (spec.id || 'mechanism') + '.html');
    out({ ...writeOut(o, html), ok: report.ok, summary: report.summary });
    return 0;
  }
  if (cmd === 'cdxml') {
    const src = need(arg, 'spec.json 路径或 SMILES');
    const isSpec = /\.json$/i.test(src) && fs.existsSync(src);
    const frames = flag('--frame') ? flag('--frame').split(',').map(x => {
      if (!/^[1-9]\d*$/.test(x.trim())) throw new UsageError('--frame 写成 1 或 1,3,5 这样的帧号');
      return Number(x);
    }) : undefined;
    const opts = { frames, lonePairs: has('--no-lp') ? false : undefined };
    let cdxml, spec = null, res = {};
    if (isSpec) {
      spec = readSpec(src);
      const report = verifyMechanism(spec, { includeScene: true });
      if (!report.ok) { out({ ok: false, summary: report.summary, errors: report.checks.filter(c => !c.ok && c.level === 'error') }); return 2; }
      const r = mechanismToCDXML(spec, { ...opts, report });
      cdxml = r.cdxml; res = { ok: true, frames: r.frames, summary: report.summary };
    } else {
      if (frames) throw new UsageError('--frame 只用于机理规格');
      cdxml = moleculeToCDXML(src, opts);
    }
    const o = flag('-o') || (spec ? path.join(process.env.OCG_OUTPUT_DIR || process.cwd(), (spec.id || 'mechanism') + '.cdxml') : null);
    if (has('--check')) {
      const bridge = await import('./chemdraw.mjs');
      const os = await import('node:os');
      const target = o ? path.resolve(o) : path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ocg-cdxml-')), 'check.cdxml');
      if (o) Object.assign(res, writeOut(o, cdxml)); else fs.writeFileSync(target, cdxml);
      const expected = spec ? bridge.expectedSpecies(spec, res.frames) : [{ frame: 1, id: 'm', smiles: src }];
      res.check = bridge.checkCDXML(target, expected);
      if (!o) fs.rmSync(path.dirname(target), { recursive: true, force: true });
      if (!o) res.cdxml = cdxml;
      out(res);
      return res.check.ok ? 0 : 2;
    }
    if (o) out({ ...writeOut(o, cdxml), ...res }); else out(cdxml);
    return 0;
  }
  if (cmd === 'read') {
    const file = need(arg, '文件路径');
    if (!fs.existsSync(file)) throw new UsageError('文件不存在：' + file);
    const { inspectFile } = await import('./chemdraw.mjs');
    const r = inspectFile(file);
    const structures = (r.structures || []).map(s => {
      let ocg = null;
      if (s.smiles) {
        try { const x = analyze(s.smiles); ocg = { display: x.display, ok: x.ok, unsaturation: x.unsaturation, issues: x.issues.filter(i => i.level === 'error') }; }
        catch (e) { ocg = { error: e.message }; }
      }
      return { ...s, ocg };
    });
    out({ file: path.resolve(file), count: structures.length, structures, warnings: r.warnings || [] });
    return 0;
  }
  process.stderr.write(`未知命令：${cmd}\n\n`);
  out(HELP);
  return 1;
}

try {
  process.exitCode = await main();
} catch (e) {
  process.stderr.write((e.name === 'ChemError' ? '化学错误：' : e instanceof UsageError ? '用法错误：' : '错误：') + e.message + '\n');
  process.exitCode = 1;
}
