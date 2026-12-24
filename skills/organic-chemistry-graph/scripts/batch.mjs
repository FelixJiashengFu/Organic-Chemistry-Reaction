// prototype of `ochem batch`: one JSON request per line on stdin, one JSON reply per line on stdout, same order.
import readline from 'node:readline';
import { analyze, checkReaction, renderMolecule, verifyMechanism, descriptors, standaloneSVG } from './lib/index.js';
import { balanceReaction } from './lib/balance.js'; import { draftMechanism, suggestArrows } from './lib/suggest.js';
const OPS = { analyze: a => analyze(a.smiles), check: a => checkReaction(a.reaction), render: a => ({ svg: standaloneSVG(renderMolecule(a.smiles, a.options || {})) }), groups: a => descriptors(a.smiles), balance: a => balanceReaction(a.reaction, a.options), draft: a => draftMechanism(a.reaction, a.options), arrows: a => suggestArrows(a.before, a.after), verify: a => { const r = verifyMechanism(a.spec); return { ok: r.ok, summary: r.summary, checks: r.checks, frames: r.frames.map(f => ({ title: f.title, svg: f.svg, error: f.error })) }; } };
for await (const line of readline.createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (!line.trim()) continue; let q = {}; try { q = JSON.parse(line); if (!Object.hasOwn(OPS, q.op)) throw new Error('unknown op: ' + q.op); process.stdout.write(JSON.stringify({ id: q.id ?? null, ok: true, result: OPS[q.op](q) }) + '\n'); }
  catch (e) { process.stdout.write(JSON.stringify({ id: q.id ?? null, ok: false, error: { type: e.name, message: e.message } }) + '\n'); }
}
