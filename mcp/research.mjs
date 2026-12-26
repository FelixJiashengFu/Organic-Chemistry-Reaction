// Shared by the standalone skill and the npm MCP server. No model download at runtime.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { checkReaction, classifyReaction, VERSION } from './lib/index.js';
import { EXPECTATIONS, rdkitPython } from './stereo.mjs';

const modelURL = new URL(import.meta.url.endsWith('/scripts/research.mjs')
  ? '../assets/reaction-model.json' : './docs/reaction-model.json', import.meta.url);
const sha256 = text => createHash('sha256').update(text).digest('hex');
const modelJSON = fs.readFileSync(modelURL, 'utf8');
const model = JSON.parse(modelJSON);
const { references, ...modelInfo } = model;
modelInfo.examples = references.length;

export function classify(reaction, customModel) {
  return classifyReaction(reaction, customModel || model);
}

export function checkRows(rows) {
  if (!Array.isArray(rows) || rows.length < 1 || rows.length > 100) throw new Error('Expected 1–100 reactions');
  const ids = new Set();
  return rows.map((item, i) => {
    const row = typeof item === 'string' ? { reaction: item } : item;
    const id = row?.id ?? String(i + 1);
    if (typeof id !== 'string' || !id.trim() || id.length > 120 || ids.has(id)) throw new Error('Invalid or duplicate id at row ' + (i + 1));
    ids.add(id);
    if (typeof row?.reaction !== 'string' || row.reaction.length > 2000) throw new Error('Expected reaction SMILES up to 2000 characters at row ' + (i + 1));
    if (row.expect !== undefined && !EXPECTATIONS.includes(row.expect)) throw new Error('Invalid expect at row ' + (i + 1));
    return { id, reaction: row.reaction, expect: row.expect ?? 'any' };
  });
}

export function pythonJSON(script, input, timeout, hint) {
  if (!(timeout > 0)) throw new Error('Research timeout');
  const file = fileURLToPath(new URL(script, import.meta.url));
  const r = spawnSync(rdkitPython(), ['-I', '-B', '-X', 'utf8', file], {
    input: JSON.stringify(input), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    windowsHide: true, timeout, killSignal: 'SIGKILL',
  });
  if (r.error?.code === 'ETIMEDOUT') throw new Error('Research timeout');
  if (r.error || r.status !== 0) {
    const detail = r.error?.message || r.stderr?.trim().slice(-800) || 'Python failed';
    throw new Error(detail + (r.error || r.status === 3 ? ' ' + hint : ''));
  }
  try { return JSON.parse(r.stdout); }
  catch { throw new Error('Research helper returned invalid JSON'); }
}

function combine(row, result) {
  try {
    // Research's separate --map workflow explicitly delegates to Chython.
    const balance = checkReaction(row.reaction, { autoMap: false });
    if (result.error) return { ...row, ok: false, balance, error: result.error };
    const { mapping, stereo, rdkitBalanced } = result;
    const mappedBalance = mapping.source === 'chython' ? checkReaction(mapping.reaction) : balance;
    const problems = [];
    if (!balance.balanced || !rdkitBalanced || !mappedBalance.balanced) problems.push('balance_or_maps');
    // An untested expectation is reported on its own, not as a contradiction.
    if (stereo.issues.some(i => i.level === 'error' && i.code !== 'expectation_undetermined')) problems.push('stereochemistry');
    if (result.reshiki?.verified === false) problems.push('reshiki_roundtrip');
    if (result.nmr?.some(item => item.error)) problems.push('nmr_unavailable');
    // An expectation without enough evidence must never silently pass.
    if (stereo.undetermined) problems.push('stereo_undetermined');
    const prediction = mappedBalance.balanced && rdkitBalanced && balance.balanced ? classify(row.reaction) : null;
    return { ...row, ok: !problems.length, problems, balance, ...result, prediction };
  } catch (e) {
    return { ...row, ok: false, error: e.message };
  }
}

export function research(reactions, { map = false, draw = false, reshiki = false, nmr = false, deadline } = {}) {
  if (![map, nmr, reshiki].every(v => typeof v === 'boolean')) throw new Error('map, nmr and reshiki must be booleans');
  const rows = checkRows(reactions);
  const timeout = deadline == null ? 120000 : deadline - Date.now();
  const extras = [map && 'mapping', (reshiki || nmr) && 'reshiki'].filter(Boolean).join(',') || 'rdkit';
  const hint = 'pip install "organic-chemistry-reaction[' + extras + ']" (OCG_RDKIT_PYTHON)';
  const { versions, results } = pythonJSON('./research.py', { rows, map, draw, reshiki, nmr }, timeout, hint);
  if (!Array.isArray(results) || results.length !== rows.length) throw new Error('Incomplete research response');
  const records = rows.map((row, i) => combine(row, results[i]));
  const passed = records.filter(r => r.ok).length;
  return {
    schema: 'ocg-research/1', ok: passed === rows.length, autoMap: map,
    versions: { ocg: VERSION, node: process.versions.node, ...versions },
    model: { ...modelInfo, sha256: sha256(modelJSON) },
    summary: { total: rows.length, passed, failed: rows.length - passed,
      classified: records.filter(r => r.prediction?.label).length,
      mappedByModel: records.filter(r => r.mapping?.source === 'chython').length },
    records,
  };
}
