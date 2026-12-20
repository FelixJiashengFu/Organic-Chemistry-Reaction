// Package the locally pinned ReShiki distribution for file:// without a CDN or a runtime server.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { brandEditor } from './canvas-assets.mjs';

const vendor = new URL('../third_party/reshiki/', import.meta.url);
const encode = value => gzipSync(value, { level: 6 }).toString('base64');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function editorPayload() {
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', vendor), 'utf8'));
  function get(path) {
    const bytes = fs.readFileSync(new URL(path, vendor));
    if (digest(bytes) !== manifest.sha256[path]) throw new Error('ReShiki integrity mismatch: ' + path);
    return bytes;
  }
  const sources = {};
  for (const file of ['src/editor.js', 'src/initialization.js', 'src/fonts.js', 'src/worker-handler.js',
    'src/worker.js', 'runtime/editor/reshiki.js', 'runtime/worker/reshiki_web_worker.js']) {
    sources[file.split('/').at(-1)] = get(file).toString('utf8');
  }
  // Keep upstream files unchanged. A classic self-contained blob worker also works on
  // file://, where loading nested ES modules from a worker can fail origin checks.
  function adapt(file, from, to) {
    if (!sources[file].includes(from)) throw new Error('Recheck ReShiki bootstrap in ' + file);
    sources[file] = sources[file].replace(from, () => to);
  }
  adapt('editor.js', 'new URL("./worker.js", import.meta.url), { type: "module" }', 'globalThis.ocgWorkerURL()');
  adapt('reshiki_web_worker.js', 'export function run(', 'function run(');
  adapt('reshiki_web_worker.js', 'export { initSync, __wbg_init as default };', 'const load = __wbg_init;');
  adapt('reshiki_web_worker.js', 'import.meta.url', 'self.location.href');
  adapt('worker-handler.js', 'export function serveWorker(', 'function serveWorker(');
  adapt('worker.js', 'import load, { run } from "../dist/worker/reshiki_web_worker.js";', sources['reshiki_web_worker.js']);
  adapt('worker.js', 'import { serveWorker } from "./worker-handler.js";', sources['worker-handler.js']);
  delete sources['worker-handler.js'];
  delete sources['reshiki_web_worker.js'];
  adapt('worker.js', 'serveWorker(self, { load, run });',
    'serveWorker(self, { load: async () => load({module_or_path: await unpack(workerBytes)}), run });');
  const licenses = [
    'Organic Chemistry Graph · 有机化学图解',
    'Includes ReShiki 0.18.0, MIT option. Adapted UI labels, artwork and offline worker bootstrap.',
    'https://github.com/Ameyanagi/ReShiki/tree/v0.18.0',
    'NMR data and terms: https://github.com/Ameyanagi/ReShiki/tree/v0.18.0/data/nmr',
    'https://raw.githubusercontent.com/Ameyanagi/ReShiki/v0.18.0/data/nmr/index.tsv',
    'https://github.com/Ameyanagi/ReShiki/blob/v0.18.0/licenses/nmrshiftdb2/DATABASE-LICENSE.txt',
    fs.readFileSync(new URL('../LICENSING', import.meta.url), 'utf8'),
    ...['LICENSE', 'LICENSE-MIT', 'LICENSE-APACHE', 'NOTICE', 'THIRD-PARTY-NOTICES.txt']
      .map(name => '===== ' + name + ' =====\n' + get('licenses/' + name).toString('utf8')),
  ].join('\n\n');
  const chunks = {
    sources: encode(JSON.stringify(sources)), licenses: encode(licenses),
    editor: brandEditor(get('runtime/editor/reshiki_bg.wasm.gz')).toString('base64'),
    worker: get('runtime/worker/reshiki_web_worker_bg.wasm.gz').toString('base64'),
  };
  return Object.entries(chunks).map(([name, data]) =>
    '<template id="rs-' + name + '">' + data + '</template>').join('\n');
}
