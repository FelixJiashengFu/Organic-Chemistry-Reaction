// 专题的事实清单：帧数、箭头数、核验数都从 topics/ 里的文件现算，首页与各专题 README 里的数字由此写入，不手工维护。
// tools/build-topics.mjs 构建后调用 writeCounts；tests/topics-catalog.test.mjs 用同一份函数检查有没有过时的数字。
import fs from 'node:fs';
import path from 'node:path';

const read = p => fs.readFileSync(p, 'utf8').replace(/\r\n?/g, '\n');
const readJSON = p => JSON.parse(read(p));

/** topics/ 下全部专题，按目录名排序；带 spec.json 的由引擎生成，其余三个是手绘定制页。 */
export function listTopics(root) {
  const base = path.join(root, 'topics'), has = (id, f) => fs.existsSync(path.join(base, id, f));
  return fs.readdirSync(base).sort()
    .filter(id => !/^[._]/.test(id) && (has(id, 'spec.json') || has(id, 'index.html')))
    .map(id => ({ id, hasSpec: has(id, 'spec.json') }));
}
export const specTopics = root => listTopics(root).filter(t => t.hasSpec).map(t => t.id);

const passed = v => ({ passed: v.summary?.passed ?? v.passed, total: v.summary?.total ?? v.total });

/** 一个专题的数字。reports：verification.json 与（有的话）verification-3d.json 的通过数。 */
export function topicFacts(root, id) {
  const at = f => path.join(root, 'topics', id, f);
  const reports = ['verification.json', 'verification-3d.json'].filter(f => fs.existsSync(at(f))).map(f => passed(readJSON(at(f))));
  if (!fs.existsSync(at('spec.json'))) return { id, reports };
  const { frames } = readJSON(at('spec.json')), sum = f => frames.reduce((n, x) => n + f(x), 0);
  return {
    id, reports, frames: frames.length, steps: frames.length - 1,
    species: sum(f => f.species.length), arrows: sum(f => (f.arrows || []).length),
    dualView: fs.existsSync(at('index.html')) && read(at('index.html')).includes('id="view-nvkchem"'),
  };
}

/**
 * CDXML 读回时，这个物种是不是只丢了构型。引擎的分子图不存 @ / @@，导出的 CDXML 没有楔形键，读回来就没有立体层
 * （InChIKey 第二段为 UHFFFAOY）。连接、氢数与电荷必须相同；读回成另一种构型仍然算错。
 */
export function onlyStereoLost({ ok, expected, readback }) {
  const a = expected?.inchikey, b = readback?.inchikey;
  return !ok && !!a && !!b && /@/.test(expected.smiles || '') && a.slice(0, 14) === b.slice(0, 14) && a.slice(-1) === b.slice(-1) && b.slice(15, 23) === 'UHFFFAOY';
}

const ratio = r => `${r.passed}/${r.total}`;

/** 首页：专题卡片的标签行与带 data-count 的数字。 */
export function homeWithCounts(html, facts) {
  for (const f of facts) {
    const card = new RegExp(`(<a class="card"[^>]*href="\\./topics/${f.id}/index\\.html">\\s*<span class="tag">)([^<]*)(</span>)`);
    if (!card.test(html)) throw new Error(`index.html 里没有专题 ${f.id} 的卡片`);
    html = html.replace(card, (_, a, tag, b) => {
      if (f.frames) return `${a}分步机理 · ${f.frames} 帧${f.dualView ? ' · 双视图' : ''} · 核验 ${ratio(f.reports[0])}${b}`;
      let k = 0; // 手绘专题只换其中的通过数，其余文字保留
      return a + tag.replace(/\d+\/\d+/g, old => (f.reports[k] ? ratio(f.reports[k++]) : old)) + b;
    });
  }
  const cards = [...html.matchAll(/<a class="card"[^>]*href="([^"]+)"/g)].map(m => m[1]);
  const topics = cards.filter(h => h.startsWith('./topics/')).length, courses = cards.filter(h => h.startsWith('./courses/')).length;
  if (topics !== facts.length) throw new Error(`index.html 有 ${topics} 张专题卡片，topics/ 里有 ${facts.length} 个专题`);
  const n = { topics, courses, tools: cards.length - topics - courses };
  return html.replace(/(<span data-count="(\w+)">)\d+(<\/span>)/g, (_, a, key, b) => a + n[key] + b);
}

/** 专题 README：“核验（n / m）”标题与列表里开头的物种、箭头、步数。 */
export function readmeWithCounts(text, f) {
  if (!f.frames) return text;
  const { passed: p, total } = f.reports[0];
  const n = { 个物种: f.species, 根弯箭头: f.arrows, 次帧间守恒: f.steps, 次弯箭头电子账: f.steps };
  return text.replace(/^## 核验（\d+ \/ \d+）$/m, `## 核验（${p} / ${total}）`)
    .replace(/^- \d+ (个物种|根弯箭头|次帧间守恒|次弯箭头电子账)/gm, (_, what) => `- ${n[what]} ${what}`);
}

/** 把数字写回文件，返回改动过的文件（相对仓库根目录）。 */
export function writeCounts(root) {
  const changed = [], facts = listTopics(root).map(t => topicFacts(root, t.id));
  const apply = (rel, fn) => {
    const file = path.join(root, rel); if (!fs.existsSync(file)) return;
    const before = read(file), after = fn(before);
    if (after !== before) { fs.writeFileSync(file, after); changed.push(rel); }
  };
  for (const f of facts) apply(`topics/${f.id}/README.md`, t => readmeWithCounts(t, f));
  apply('index.html', t => homeWithCounts(t, facts));
  return changed;
}
