// Offline by design. Input is the pinned npm tarball, never an installed package or a build script.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';

const root = fileURLToPath(new URL('../third_party/reshiki/', import.meta.url));
const pin = {
  version: '0.18.0',
  gitHead: 'aada73784491be25d80f9780b25db5370087c750',
  npmIntegrity: 'sha512-9HHn9OC6aRwW94Pb0XwzarzsCljQLehsPVvTYNx+LZR2HCBmEaBmK8C8cmPUv4Sl1GlCqGozN8gaMNx3MqwBqg==',
};
const paths = [
  'src/editor.js', 'src/editor.d.ts', 'src/initialization.js', 'src/fonts.js', 'src/worker.js', 'src/worker-handler.js',
  'runtime/editor/reshiki.js', 'runtime/editor/reshiki_bg.wasm.gz',
  'runtime/worker/reshiki_web_worker.js', 'runtime/worker/reshiki_web_worker_bg.wasm.gz',
  'licenses/LICENSE', 'licenses/LICENSE-MIT', 'licenses/LICENSE-APACHE', 'licenses/NOTICE', 'licenses/THIRD-PARTY-NOTICES.txt',
];
const sha256 = data => createHash('sha256').update(data).digest('hex');

// Only the short, regular file entries in this exact npm archive are needed. No archive path is written to disk.
function readPackage(filename) {
  const tgz = readFileSync(filename);
  const actual = 'sha512-' + createHash('sha512').update(tgz).digest('base64');
  if (actual !== pin.npmIntegrity) throw new Error('ReShiki npm SHA-512 mismatch, refusing to unpack');
  const tar = gunzipSync(tgz);
  const entries = new Map();
  for (let p = 0; p + 512 <= tar.length && tar[p]; ) {
    const name = tar.toString('utf8', p, p + 100).split('\0')[0];
    const size = parseInt(tar.toString('ascii', p + 124, p + 136), 8);
    if (!Number.isSafeInteger(size) || size < 0 || p + 512 + size > tar.length) throw new Error('Invalid tar entry');
    if (tar[p + 156] === 48 || tar[p + 156] === 0) entries.set(name, tar.subarray(p + 512, p + 512 + size));
    p += 512 + Math.ceil(size / 512) * 512;
  }
  const pkg = JSON.parse(entries.get('package/package.json'));
  if (pkg.name !== '@ameyanagi/reshiki' || pkg.version !== pin.version) throw new Error('Wrong editor package');
  return entries;
}

function upstreamPath(rel) {
  return 'package/' + rel.replace(/^runtime\//, 'dist/').replace(/^licenses\//, 'dist/licenses/').replace(/\.gz$/, '');
}

function refresh(filename) {
  const source = readPackage(filename);
  const sha256s = {};
  for (const rel of paths) {
    const original = source.get(upstreamPath(rel));
    if (!original) throw new Error('Missing upstream file: ' + rel);
    const content = rel.endsWith('.gz') ? gzipSync(original, { level: 9 }) : original;
    if (rel.endsWith('.gz')) content[9] = 255; // Neutral gzip OS byte.
    const target = join(root, rel);
    mkdirSync(dirname(target), { recursive: true });
    if (!existsSync(target) || !readFileSync(target).equals(content)) writeFileSync(target, content);
    sha256s[rel] = sha256(content);
  }
  writeFileSync(join(root, 'manifest.json'), JSON.stringify({ ...pin, sha256: sha256s }, null, 2) + '\n');
}

function verify(filename) {
  const source = filename && readPackage(filename);
  const manifest = JSON.parse(readFileSync(join(root, 'manifest.json')));
  if (Object.entries(pin).some(([key, value]) => manifest[key] !== value) ||
      Object.keys(manifest.sha256).length !== paths.length) throw new Error('ReShiki manifest mismatch');
  for (const rel of paths) {
    const bytes = readFileSync(join(root, rel));
    if (sha256(bytes) !== manifest.sha256[rel]) throw new Error('ReShiki SHA-256 mismatch: ' + rel);
    if (source) {
      const original = rel.endsWith('.gz') ? gunzipSync(bytes) : bytes;
      if (!original.equals(source.get(upstreamPath(rel)))) throw new Error('Upstream mismatch: ' + rel);
    }
  }
  console.log('Verified ReShiki ' + pin.version + ' (' + paths.length + ' files)');
}

const args = process.argv.slice(2);
if (args[0] === '--check' && args.length <= 2) verify(args[1]);
else if (args.length === 1 && !args[0].startsWith('-')) {
  refresh(args[0]);
  verify();
} else throw new Error('Usage: node tools/refresh-reshiki.mjs <editor.tgz> | --check [editor.tgz]');
