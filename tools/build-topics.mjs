// 跨平台构建由 spec 驱动的专题。仅 page 需要可选的 NVKChem，核验报告始终由 OCG 生成。
// 专题清单取自 topics/*/spec.json；构建后把帧数、核验数写进首页与各专题 README。
//   node tools/build-topics.mjs [--nvkchem] [专题 id…]    不写 id 就构建全部
//   node tools/build-topics.mjs --counts                  只更新首页与 README 里的数字
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { specTopics, writeCounts } from './topic-facts.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const cli = 'skills/organic-chemistry-graph/scripts/ochem.mjs';
const all = specTopics(root), args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('-')), ids = args.filter(a => !a.startsWith('-'));
const unknown = ids.filter(id => !all.includes(id));
if (unknown.length || flags.length > 1 || (flags.length && !['--nvkchem', '--counts'].includes(flags[0])) || (flags[0] === '--counts' && ids.length)) {
  if (unknown.length) console.error(`没有带规格的专题：${unknown.join(', ')}；可用：${all.join(', ')}`);
  console.error('用法：node tools/build-topics.mjs [--nvkchem] [专题 id…]  或  node tools/build-topics.mjs --counts');
  process.exit(1);
}

function ochem(...args) {
  const result = spawnSync(process.execPath, [cli, ...args], { cwd: root, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (flags[0] !== '--counts') {
  if (!flags.length) console.warn('本次仅生成 OCG 视图。发布带 NVKChem 的双视图请运行 npm run build:topics:nvkchem。');
  for (const id of ids.length ? ids : all) {
    const dir = `topics/${id}`;
    ochem('page', `${dir}/spec.json`, '-o', `${dir}/index.html`, '--home', '../../index.html', ...flags);
    ochem('verify', `${dir}/spec.json`, '-o', `${dir}/verification.json`);
  }
}
const changed = writeCounts(root);
console.log(changed.length ? `已更新数字：${changed.join('、')}` : '首页与 README 里的数字没有变化');
