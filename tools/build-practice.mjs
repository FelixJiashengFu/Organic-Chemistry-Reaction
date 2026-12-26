// Deterministic standalone trainer, sharing the app's catalog, script and styles.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TOPICS, bundleCore } from './build-app.mjs';
import { TOPICS_EN, specInEnglish } from '../app/catalog-en.mjs';
import { practiceScript } from './practice-bundle.mjs';
import { createDeck } from '../practice/model.js';
import * as lib from '../core/index.js';

const file = path => new URL('../' + path, import.meta.url);
const read = path => fs.readFileSync(file(path), 'utf8').replace(/\r\n?/g, '\n');
const topics = TOPICS.filter(t => fs.existsSync(file('topics/' + t.id + '/spec.json'))).map(({ id, short }) => {
  const spec = JSON.parse(read('topics/' + id + '/spec.json'));
  const en = { short: TOPICS_EN[id].short, spec: specInEnglish(spec) };
  if (!en.spec || !lib.verifyMechanism(en.spec).ok) throw new Error('Invalid English topic ' + id);
  return { id, short, spec, en };
});
const deck = createDeck(lib, topics);
if (deck.length !== topics.reduce((n, t) => n + t.spec.frames.filter(f => f.arrows?.length).length, 0)) {
  throw new Error('Some topic arrows cannot be used as verified exercises. Check the coverage.');
}
const logo = read('docs/assets/logo.svg');
const html = read('practice/template.html')
  .replace('__LOGO__', () => logo)
  .replace('__FAVICON__', () => 'data:image/svg+xml,' + encodeURIComponent(logo))
  .replace('/*__STYLE__*/', () => read('practice/trainer.css'))
  .replace('__TOPICS__', () => JSON.stringify(topics).replace(/</g, '\\u003c'))
  .replace('/*__LIB__*/', () => [bundleCore(['elements', 'smiles', 'map-equivalence', 'ring-mapping', 'mapping', 'chem', 'layout', 'svg', 'mechanism']), practiceScript()].join('\n').replace(/<\/script/gi, '<\\/script'));
const external = lib.externalResources(html);
if (external.length) throw new Error('Unexpected external resources ' + external);
const dest = file('practice/index.html');
if (process.argv.includes('--check')) {
  if (read('practice/index.html') !== html) throw new Error('Run npm run build:practice to refresh practice/index.html');
} else fs.writeFileSync(dest, html);
console.log(fileURLToPath(dest), { topics: topics.length, steps: deck.length, bytes: Buffer.byteLength(html) });
