// Filesystem access lives in the CLI only. The MCP research tool never takes a path.
import fs from 'node:fs';
import path from 'node:path';
import { buildPage, externalResources, mechanismToCDXML, verifyMechanism } from './lib/index.js';
import { classify, pythonJSON, research } from './research.mjs';

function existing(filename) {
  let stat;
  try { stat = fs.statSync(filename); }
  catch (e) { if (e.code === 'ENOENT' || e.code === 'ENOTDIR') throw new Error('File not found: ' + filename); throw e; }
  if (!stat.isFile()) throw new Error('Not a file: ' + filename);
  return stat;
}

function read(filename) {
  if (existing(filename).size > 4 * 1024 * 1024) throw new Error('Input file exceeds 4 MiB');
  return fs.readFileSync(filename, 'utf8').replace(/^\uFEFF/, '');
}

function parseJSON(text, where) {
  try { return JSON.parse(text); }
  catch (e) { throw new Error('Invalid JSON in ' + where + ': ' + e.message); }
}

function parseArgs(argv, allowed) {
  const args = {};
  const flags = new Set(allowed);
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (!flags.delete(key)) throw new Error('Invalid or repeated argument: ' + key);
    if (['--map', '--nmr', '--reshiki'].includes(key)) { args[key] = true; continue; }
    const value = argv[++i];
    if (!value || value.startsWith('-')) throw new Error('Missing value for ' + key);
    args[key] = value;
  }
  return args;
}

function mechanism(spec, draw) {
  if (!Array.isArray(spec?.frames) || spec.frames.length < 2 || spec.frames.length > 60) throw new Error('Expected 2–60 mechanism frames');
  const report = verifyMechanism(spec, { includeScene: draw });
  const verification = { ok: report.ok, summary: report.summary, checks: report.checks };
  if (!report.ok) return { verification };
  // Mirror the engine's step balance: entries are added to the previous side, exits to the next.
  function side(frame, key) {
    const species = [...frame.species, ...(frame.hidden || []), ...spec.frames.slice(1).flatMap(f => f[key] || [])];
    return species.map(s => {
      const smi = typeof s === 'string' ? s : s.smiles;
      if (!smi) throw new Error('Research requires SMILES for every species');
      return smi;
    }).join('.');
  }
  const reaction = side(spec.frames[0], 'enter') + '>>' + side(spec.frames.at(-1), 'exit');
  const files = {};
  if (draw) {
    const { cdxml } = mechanismToCDXML(spec, { report });
    const html = buildPage(spec, { report, cdxml });
    if (externalResources(html).length) throw new Error('Mechanism page contains external resources');
    files['mechanism.html'] = html;
    files['mechanism.cdxml'] = cdxml;
  }
  return { verification, files, reaction };
}

function bundle(input) {
  return pythonJSON('./research_bundle.py', input, 60000, 'Python >= 3.10 (OCG_RDKIT_PYTHON)');
}

export function runWorkflow(cmd, argv) {
  const [source, ...tail] = argv;
  if (!source) throw new Error('Expected a reaction SMILES or input file');
  if (cmd === 'classify') {
    const modelPath = parseArgs(tail, ['--model'])['--model'];
    return classify(source, modelPath ? parseJSON(read(modelPath), modelPath) : undefined);
  }
  if (source === '--verify') {
    if (tail.length !== 1) throw new Error('Usage: ochem research --verify file.zip');
    existing(tail[0]);
    return bundle({ verify: path.resolve(tail[0]) });
  }
  const fileMode = source === '--input' || source === '--spec';
  if (!fileMode && source.startsWith('-')) throw new Error('Expected a reaction SMILES, --input, --spec or --verify first, got ' + source);
  if (!fileMode && /\.(rxn|mol|sdf?|jsonl?|rsk|csv|tsv|txt|cdxml?|zip)$/i.test(source)) {
    throw new Error(source + ' is a file: use --input for .json, .jsonl or .rsk, --spec for a mechanism, --verify for .zip; other formats are not read here');
  }
  const filename = fileMode ? tail.shift() : null;
  if (fileMode && !filename) throw new Error('Missing input filename');
  const options = parseArgs(tail, ['--map', '--nmr', '--reshiki', '-o', ...(fileMode ? [] : ['--expect'])]);
  const dest = options['-o'];
  if (dest && !/\.zip$/i.test(dest)) throw new Error('Use -o filename.zip');
  if (dest && fs.existsSync(dest)) throw new Error('Already exists: ' + dest);
  let input;
  if (source === '--input' && /\.rsk$/i.test(filename)) {
    const { reaction } = pythonJSON('./research.py', { drawing: read(filename) }, 30000, 'Install the [reshiki] extra');
    input = { reactions: [reaction] };
  } else if (source === '--input') {
    const text = read(filename);
    const data = /\.jsonl$/i.test(filename)
      ? text.split(/\r?\n/).flatMap((s, i) => (s.trim() ? [parseJSON(s, filename + ' line ' + (i + 1))] : [])) : parseJSON(text, filename);
    input = Array.isArray(data) ? { reactions: data } : data;
  } else if (source === '--spec') {
    input = { spec: parseJSON(read(filename), filename) };
  } else {
    input = { reactions: [{ reaction: source, expect: options['--expect'] }] };
  }
  if (!input || !!input.spec === !!input.reactions || (input.schema && input.schema !== 'ocg-workflow/1')) {
    throw new Error('Expected a reaction array or an ocg-workflow/1 object with reactions or spec');
  }
  const map = options['--map'] ?? input.map ?? false;
  const nmr = options['--nmr'] ?? input.nmr ?? false;
  const reshiki = options['--reshiki'] ?? input.reshiki ?? false;
  if (reshiki && !dest) throw new Error('ReShiki export requires -o filename.zip');
  const mech = input.spec ? mechanism(input.spec, !!dest) : null;
  if (mech && !mech.verification.ok) return { ok: false, verification: mech.verification };
  const rows = mech ? [{ id: input.spec.id || 'mechanism', reaction: mech.reaction }] : input.reactions;
  const report = research(rows, { map, nmr, reshiki, draw: !!dest });
  if (mech) report.verification = mech.verification;
  if (dest) {
    const files = { ...mech?.files };
    report.records.forEach((row, i) => {
      if (row.svg) {
        files['figures/' + (i + 1) + '.svg'] = row.svg;
        delete row.svg;
      }
      for (const [ext, text] of Object.entries(row.drawings || {})) files['schemes/' + (i + 1) + '.' + ext] = text;
      for (const [name, text] of Object.entries(row.labels || {})) files['nmr/' + (i + 1) + '-' + name] = text;
      delete row.drawings;
      delete row.labels;
    });
    const workflow = { schema: 'ocg-workflow/1', map, nmr, reshiki, ...(mech ? { spec: input.spec } : { reactions: rows }) };
    const archive = bundle({ dest: path.resolve(dest), files, workflow, report });
    return { ...report, archive };
  }
  return report;
}
