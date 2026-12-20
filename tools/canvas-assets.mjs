// Localize the editor's static UI resources in a build copy. The npm release, its
// ABI, file-format keys, fonts, scientific credits and licenses stay intact.
import { createHash } from 'node:crypto';
import { gunzipSync, gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';

const pinned = '1708d0b06c6f9827e08d9de709d64fb0c8631d63d01ff3ecc82c78f98673166b';

// Audited UI literals in v0.18.0's WebAssembly data section. Don't do a global
// replacement: the same words occur in serialization, URLs and contributor names.
const labels = [
  ['ReShiki', 'OCG 2D ', [
    29194664, 29230675, 29243933, 29305920, 29307680, 29309583, 29313087,
    29313155, 29313691, 29313804, 29314000, 29653784, 29658946, 29662122,
    29664366, 29686375, 29690480, 29694391, 29704684, 29726662, 29726751,
    30098214, 30098723, 30098738, 30105499, 30106217, 30108326, 30108500,
    30108598, 30108645, 30108692, 30111914, 30143342, 30154180, 31384657,
  ]],
  ['ReShiki', 'the app', [
    29000915, 29011841, 29011890, 29011943, 29053893, 29062955, 29066628,
    29181315, 29187548, 29192033, 29223208, 29223236, 29223301, 29223335,
    29223402, 29223440, 29228632, 29232274, 29233658, 29236030, 29237120,
    29237168, 29281127, 29635912, 29636020, 29636211, 29671058, 29725425,
    29733563, 31371369, 31374112, 31374245, 31374365, 31769609, 31783175,
    31783226, 31787158, 31788041, 31788084, 31795377, 31797859, 31801044,
    31801060, 31805025, 32311790, 32515850,
  ]],
  ['ReShiki', 'RSK 2D ', [
    29661124, 31381768, 31769901, 31784897, 31785100, 31785176, 31785263,
    31785382, 31785518, 31785607, 31791796, 31791853, 31794996, 31795300,
    31797948, 31805253, 31805498, 31805776, 31806007, 31806193, 31821222,
    31821472, 31821954, 31822051, 32313071, 32313228, 34186072, 34188830,
    34190636, 34190798, 34191119, 36569266,
  ]],
  ['ChemDraw', 'CDX File', [
    29023121, 29047835, 29057638, 29224205, 29232215, 29311055, 29653800,
    29654059, 29654645, 29658738, 29689341, 29690308, 29708118, 29708156,
    29715389, 29726692, 29726768, 29732255, 30108711, 30126783, 30143351,
  ]],
  ['ChemDraw', 'Editable', [30108340, 30108357]],
];

export function brandEditor(compressed) {
  const bytes = gunzipSync(compressed);
  if (createHash('sha256').update(bytes).digest('hex') !== pinned) {
    throw new Error('Review editor data resources before updating the upstream version');
  }
  for (const [original, replacement, offsets] of labels) {
    if (Buffer.byteLength(original) !== Buffer.byteLength(replacement)) throw new Error('Resource width mismatch');
    for (const at of offsets) {
      if (at < 29000693 || bytes.toString('ascii', at, at + original.length) !== original) {
        throw new Error('Unexpected editor resource at ' + at);
      }
      bytes.write(replacement, at, 'ascii');
    }
  }
  // The header and About panel share the same embedded PNG. Preserve its allocated slot.
  const mark = readFileSync(new URL('../app/canvas-mark.png', import.meta.url));
  const start = 29290892, length = 8018;
  if (mark.length > length || bytes.toString('ascii', start + 1, start + 4) !== 'PNG' ||
      bytes.toString('ascii', start + length - 8, start + length - 4) !== 'IEND') throw new Error('Invalid mark');
  bytes.fill(0, start, start + length);
  mark.copy(bytes, start);
  if (!WebAssembly.validate(bytes)) throw new Error('Invalid editor module');
  return gzipSync(bytes, { level: 6 });
}
