// 追踪圈参数 "映射号:颜色,…"（如 "1:purple,4:teal"；颜色省略时是 purple）→ { 映射号: 颜色 }。
// MCP 的 render_structure 与命令行的 --hl 共用：写错的一项、不认识的颜色、分子里没有的映射号都要说出来，不悄悄画成别的样子。
import { ChemError } from './smiles.js';
import { COLORS } from './svg.js';

export const HIGHLIGHT_COLORS = Object.keys(COLORS).filter(k => Array.isArray(COLORS[k]));

/**
 * @param {string} text  "映射号:颜色,…"
 * @param {{ atoms: { map?: number }[] }} [mol]  给了就检查映射号在不在分子里
 * @param {{ onMissing?: (message: string, maps: number[]) => void }} [opts]  映射号不在分子里时默认抛错；给了 onMissing 就改为调用它，其余的圈照画
 * @returns {Record<number, string> | undefined}  一项都没有时返回 undefined
 */
export function parseHighlight(text, mol, { onMissing } = {}) {
  const out = {};
  for (const raw of String(text ?? '').split(/[,，]/)) {
    const item = raw.trim();
    if (!item) continue;
    const m = /^(\d+)\s*(?:[:：]\s*(\S*))?$/.exec(item);
    if (!m) throw new ChemError(`追踪圈 “${item}” 看不懂：应写成 映射号:颜色，如 1:purple,4:teal`);
    const color = m[2] || 'purple';
    if (!HIGHLIGHT_COLORS.includes(color)) throw new ChemError(`追踪圈 “${item}” 的颜色 ${color} 不认识：只能是 ${HIGHLIGHT_COLORS.join(' / ')}`);
    out[+m[1]] = color;
  }
  const maps = Object.keys(out).map(Number);
  if (!maps.length) return undefined;
  if (mol) {
    const have = new Set(mol.atoms.map(a => a.map).filter(n => n != null)), missing = maps.filter(n => !have.has(n));
    if (missing.length) {
      const list = [...have].sort((a, b) => a - b);
      const message = `追踪圈的映射号 ${missing.join('、')} 不在分子里；${list.length ? `现有映射号：${list.slice(0, 30).join('、')}${list.length > 30 ? ' 等' : ''}` : '这个 SMILES 没有映射号，要圈的原子写成 [CH3:1] 这样'}`;
      if (!onMissing) throw new ChemError(message);
      onMissing(message, missing);
    }
  }
  return out;
}
