// 为每个带规格的专题导出 ChemDraw 文件 topics/<id>/<id>.cdxml（全部帧），并在装有 ChemDraw Skill 运行环境时读回核对。
//   node tools/build-cdxml.mjs           导出并核对（没有运行环境时只导出，打印提示）
//   node tools/build-cdxml.mjs --no-check
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mechanismToCDXML, verifyMechanism } from '../core/index.js';
import { cdxScript, checkCDXML, expectedSpecies } from '../skills/organic-chemistry-graph/scripts/chemdraw.mjs';
import { onlyStereoLost } from './topic-facts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const flags = process.argv.slice(2);
if (flags.some(f => f !== '--no-check')) {
  console.error('用法：node tools/build-cdxml.mjs [--no-check]');
  process.exit(1);
}
const check = !flags.includes('--no-check') && cdxScript();
if (!flags.includes('--no-check') && !check) console.warn('没有找到 ChemDraw Skill 运行环境，只导出不核对（npm run chemdraw:install）。');

let failed = 0;
for (const id of fs.readdirSync(path.join(root, 'topics')).sort()) {
  const specPath = path.join(root, 'topics', id, 'spec.json');
  if (!fs.existsSync(specPath)) continue;
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  const report = verifyMechanism(spec, { includeScene: true });
  if (!report.ok) { console.error(`${id}：核验未通过，跳过`); failed++; continue; }
  const out = path.join(root, 'topics', id, `${id}.cdxml`);
  fs.writeFileSync(out, mechanismToCDXML(spec, { report }).cdxml);
  let line = `${path.relative(root, out)}  ${report.frames.length} 帧`;
  if (check) {
    const r = checkCDXML(out, expectedSpecies(spec));
    const flat = r.checks.filter(onlyStereoLost), wrong = r.checks.filter(c => !c.ok && !flat.includes(c));
    const ok = r.ok || (!wrong.length && r.matched + flat.length === r.expected);
    line += `  读回 ${r.matched + (ok ? flat.length : 0)}/${r.expected}${ok ? ' ✓' : ' ✗'}`;
    if (flat.length) line += `（${flat.map(c => `第 ${c.frame} 帧 ${c.id}`).join('、')} 不带 @ 构型：导出的 CDXML 没有楔形键）`;
    if (!ok) { failed++; console.error(JSON.stringify(wrong.length ? wrong : r, null, 2)); }
  }
  console.log(line);
}
process.exitCode = failed ? 2 : 0;
