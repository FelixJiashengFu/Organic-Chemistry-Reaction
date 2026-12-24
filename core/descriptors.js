// 分子描述符与化学信息学工具（零依赖纯 JS，供工作台、命令行与 MCP 共用）：
//   - aromaticRings        Hückel 4n+2 芳香环检测（同时支持小写 SMILES 与凯库勒式）
//   - hybridization        逐原子杂化状态（s / sp / sp2 / sp3，含共轭效应）
//   - ertlTPSA             Ertl–Rohde–Selzer (2000) 拓扑极性表面积 TPSA
//   - detectFunctionalGroups  按优先级无歧义识别 30+ 常见有机官能团
//   - predictIR            基于官能团与共轭/环张力环境的特征红外吸收带（教学参考）
//   - estimatePkaSites     酸性/碱性位点及 Evans / Bordwell 参考 pKa 区间（教学参考）
//   - stereocenters        基于 Weisfeiler-Lehman 对称性分析的潜在手性中心与 E/Z 双键
//   - descriptors          综合理化性质、Lipinski 五规则、结构特征汇总
//   - morganFingerprint / compareMolecules  Morgan 圆形指纹、Tanimoto 相似度与结构对比
import { ELEMENTS } from './elements.js';
import { toMol } from './smiles.js';
import { analyze, atomElectrons } from './chem.js';
import { sssr, smallRings } from './layout.js';

const d_asMol = input => (input && input.atoms && input.bonds && input.atoms[0] && 'idx' in input.atoms[0] ? input : toMol(input));
const d_bkey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
const d_round = (v, d = 2) => Math.round(v * 10 ** d) / 10 ** d;

// 每个原子周围的重原子邻居、显式 H、总氢数与重原子键级统计
function d_env(mol) {
  const n = mol.atoms.length;
  const heavyNbs = Array.from({ length: n }, () => []);
  const expHs = Array.from({ length: n }, () => []);
  const bondMap = new Map();
  for (const b of mol.bonds) {
    bondMap.set(d_bkey(b.a, b.b), b);
    const ea = mol.atoms[b.a].el, eb = mol.atoms[b.b].el;
    if (eb === 'H') expHs[b.a].push(b.b);
    else heavyNbs[b.a].push({ j: b.b, el: eb, order: b.order, aromatic: !!b.aromatic, bond: b });
    if (ea === 'H') expHs[b.b].push(b.a);
    else heavyNbs[b.b].push({ j: b.a, el: ea, order: b.order, aromatic: !!b.aromatic, bond: b });
  }
  const totalH = i => (mol.atoms[i].h || 0) + expHs[i].length;
  return { heavyNbs, expHs, bondMap, totalH };
}

// Hückel 4n+2 芳香环检测：
// 1. 候选环为 SSSR 中的 5、6、7 元环；
// 2. 迭代淘汰含环外多重键（C=O、C=S、C=NR、C=CR2）或含非共轭 sp3 原子的环；
// 3. 按单环 π 电子数（5/6/7 元环为 6）或稠合环系总 π 电子数（4n+2）确认芳香性。
// 咖啡因中 5 元咪唑环判为芳香，而 6 元嘧啶二酮因环外 C=O 被淘汰，从而 Ertl TPSA = 58.44。
export function aromaticRings(input) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const rings = sssr(mol).filter(r => r.length >= 5 && r.length <= 7);
  if (!rings.length) return { rings: [], atomSet: new Set(), bondSet: new Set() };

  const active = rings.map(() => true);
  const ringPi = rings.map(() => 0); // 每个环最后一轮算出的 π 电子数（环内双键 1/原子，5 元环供体 2/原子）
  const isDonor5 = (u, ring) => {
    const a = mol.atoms[u];
    const h = env.totalH(u);
    const deg = env.heavyNbs[u].length + h;
    const hasMulti = env.heavyNbs[u].some(nb => nb.order >= 2);
    if (hasMulti) return false;
    if (a.charge === 0 && a.el === 'N' && deg === 3) return true;
    if (a.charge === 0 && (a.el === 'O' || a.el === 'S' || a.el === 'Se' || a.el === 'Te') && deg === 2) return true;
    if (a.charge === -1 && a.el === 'C' && deg === 3 && ring.length === 5) return true;
    return false;
  };
  const isVacant7 = (u, ring) => {
    const a = mol.atoms[u];
    const deg = env.heavyNbs[u].length + env.totalH(u);
    return ring.length === 7 && a.el === 'C' && a.charge === 1 && deg === 3 && !env.heavyNbs[u].some(nb => nb.order >= 2);
  };
  const conjEl = new Set(['C', 'N', 'O', 'S', 'P', 'Se', 'As', 'B', 'Te']);

  for (;;) {
    let changed = false;
    const activeAtoms = new Set();
    const activeBonds = new Set();
    rings.forEach((r, idx) => {
      if (!active[idx]) return;
      for (let k = 0; k < r.length; k++) {
        activeAtoms.add(r[k]);
        activeBonds.add(d_bkey(r[k], r[(k + 1) % r.length]));
      }
    });

    for (let idx = 0; idx < rings.length; idx++) {
      if (!active[idx]) continue;
      const r = rings[idx];
      let ok = true, pi = 0, donors = 0;
      for (const u of r) {
        const a = mol.atoms[u];
        if (!conjEl.has(a.el)) { ok = false; break; }
        // 环外双键/三键（另一端不在活跃环原子中）破坏环内 π 共轭（如环外 C=O、醌、咖啡因嘧啶二酮）
        const exoMulti = env.heavyNbs[u].some(nb => nb.order >= 2 && !activeAtoms.has(nb.j));
        if (exoMulti) { ok = false; break; }
        const hasRingDouble = env.heavyNbs[u].some(nb => nb.order === 2 && activeBonds.has(d_bkey(u, nb.j)));
        if (hasRingDouble) {
          pi += 1;
        } else if (r.length === 5 && isDonor5(u, r)) {
          pi += 2;
          donors += 1;
        } else if (isVacant7(u, r)) {
          pi += 0;
        } else {
          ok = false;
          break;
        }
      }
      ringPi[idx] = ok ? pi : 0;
      // 6 元环必须 6 个原子各出 1π（不允许出现未参与双键的 3 配位 -N-）
      if (ok && r.length === 6 && (pi !== 6 || donors > 0)) ok = false;
      // 5 元环必须 4+2 = 6π，或者与相邻活跃环共轭（如薁 azulene 5+7 稠环每原子均参与环双键）
      if (ok && r.length === 5 && pi !== 6 && !(pi === 5 && donors === 0)) ok = false;
      // 7 元环允许 6π（草鎓）或 7（薁 7 元部分）
      if (ok && r.length === 7 && pi !== 6 && pi !== 7) ok = false;
      if (!ok) { active[idx] = false; changed = true; }
    }
    if (!changed) break;
  }

  // 留下的环分两类：自身就是 4n+2 的“闭合环”（苯、吡啶、吡咯、咪唑、䓬鎓…），
  // 以及只靠稠合豁免留下来的“开放环”（薁的 5 / 7 元环、荧蒽与苊烯里的环戊并环，π 数为 5 或 7）。
  const kept = [];
  rings.forEach((r, i) => { if (active[i]) kept.push({ ring: r, closed: ringPi[i] === 6 }); });

  // 按共用原子聚成稠合体系
  const fuse = list => {
    const out = [];
    for (const item of list) {
      const atoms = new Set(item.ring);
      const merged = { rings: [item], atoms };
      for (const h of out.filter(s => item.ring.some(u => s.atoms.has(u))).slice()) {
        merged.rings.push(...h.rings);
        h.atoms.forEach(u => merged.atoms.add(u));
        out.splice(out.indexOf(h), 1);
      }
      out.push(merged);
    }
    return out;
  };

  // 体系总 π 电子：每个在体系环键双键里的原子出 1π，其余在 5 元环中作为供体出 2π
  const systemPi = s => {
    const sysBonds = new Set();
    for (const it of s.rings) for (let k = 0; k < it.ring.length; k++) sysBonds.add(d_bkey(it.ring[k], it.ring[(k + 1) % it.ring.length]));
    let pi = 0;
    for (const u of s.atoms) {
      if (env.heavyNbs[u].some(nb => nb.order === 2 && sysBonds.has(d_bkey(u, nb.j)))) pi += 1;
      else if (s.rings.some(it => it.ring.length === 5 && it.ring.includes(u) && isDonor5(u, it.ring))) pi += 2;
    }
    return pi;
  };

  // 判定一个稠合体系：
  //  1. 每个环自身都是 4n+2（苯系稠环：萘、蒽、芘、苝、晕苯、苯并[a]芘）→ 整体芳香。
  //     苯系稠环不能用体系总数判：芘 16π、苝 20π、晕苯 24π 都是 4n，但每个六元环各 6π，确实芳香。
  //  2. 否则（含靠豁免留下的 5 / 7 元环）按体系总 π 电子判 4n+2：薁 10π 芳香，戊搭烯 8π、庚搭烯 12π 不芳香。
  //  3. 还不行就丢掉开放环再看剩下的闭合环（荧蒽 = 萘 + 苯，苊烯 = 萘 + 一根普通 C=C）。
  const accepted = [];
  const evaluate = (s, allowSplit) => {
    if (!s.rings.length) return;
    if (s.rings.every(it => it.closed)) { accepted.push(...s.rings); return; }
    const pi = systemPi(s);
    if (pi % 4 === 2 && pi >= 6) { accepted.push(...s.rings); return; }
    if (allowSplit) for (const sub of fuse(s.rings.filter(it => it.closed))) evaluate(sub, false);
  };
  for (const s of fuse(kept)) evaluate(s, true);

  const finalRings = [];
  const atomSet = new Set();
  const bondSet = new Set();
  for (const { ring: r } of accepted) {
    finalRings.push(r);
    for (let k = 0; k < r.length; k++) {
      atomSet.add(r[k]);
      bondSet.add(d_bkey(r[k], r[(k + 1) % r.length]));
    }
  }
  return { rings: finalRings, atomSet, bondSet };
}

// 逐原子杂化状态（'s' | 'sp' | 'sp2' | 'sp3' | null）
export function hybridization(input) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const arom = aromaticRings(mol);
  const hyb = mol.atoms.map((a, i) => {
    if (a.el === 'H') return 's';
    const e = atomElectrons(mol, i);
    if (e.metal) return null;
    const nbs = env.heavyNbs[i];
    if (arom.atomSet.has(i)) return 'sp2';
    // 缺电子平面中心（BH3、碳正离子）
    if ((a.el === 'B' || (a.el === 'C' && a.charge > 0)) && nbs.length + env.totalH(i) <= 3 && (e.unpaired || 0) === 0) return 'sp2';
    // 立体数（VSEPR）= σ 配体（重原子邻居 + 氢）+ 孤对 + 半占轨道，而不是数双键个数：
    // 砜 / 磺酸酯 / 磺酰胺的 S 有两根 S=O 但立体数是 4（sp3），按“两根双键就是 sp”会判成直线形，
    // 连带把 S(=O)(=O)–X 的单键全部排除在可旋转键之外（OCB-06）；真正共线的累积双键
    // （丙二烯、乙烯酮、CO₂、腈、叠氮中心 N⁺）立体数本来就是 2。
    const steric = nbs.length + env.totalH(i) + (e.lonePairs || 0) + (e.unpaired ? 1 : 0);
    if (steric <= 2) return 'sp';
    if (steric === 3) return 'sp2';
    return 'sp3';
  });
  // 共轭杂原子校正：带孤对且经单键连到 sp2 / sp 碳、氮上的 O、N、S 呈现 sp2 特征（酰胺 N、酯 O、酚 O、苯胺 N）。
  // 必须是单键才算供电子共轭：亚砜的 S 只有那根 S=O 连着 sp2 的氧，它本身仍是四面体（sp3）。
  mol.atoms.forEach((a, i) => {
    if (hyb[i] !== 'sp3') return;
    if (a.el !== 'N' && a.el !== 'O' && a.el !== 'S') return;
    const e = atomElectrons(mol, i);
    if (!e.lonePairs) return;
    if (env.heavyNbs[i].some(nb => nb.order === 1 && (hyb[nb.j] === 'sp2' || hyb[nb.j] === 'sp'))) hyb[i] = 'sp2';
  });
  return hyb;
}

// Ertl, Rohde & Selzer (J. Med. Chem. 2000, 43, 3714–3717) TPSA 查表实现
export function ertlTPSA(input, { includeSP = false } = {}) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const arom = aromaticRings(mol);
  const r3 = new Set(smallRings(mol, 3).filter(r => r.length === 3).flat());
  let tpsa = 0;

  for (let i = 0; i < mol.atoms.length; i++) {
    const a = mol.atoms[i];
    const el = a.el;
    if (el !== 'O' && el !== 'N' && (!includeSP || (el !== 'S' && el !== 'P'))) continue;
    const q = a.charge || 0;
    const h = env.totalH(i);
    const nbs = env.heavyNbs[i];
    const isAr = arom.atomSet.has(i);
    let nSingle = 0, nDouble = 0, nTriple = 0, nAromBond = 0;
    for (const nb of nbs) {
      if (arom.bondSet.has(d_bkey(i, nb.j))) nAromBond++;
      else if (nb.order === 1) nSingle++;
      else if (nb.order === 2) nDouble++;
      else if (nb.order === 3) nTriple++;
    }

    if (el === 'O') {
      if (q === 0) {
        if (isAr && nAromBond === 2 && h === 0) tpsa += 13.14;
        else if (nDouble === 1 && nSingle === 0 && h === 0) tpsa += 17.07;
        else if (nSingle === 1 && nDouble === 0 && h === 1) tpsa += 20.23;
        else if (nSingle === 2 && nDouble === 0 && h === 0) tpsa += r3.has(i) ? 12.53 : 9.23;
        else if (nbs.length === 0 && h === 2) tpsa += 31.50;
      } else if (q === -1) {
        if (nSingle === 1 && h === 0) tpsa += 23.06;
        else if (nbs.length === 0 && h === 1) tpsa += 23.06;
      } else if (q === 1) {
        if (nDouble === 1 && nSingle === 1 && h === 0) tpsa += 13.97;
        else if (nDouble === 1 && nSingle === 0 && h === 1) tpsa += 23.06;
        else if (nSingle === 2 && h === 1) tpsa += 16.61;
        else if (nSingle === 1 && h === 2) tpsa += 25.58;
        else if (nbs.length === 0 && h === 3) tpsa += 31.50;
      }
      continue;
    }

    if (el === 'N') {
      if (q === 0) {
        if (isAr) {
          if (nAromBond === 2 && nSingle === 0 && nDouble === 0 && h === 0) tpsa += 12.89;
          else if (nAromBond === 2 && nSingle === 0 && h === 1) tpsa += 15.79;
          else if (nAromBond === 2 && nSingle === 1 && h === 0) tpsa += 4.93;
          else if (nAromBond === 2 && nDouble === 1 && h === 0) tpsa += 8.39;
          else tpsa += 12.89;
        } else if (nTriple === 1 && nSingle === 0 && h === 0) {
          tpsa += 23.79;
        } else if (nDouble === 2 && nSingle === 1 && h === 0) {
          tpsa += 11.68; // 五价硝基写法 O=N(=O)-
        } else if (nDouble === 2 && nSingle === 0 && h === 0) {
          tpsa += 13.60;
        } else if (nDouble === 1 && nSingle === 1 && h === 0) {
          tpsa += 12.36;
        } else if (nDouble === 1 && nSingle === 0 && h === 1) {
          tpsa += 23.85;
        } else if (r3.has(i) && nSingle === 2 && h === 1) {
          tpsa += 21.94;
        } else if (r3.has(i) && nSingle === 3 && h === 0) {
          tpsa += 3.01;
        } else if (nSingle === 1 && nDouble === 0 && h === 2) {
          tpsa += 26.02;
        } else if (nSingle === 2 && nDouble === 0 && h === 1) {
          tpsa += 12.03;
        } else if (nSingle === 3 && nDouble === 0 && h === 0) {
          tpsa += 3.24;
        } else if (nbs.length === 0 && h === 3) {
          tpsa += 35.25;
        }
      } else if (q === 1) {
        if (isAr) {
          if (nAromBond >= 2 && h === 1) tpsa += 14.14;
          else tpsa += 3.88;
        } else if (nSingle === 4 && h === 0) {
          tpsa += 0.00;
        } else if (nTriple === 1 && nSingle === 1 && h === 0) {
          tpsa += 4.36;
        } else if (nDouble === 1 && nSingle === 2 && h === 0) {
          tpsa += 3.01; // 硝基 [N+](=O)[O-] / 亚胺鎓
        } else if (nDouble === 2 && nSingle === 0 && h === 0) {
          tpsa += 3.01; // 叠氮中心 [N+]
        } else if (nDouble === 1 && nSingle === 1 && h === 1) {
          tpsa += 13.97;
        } else if (nDouble === 1 && nSingle === 0 && h === 2) {
          tpsa += 25.59;
        } else if (nSingle === 3 && h === 1) {
          tpsa += 4.44;
        } else if (nSingle === 2 && h === 2) {
          tpsa += 16.61;
        } else if (nSingle === 1 && h === 3) {
          tpsa += 27.64;
        } else if (nbs.length === 0 && h === 4) {
          tpsa += 35.25;
        }
      } else if (q === -1) {
        if (nDouble === 1 && h === 0) tpsa += 12.36;
        else if (nSingle === 2 && h === 0) tpsa += 12.03;
        else if (nSingle === 1 && h === 1) tpsa += 26.02;
      }
      continue;
    }

    if (el === 'S' && includeSP) {
      if (isAr) tpsa += nDouble === 1 ? 21.70 : 28.24;
      else if (nDouble === 2 && nSingle === 2) tpsa += 8.38;
      else if (nDouble === 1 && nSingle === 2) tpsa += 19.21;
      else if (nDouble === 1 && nSingle === 0) tpsa += 32.09;
      else if (nSingle === 2 && h === 0) tpsa += 25.30;
      else if (nSingle === 1 && h === 1) tpsa += 38.80;
    }

    if (el === 'P' && includeSP) {
      if (nDouble === 1 && nSingle === 3 && h === 0) tpsa += 9.81;
      else if (nDouble === 1 && nSingle === 2 && h === 1) tpsa += 23.47;
      else if (nDouble === 1 && nSingle === 1 && h === 0) tpsa += 34.14;
      else if (nSingle === 3 && h === 0) tpsa += 13.59;
    }
  }
  return d_round(tpsa, 2);
}

const D_FG_META = {
  carboxylic_acid: { zh: '羧酸', en: 'carboxylic acid' },
  carboxylate: { zh: '羧酸根', en: 'carboxylate' },
  anhydride: { zh: '酸酐', en: 'carboxylic anhydride' },
  acyl_halide: { zh: '酰卤', en: 'acyl halide' },
  ester: { zh: '酯（或内酯）', en: 'ester / lactone' },
  amide: { zh: '酰胺（或内酰胺）', en: 'amide / lactam' },
  aldehyde: { zh: '醛', en: 'aldehyde' },
  ketone: { zh: '酮', en: 'ketone' },
  conjugated_carbonyl: { zh: 'α,β-不饱和 / 共轭羰基', en: 'conjugated carbonyl' },
  hemiacetal_acetal: { zh: '缩醛 / 半缩醛', en: 'acetal / hemiacetal' },
  phenol: { zh: '酚羟基', en: 'phenol' },
  alcohol: { zh: '醇羟基', en: 'alcohol' },
  epoxide: { zh: '环氧化物', en: 'epoxide' },
  ether: { zh: '醚', en: 'ether' },
  nitro: { zh: '硝基', en: 'nitro' },
  nitrile: { zh: '腈基', en: 'nitrile' },
  azide: { zh: '叠氮基', en: 'azide' },
  oxime: { zh: '肟', en: 'oxime' },
  imine: { zh: '亚胺', en: 'imine' },
  aniline: { zh: '芳胺', en: 'arylamine / aniline' },
  amine_primary: { zh: '伯胺', en: 'primary amine' },
  amine_secondary: { zh: '仲胺', en: 'secondary amine' },
  amine_tertiary: { zh: '叔胺', en: 'tertiary amine' },
  quaternary_ammonium: { zh: '季铵离子', en: 'quaternary ammonium' },
  sulfonic_acid: { zh: '磺酸 / 磺酸根', en: 'sulfonic acid / sulfonate' },
  sulfone: { zh: '砜', en: 'sulfone' },
  sulfoxide: { zh: '亚砜', en: 'sulfoxide' },
  thiol: { zh: '硫醇', en: 'thiol' },
  thioether: { zh: '硫醚', en: 'thioether' },
  phosphate: { zh: '磷酸 / 磷酸酯', en: 'phosphate' },
  aromatic_ring: { zh: '芳香环', en: 'aromatic ring' },
  alkene: { zh: '烯烃 C=C', en: 'alkene' },
  alkyne: { zh: '炔烃 C≡C', en: 'alkyne' },
  aryl_halide: { zh: '芳卤', en: 'aryl halide' },
  alkyl_halide: { zh: '卤代烷', en: 'alkyl halide' },
};

// 按优先级无歧义识别官能团（避免羧酸重复报酮/醇、酯重复报酮/醚、酰胺重复报酮/胺、硝基重复报胺）
export function detectFunctionalGroups(input) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const arom = aromaticRings(mol);
  const r3 = smallRings(mol, 3).filter(r => r.length === 3);
  const haloSet = new Set(['F', 'Cl', 'Br', 'I']);
  const groups = [];
  const push = (id, atomList, note) => {
    let g = groups.find(x => x.id === id);
    if (!g) {
      const m = D_FG_META[id];
      g = { id, zh: m.zh, en: m.en, count: 0, atoms: [], ...(note ? { notes: [] } : {}) };
      groups.push(g);
    }
    g.count++;
    g.atoms.push(atomList);
    if (note) { g.notes = g.notes || []; if (!g.notes.includes(note)) g.notes.push(note); }
  };

  // 已归属于复合官能团的氧/氮/卤素/硫/碳，防止下游重复匹配
  const usedO = new Set();
  const usedN = new Set();
  const usedHal = new Set();
  const usedS = new Set();
  const usedP = new Set();
  const carbonylC = new Set();

  // 1. 芳香环
  for (const r of arom.rings) push('aromatic_ring', [...r]);

  // 2. 磷酸 / 磺酸 / 砜 / 亚砜（先占位氧，避免报成羟基/醚）
  mol.atoms.forEach((a, i) => {
    const nbs = env.heavyNbs[i];
    if (a.el === 'S') {
      const dblO = nbs.filter(nb => nb.el === 'O' && nb.order === 2);
      const sglO = nbs.filter(nb => nb.el === 'O' && nb.order === 1);
      if (dblO.length === 2 && sglO.length >= 1) {
        usedS.add(i);
        dblO.forEach(x => usedO.add(x.j));
        sglO.forEach(x => usedO.add(x.j));
        push('sulfonic_acid', [i, ...dblO.map(x => x.j), ...sglO.map(x => x.j)]);
      } else if (dblO.length === 2 && nbs.every(nb => nb.el === 'C' || nb.el === 'O')) {
        usedS.add(i);
        dblO.forEach(x => usedO.add(x.j));
        push('sulfone', [i, ...dblO.map(x => x.j)]);
      } else if (dblO.length === 1 && nbs.length === 3) {
        usedS.add(i);
        usedO.add(dblO[0].j);
        push('sulfoxide', [i, dblO[0].j]);
      }
    }
    if (a.el === 'P') {
      const dblO = nbs.filter(nb => nb.el === 'O' && nb.order === 2);
      const sglO = nbs.filter(nb => nb.el === 'O' && nb.order === 1);
      if (dblO.length === 1 && sglO.length >= 2) {
        usedP.add(i);
        dblO.forEach(x => usedO.add(x.j));
        sglO.forEach(x => usedO.add(x.j));
        push('phosphate', [i, ...dblO.map(x => x.j), ...sglO.map(x => x.j)]);
      }
    }
  });

  // 3. 硝基 & 叠氮（必须在胺/亚胺前匹配）
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'N') return;
    const nbs = env.heavyNbs[i];
    const oDbl = nbs.filter(nb => nb.el === 'O' && nb.order === 2);
    const oNeg = nbs.filter(nb => nb.el === 'O' && nb.order === 1 && mol.atoms[nb.j].charge === -1 && env.heavyNbs[nb.j].length === 1);
    if ((a.charge === 1 && oDbl.length === 1 && oNeg.length === 1) || (a.charge === 0 && oDbl.length === 2)) {
      usedN.add(i);
      [...oDbl, ...oNeg].forEach(x => usedO.add(x.j));
      push('nitro', [i, ...oDbl.map(x => x.j), ...oNeg.map(x => x.j)]);
    } else if (a.charge === 1 && nbs.length === 2 && nbs.every(nb => nb.el === 'N' && nb.order === 2)) {
      usedN.add(i);
      nbs.forEach(nb => usedN.add(nb.j));
      push('azide', [i, ...nbs.map(x => x.j)]);
    }
  });

  // 4. 酸酐（O–C(=O)–O 桥连两个酰基）
  mol.atoms.forEach((a, oIdx) => {
    if (a.el !== 'O' || usedO.has(oIdx) || env.totalH(oIdx) !== 0) return;
    const nbs = env.heavyNbs[oIdx];
    if (nbs.length !== 2 || nbs.some(nb => nb.order !== 1 || nb.el !== 'C')) return;
    const c1 = nbs[0].j, c2 = nbs[1].j;
    const co1 = env.heavyNbs[c1].find(nb => nb.el === 'O' && nb.order === 2);
    const co2 = env.heavyNbs[c2].find(nb => nb.el === 'O' && nb.order === 2);
    if (co1 && co2) {
      usedO.add(oIdx); usedO.add(co1.j); usedO.add(co2.j);
      carbonylC.add(c1); carbonylC.add(c2);
      push('anhydride', [c1, co1.j, oIdx, c2, co2.j]);
    }
  });

  // 5. 其余酰基/羰基家族（羧酸、羧酸根、酰卤、酯、酰胺、醛、酮）
  mol.atoms.forEach((a, cIdx) => {
    if (a.el !== 'C' || carbonylC.has(cIdx)) return;
    const nbs = env.heavyNbs[cIdx];
    const dblO = nbs.find(nb => nb.el === 'O' && nb.order === 2 && !usedO.has(nb.j));
    if (!dblO) return;
    carbonylC.add(cIdx);
    usedO.add(dblO.j);

    const others = nbs.filter(nb => nb.j !== dblO.j);
    const sglO = others.filter(nb => nb.el === 'O' && nb.order === 1 && !usedO.has(nb.j));
    const sglN = others.filter(nb => nb.el === 'N' && nb.order === 1 && !usedN.has(nb.j));
    const sglHal = others.filter(nb => haloSet.has(nb.el) && nb.order === 1);
    const h = env.totalH(cIdx);

    // 判断羰基碳是否连接共轭 C=C 或芳环
    const conjNeighbor = others.find(nb =>
      nb.el === 'C' && (arom.atomSet.has(nb.j) || env.heavyNbs[nb.j].some(x => x.j !== cIdx && x.el === 'C' && x.order === 2))
    );

    if (sglO.length >= 1) {
      const o2 = sglO[0].j;
      const o2Heavy = env.heavyNbs[o2].length;
      if (mol.atoms[o2].charge === -1 && o2Heavy === 1) {
        usedO.add(o2);
        push('carboxylate', [cIdx, dblO.j, o2]);
      } else if (o2Heavy === 1 && env.totalH(o2) === 1) {
        usedO.add(o2);
        push('carboxylic_acid', [cIdx, dblO.j, o2], conjNeighbor ? '共轭羧酸' : undefined);
      } else if (o2Heavy === 2 && env.totalH(o2) === 0) {
        usedO.add(o2);
        const inRing = sssr(mol).some(r => r.includes(cIdx) && r.includes(o2));
        push('ester', [cIdx, dblO.j, o2], inRing ? '内酯 lactone' : conjNeighbor ? '共轭酯' : undefined);
      }
    } else if (sglHal.length >= 1) {
      usedHal.add(sglHal[0].j);
      push('acyl_halide', [cIdx, dblO.j, sglHal[0].j]);
    } else if (sglN.length >= 1) {
      const nIdx = sglN[0].j;
      usedN.add(nIdx);
      const inRing = sssr(mol).some(r => r.includes(cIdx) && r.includes(nIdx));
      push('amide', [cIdx, dblO.j, nIdx], inRing ? '内酰胺 lactam' : undefined);
    } else if (h >= 1) {
      push('aldehyde', [cIdx, dblO.j], conjNeighbor ? '共轭醛' : undefined);
    } else {
      const r4 = sssr(mol).find(r => r.includes(cIdx) && r.length <= 5);
      push('ketone', [cIdx, dblO.j], r4 ? `${r4.length}元环酮` : conjNeighbor ? '共轭酮' : undefined);
    }

    if (conjNeighbor && sglHal.length === 0) {
      push('conjugated_carbonyl', [cIdx, dblO.j, conjNeighbor.j]);
    }
  });

  // 6. 缩醛 / 半缩醛（同一个 sp3 C 连着两个 -O-）
  const acetalC = new Set();
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'C' || carbonylC.has(i)) return;
    const oNbs = env.heavyNbs[i].filter(nb => nb.el === 'O' && nb.order === 1 && !usedO.has(nb.j) && !arom.atomSet.has(nb.j));
    if (oNbs.length >= 2 && env.heavyNbs[i].every(nb => nb.order === 1)) {
      acetalC.add(i);
      oNbs.forEach(nb => usedO.add(nb.j));
      push('hemiacetal_acetal', [i, ...oNbs.map(nb => nb.j)]);
    }
  });

  // 7. 环氧化物（三元含氧环）
  for (const r of r3) {
    const oIdx = r.find(u => mol.atoms[u].el === 'O' && !usedO.has(u));
    if (oIdx != null && r.filter(u => mol.atoms[u].el === 'C').length === 2) {
      usedO.add(oIdx);
      push('epoxide', [...r]);
    }
  }

  // 8. 剩余含氧：酚、醇、醚
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'O' || usedO.has(i) || arom.atomSet.has(i)) return;
    const nbs = env.heavyNbs[i];
    const h = env.totalH(i);
    if (a.charge === 0 && nbs.length === 1 && nbs[0].order === 1 && h === 1 && nbs[0].el === 'C') {
      const cIdx = nbs[0].j;
      if (arom.atomSet.has(cIdx)) {
        usedO.add(i);
        push('phenol', [cIdx, i]);
      } else if (!carbonylC.has(cIdx)) {
        usedO.add(i);
        const degC = env.heavyNbs[cIdx].filter(x => x.el === 'C').length;
        const kind = degC === 1 || degC === 0 ? '伯醇 1°' : degC === 2 ? '仲醇 2°' : '叔醇 3°';
        push('alcohol', [cIdx, i], kind);
      }
    } else if (a.charge === 0 && nbs.length === 2 && nbs.every(nb => nb.order === 1 && nb.el === 'C') && h === 0) {
      usedO.add(i);
      push('ether', [nbs[0].j, i, nbs[1].j]);
    }
  });

  // 9. 剩余含氮：腈、肟、亚胺、芳胺、伯/仲/叔胺、季铵
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'N' || usedN.has(i) || arom.atomSet.has(i)) return;
    const nbs = env.heavyNbs[i];
    const h = env.totalH(i);
    const triC = nbs.find(nb => nb.el === 'C' && nb.order === 3);
    if (triC && nbs.length === 1) {
      usedN.add(i);
      push('nitrile', [triC.j, i]);
      return;
    }
    const dblC = nbs.find(nb => nb.el === 'C' && nb.order === 2);
    if (dblC) {
      const sglO = nbs.find(nb => nb.el === 'O' && nb.order === 1 && !usedO.has(nb.j));
      if (sglO) {
        usedN.add(i); usedO.add(sglO.j);
        push('oxime', [dblC.j, i, sglO.j]);
      } else {
        usedN.add(i);
        push('imine', [dblC.j, i]);
      }
      return;
    }
    if (a.charge === 1 && nbs.length === 4 && nbs.every(nb => nb.order === 1)) {
      usedN.add(i);
      push('quaternary_ammonium', [i]);
      return;
    }
    if (a.charge === 0 && nbs.every(nb => nb.order === 1 && nb.el === 'C')) {
      usedN.add(i);
      if (nbs.some(nb => arom.atomSet.has(nb.j))) push('aniline', [i, ...nbs.map(x => x.j)]);
      else if (nbs.length === 1 && h === 2) push('amine_primary', [i, nbs[0].j]);
      else if (nbs.length === 2 && h === 1) push('amine_secondary', [i, ...nbs.map(x => x.j)]);
      else if (nbs.length === 3 && h === 0) push('amine_tertiary', [i, ...nbs.map(x => x.j)]);
    }
  });

  // 10. 硫醇 / 硫醚
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'S' || usedS.has(i) || arom.atomSet.has(i) || a.charge !== 0) return;
    const nbs = env.heavyNbs[i];
    const h = env.totalH(i);
    if (nbs.length === 1 && nbs[0].order === 1 && h === 1) push('thiol', [nbs[0].j, i]);
    else if (nbs.length === 2 && nbs.every(nb => nb.order === 1) && h === 0) push('thioether', [nbs[0].j, i, nbs[1].j]);
  });

  // 11. 烯烃、炔烃与卤代烃
  for (const b of mol.bonds) {
    if (arom.bondSet.has(d_bkey(b.a, b.b))) continue;
    const A = mol.atoms[b.a], B = mol.atoms[b.b];
    if (A.el === 'C' && B.el === 'C') {
      if (b.order === 2) push('alkene', [b.a, b.b]);
      else if (b.order === 3) {
        const term = env.totalH(b.a) > 0 || env.totalH(b.b) > 0;
        push('alkyne', [b.a, b.b], term ? '末端炔' : '内部炔');
      }
    }
  }
  mol.atoms.forEach((a, i) => {
    if (!haloSet.has(a.el) || usedHal.has(i)) return;
    const nbs = env.heavyNbs[i];
    if (nbs.length === 1 && nbs[0].el === 'C' && nbs[0].order === 1) {
      usedHal.add(i);
      if (arom.atomSet.has(nbs[0].j)) push('aryl_halide', [nbs[0].j, i]);
      else push('alkyl_halide', [nbs[0].j, i]);
    }
  });

  return groups;
}

// 教学参考红外特征吸收带（基于官能团与共轭/环张力环境）
export function predictIR(input) {
  const mol = d_asMol(input);
  const fgs = detectFunctionalGroups(mol);
  const byId = new Map(fgs.map(g => [g.id, g]));
  const bands = [];
  const add = (peak, range, mode, group, shape, note) => bands.push({ peak, range, mode, group, shape, ...(note ? { note } : {}) });

  if (byId.has('carboxylic_acid')) {
    const conj = (byId.get('carboxylic_acid').notes || []).includes('共轭羧酸');
    add(2950, '2500–3300 cm⁻¹', 'O–H 伸缩（二聚体氢键）', '羧酸', '极宽强峰（掩盖 C–H）');
    add(conj ? 1695 : 1712, conj ? '1680–1710 cm⁻¹' : '1700–1725 cm⁻¹', 'C=O 伸缩', '羧酸', '强尖峰', conj ? '共轭降低波数' : undefined);
    add(1260, '1210–1320 cm⁻¹', 'C–O 伸缩', '羧酸', '强峰');
  }
  if (byId.has('alcohol')) {
    add(3350, '3200–3550 cm⁻¹', 'O–H 伸缩（氢键缔合）', '醇', '宽强峰（稀溶液游离 ~3620 cm⁻¹）');
    add(1080, '1020–1200 cm⁻¹', 'C–O 伸缩', '醇', '中强峰');
  }
  if (byId.has('phenol')) {
    add(3350, '3200–3550 cm⁻¹', '酚 O–H 伸缩', '酚', '宽强峰');
    add(1230, '1180–1260 cm⁻¹', '芳基 C–O 伸缩', '酚', '强峰（比脂肪醇更高波数）');
  }
  if (byId.has('anhydride')) {
    add(1815, '1800–1830 cm⁻¹', 'C=O 反对称伸缩', '酸酐', '强双峰（高频）');
    add(1750, '1740–1775 cm⁻¹', 'C=O 对称伸缩', '酸酐', '强双峰（低频）');
  }
  if (byId.has('acyl_halide')) add(1800, '1785–1815 cm⁻¹', 'C=O 伸缩', '酰卤', '极强尖峰（卤素吸电子升高波数）');
  if (byId.has('ester')) {
    const notes = byId.get('ester').notes || [];
    const lac = notes.includes('内酯 lactone'), conj = notes.includes('共轭酯');
    add(lac ? 1770 : conj ? 1722 : 1740, lac ? '1735–1780 cm⁻¹' : conj ? '1715–1730 cm⁻¹' : '1735–1750 cm⁻¹', 'C=O 伸缩', '酯 / 内酯', '强尖峰');
    add(1200, '1050–1300 cm⁻¹', 'C–O 伸缩（两峰）', '酯', '强峰');
  }
  if (byId.has('amide')) {
    add(1660, '1630–1690 cm⁻¹', '酰胺 I 带（C=O 伸缩）', '酰胺', '强峰（氮孤对共轭明显降低波数）');
    const env = d_env(mol);
    const hasNH2 = byId.get('amide').atoms.some(a => env.totalH(a[2]) === 2);
    const hasNH = byId.get('amide').atoms.some(a => env.totalH(a[2]) === 1);
    if (hasNH2) add(3350, '3180–3500 cm⁻¹', 'N–H 伸缩', '伯酰胺', '双峰');
    else if (hasNH) add(3300, '3250–3450 cm⁻¹', 'N–H 伸缩', '仲酰胺', '单峰');
  }
  if (byId.has('aldehyde')) {
    const conj = (byId.get('aldehyde').notes || []).includes('共轭醛');
    add(conj ? 1690 : 1728, conj ? '1680–1705 cm⁻¹' : '1720–1740 cm⁻¹', 'C=O 伸缩', '醛', '强尖峰');
    add(2725, '2700–2750 & 2800–2850 cm⁻¹', '醛基 C–H Fermi 双峰', '醛', '中弱双峰（特征鉴别峰）');
  }
  if (byId.has('ketone')) {
    const notes = byId.get('ketone').notes || [];
    const conj = notes.includes('共轭酮');
    const r4 = notes.find(x => x.startsWith('4元'));
    const r5 = notes.find(x => x.startsWith('5元'));
    const pk = r4 ? 1780 : r5 ? 1745 : conj ? 1680 : 1715;
    const rg = r4 ? '1770–1790 cm⁻¹' : r5 ? '1740–1755 cm⁻¹' : conj ? '1665–1695 cm⁻¹' : '1705–1725 cm⁻¹';
    add(pk, rg, 'C=O 伸缩', '酮', '强尖峰', r4 || r5 ? '环张力升高波数' : conj ? '共轭降低波数' : undefined);
  }
  if (byId.has('nitrile')) add(2240, '2210–2260 cm⁻¹', 'C≡N 伸缩', '腈', '中强尖峰（共轭偏向低波数）');
  if (byId.has('alkyne')) {
    const notes = byId.get('alkyne').notes || [];
    if (notes.includes('末端炔')) add(3300, '3260–3330 cm⁻¹', '≡C–H 伸缩', '末端炔', '强尖峰');
    add(2120, '2100–2260 cm⁻¹', 'C≡C 伸缩', '炔烃', notes.includes('内部炔') ? '极弱峰（若高度对称则红外非活性）' : '弱–中尖峰');
  }
  if (byId.has('nitro')) {
    add(1535, '1515–1560 cm⁻¹', 'N–O 反对称伸缩', '硝基', '强峰');
    add(1355, '1335–1380 cm⁻¹', 'N–O 对称伸缩', '硝基', '强峰');
  }
  if (byId.has('amine_primary') || byId.has('aniline')) add(3380, '3300–3500 cm⁻¹', 'N–H 伸缩', '伯胺 / 芳胺', '中弱双峰（不对称 + 对称）');
  if (byId.has('amine_secondary')) add(3330, '3300–3450 cm⁻¹', 'N–H 伸缩', '仲胺', '中弱单峰');
  if (byId.has('alkene')) add(1650, '1620–1680 cm⁻¹', 'C=C 伸缩', '烯烃', '中–弱峰（对称取代可能红外非活性）');
  if (byId.has('aromatic_ring')) {
    add(1590, '1580–1610 & 1450–1500 cm⁻¹', '芳环骨架 C=C 伸缩', '芳香环', '中–强成组峰');
  }
  if (byId.has('ether') || byId.has('ester')) add(1120, '1050–1150 cm⁻¹', 'C–O–C 伸缩', '醚 / 酯', '强峰');

  bands.sort((a, b) => b.peak - a.peak);
  return {
    layer: 'schematic',
    note: '教学参考红外区间（基于官能团与共轭/环张力经验规律，参考 CHMB42 Lecture 4 与 Silverstein；非量子化学计算或实测谱图）。',
    bands,
  };
}

// 文献教学参考 pKa / pKaH 范围（Evans / Bordwell 表）
export function estimatePkaSites(input) {
  const mol = d_asMol(input);
  const fgs = detectFunctionalGroups(mol);
  const byId = new Map(fgs.map(g => [g.id, g]));
  const env = d_env(mol);
  const sites = [];
  if (byId.has('sulfonic_acid')) sites.push({ role: 'acid', group: '磺酸 –SO₃H', pkaWater: '−7 to −1', note: '强有机酸' });
  if (byId.has('carboxylic_acid')) sites.push({ role: 'acid', group: '羧酸 –COOH', pkaWater: '3.5–5.0', pkaDmso: '10–13', note: '吸电子基或邻位效应可进一步降低' });
  if (byId.has('phenol')) sites.push({ role: 'acid', group: '酚 Ar–OH', pkaWater: '9.5–10.5', pkaDmso: '16–18', note: '对/邻位强吸电子基（如 –NO₂）可降至 4–7' });
  if (byId.has('thiol')) sites.push({ role: 'acid', group: '硫醇 R–SH', pkaWater: '10–11', pkaDmso: '17', note: 'S 半径大、共轭碱软，比醇强约 5 个数量级' });
  if (byId.has('alcohol')) sites.push({ role: 'acid', group: '醇 R–OH', pkaWater: '15–18', pkaDmso: '29–32' });
  if (byId.has('aldehyde') || byId.has('ketone')) {
    const cands = [...(byId.get('aldehyde')?.atoms || []), ...(byId.get('ketone')?.atoms || [])];
    let hasBetaDicarbonyl = false, hasAlphaH = false;
    for (const [cIdx] of cands) {
      for (const nb of env.heavyNbs[cIdx]) {
        if (nb.el !== 'C' || nb.order !== 1) continue;
        const aH = env.totalH(nb.j);
        if (aH > 0) {
          hasAlphaH = true;
          const secondCO = env.heavyNbs[nb.j].some(x => x.j !== cIdx && x.el === 'C' && env.heavyNbs[x.j].some(y => y.el === 'O' && y.order === 2));
          if (secondCO) hasBetaDicarbonyl = true;
        }
      }
    }
    if (hasBetaDicarbonyl) sites.push({ role: 'acid', group: 'β-二羰基 α–C–H', pkaWater: '9–11', pkaDmso: '11–14', note: '两个羰基共同离域负电荷' });
    else if (hasAlphaH) sites.push({ role: 'acid', group: '醛/酮 α–C–H', pkaWater: '17–20', pkaDmso: '24–27' });
  }
  if (byId.has('ester')) {
    const hasAlpha = byId.get('ester').atoms.some(([cIdx]) => env.heavyNbs[cIdx].some(nb => nb.el === 'C' && nb.order === 1 && env.totalH(nb.j) > 0));
    if (hasAlpha) sites.push({ role: 'acid', group: '酯 α–C–H', pkaWater: '≈ 25', pkaDmso: '29–31' });
  }
  if (byId.has('alkyne') && (byId.get('alkyne').notes || []).includes('末端炔')) {
    sites.push({ role: 'acid', group: '末端炔 ≡C–H', pkaWater: '≈ 25', pkaDmso: '28–29', note: 'sp 碳电负性高，可被 NaNH₂ 或 RLi 拔氢' });
  }
  if (byId.has('amine_primary') || byId.has('amine_secondary') || byId.has('amine_tertiary')) {
    sites.push({ role: 'base', group: '脂肪胺共轭酸 RNH₃⁺ / R₂NH₂⁺ / R₃NH⁺', pkaWater: '9.5–11.0 (pKaH)', note: '孤对电子呈明显碱性' });
  }
  if (byId.has('aniline')) {
    sites.push({ role: 'base', group: '芳胺共轭酸 ArNH₃⁺', pkaWater: '4.0–5.0 (pKaH)', note: '孤对电子与苯环共轭，碱性远弱于脂肪胺' });
  }
  const hasPyridineN = mol.atoms.some((a, i) => a.el === 'N' && a.charge === 0 && aromaticRings(mol).atomSet.has(i) && env.totalH(i) === 0 && env.heavyNbs[i].length === 2);
  if (hasPyridineN) sites.push({ role: 'base', group: '吡啶型芳环 N 共轭酸', pkaWater: '≈ 5.2 (pKaH)', note: 'sp² 轨道孤对电子未参与芳香 π 六隅体' });

  return {
    layer: 'schematic',
    note: '参考值取自 Evans / Bordwell 有机酸碱表（25 °C），用于官能团级定性比较；具体取代基效应需结合诱导/共轭/溶剂综合判断。',
    sites,
  };
}

// Weisfeiler-Lehman 颜色细化（忽略显式/隐式氢差异）
function d_wlColors(mol, env) {
  const heavy = [];
  const toHIdx = new Map();
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'H') { toHIdx.set(i, heavy.length); heavy.push(i); }
  });
  const arom = aromaticRings(mol);
  const ringMembership = new Array(mol.atoms.length).fill(0);
  for (const r of sssr(mol)) for (const u of r) ringMembership[u]++;

  let colors = heavy.map(i => {
    const a = mol.atoms[i];
    return `${a.el}|${a.charge}|${env.totalH(i)}|${env.heavyNbs[i].length}|${arom.atomSet.has(i) ? 1 : 0}|${ringMembership[i]}`;
  });
  const hashStr = s => {
    let h = 2166136261;
    for (let k = 0; k < s.length; k++) { h ^= s.charCodeAt(k); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  };
  for (let round = 0; round < 8; round++) {
    const next = heavy.map((i, hi) => {
      const nbSig = env.heavyNbs[i]
        .map(nb => `${nb.order}:${colors[toHIdx.get(nb.j)]}`)
        .sort()
        .join(',');
      return hashStr(`${colors[hi]}|${nbSig}`);
    });
    if (next.every((c, idx) => c === colors[idx])) break;
    colors = next;
  }
  const colorOfAtom = i => (mol.atoms[i].el === 'H' ? 'H' : colors[toHIdx.get(i)]);
  return { heavy, toHIdx, colors, colorOfAtom };
}

// 潜在手性中心与顺反 E/Z 双键（纯拓扑对称性判定）
export function stereocenters(input) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const hyb = hybridization(mol);
  const wl = d_wlColors(mol, env);
  const small = new Set(sssr(mol).filter(r => r.length <= 7).map(r => r.map((u, k) => d_bkey(u, r[(k + 1) % r.length]))).flat());

  const chiralCandidates = [];
  mol.atoms.forEach((a, i) => {
    if (a.el !== 'C' || hyb[i] !== 'sp3' || a.charge !== 0) return;
    const h = env.totalH(i);
    if (h > 1) return;
    const heavy = env.heavyNbs[i];
    if (heavy.length + h !== 4) return;
    const cols = new Set(heavy.map(nb => wl.colorOfAtom(nb.j)));
    if (cols.size === heavy.length) chiralCandidates.push(i);
  });

  const ezCandidates = [];
  for (const b of mol.bonds) {
    if (b.order !== 2 || b.aromatic || small.has(d_bkey(b.a, b.b))) continue;
    const A = mol.atoms[b.a], B = mol.atoms[b.b];
    if (A.el !== 'C' || B.el !== 'C') continue;
    const sideDistinct = (u, other) => {
      const h = env.totalH(u);
      const others = env.heavyNbs[u].filter(nb => nb.j !== other);
      if (others.length + h !== 2) return false;
      if (h === 2) return false;
      if (h === 1) return others.length === 1;
      return wl.colorOfAtom(others[0].j) !== wl.colorOfAtom(others[1].j);
    };
    if (sideDistinct(b.a, b.b) && sideDistinct(b.b, b.a)) ezCandidates.push([b.a, b.b]);
  }

  return {
    chiralCandidates,
    ezCandidates,
    totalStereocenters: chiralCandidates.length + ezCandidates.length,
    note: '基于拓扑等价类（Weisfeiler–Lehman）判定潜在四面体手性中心与非小环 E/Z 双键（不含 SMILES @/\\ 手性指定解析）。',
  };
}

// 综合描述符（含 Lipinski / Veber 类药性与官能团 / IR / pKa / 立体中心）
export function descriptors(input) {
  const mol = d_asMol(input);
  const a = analyze(mol);
  const env = d_env(mol);
  const arom = aromaticRings(mol);
  const hyb = hybridization(mol);
  const rings = sssr(mol);
  const fgs = detectFunctionalGroups(mol);
  const ir = predictIR(mol);
  const pka = estimatePkaSites(mol);
  const stereo = stereocenters(mol);
  const tpsa = ertlTPSA(mol);

  let heavyAtoms = 0, carbonCount = 0, sp3Carbons = 0, hbd = 0, hba = 0;
  mol.atoms.forEach((at, i) => {
    if (at.el === 'H') return;
    heavyAtoms++;
    if (at.el === 'C') {
      carbonCount++;
      if (hyb[i] === 'sp3') sp3Carbons++;
    }
    if (at.el === 'N' || at.el === 'O') {
      hba++;
      if (env.totalH(i) >= 1) hbd++;
    }
  });

  // 酰胺 C-N 键集合（部分双键性质，不计入可旋转键）
  const amideCN = new Set();
  for (const g of fgs) if (g.id === 'amide') for (const [cIdx, , nIdx] of g.atoms) {
    amideCN.add(d_bkey(cIdx, nIdx));
  }
  const ringBondSet = new Set();
  for (const r of rings) for (let k = 0; k < r.length; k++) ringBondSet.add(d_bkey(r[k], r[(k + 1) % r.length]));
  let rotatableBonds = 0;
  for (const b of mol.bonds) {
    if (b.order !== 1) continue;
    const A = mol.atoms[b.a], B = mol.atoms[b.b];
    if (A.el === 'H' || B.el === 'H') continue;
    const k = d_bkey(b.a, b.b);
    if (ringBondSet.has(k) || amideCN.has(k)) continue;
    if (env.heavyNbs[b.a].length < 2 || env.heavyNbs[b.b].length < 2) continue;
    if (hyb[b.a] === 'sp' || hyb[b.b] === 'sp') continue;
    rotatableBonds++;
  }

  const fsp3 = carbonCount ? d_round(sp3Carbons / carbonCount, 3) : 0;
  return {
    formula: a.formula,
    display: a.display,
    molecularWeight: a.molecularWeight,
    monoisotopicMass: a.monoisotopicMass,
    unsaturation: a.unsaturation,
    heavyAtoms,
    carbonCount,
    sp3Carbons,
    fsp3,
    ringCount: rings.length,
    aromaticRingCount: arom.rings.length,
    hbd,
    hba,
    rotatableBonds,
    tpsa,
    lipinski: {
      mwOk: a.molecularWeight <= 500,
      hbdOk: hbd <= 5,
      hbaOk: hba <= 10,
      tpsaOk: tpsa <= 140,
      rotOk: rotatableBonds <= 10,
      hbdNote: 'HBD 按带至少 1 个 H 的 N/O 原子数计（与 PubChem 一致）；HBA 按 N + O 原子总数计（Lipinski Ro5 标准）。',
      note: '不含 cLogP（可在 MCP 中通过 lookup_compound 查询 PubChem XLogP）。',
    },
    hybridization: mol.atoms.map((at, i) => ({ index: i, el: at.el, hybridization: hyb[i] })),
    functionalGroups: fgs,
    irBands: ir.bands,
    irNote: ir.note,
    pkaSites: pka.sites,
    pkaNote: pka.note,
    stereocenters: stereo,
  };
}

// 半径 2 Morgan 圆形指纹（FNV-1a 32 位哈希折叠，对显式/隐式 H 不变）
export function morganFingerprint(input, { radius = 2, bits = 1024 } = {}) {
  const mol = d_asMol(input);
  const env = d_env(mol);
  const arom = aromaticRings(mol);
  const ringMembership = new Array(mol.atoms.length).fill(0);
  for (const r of sssr(mol)) for (const u of r) ringMembership[u]++;
  const heavy = [];
  const toHIdx = new Map();
  mol.atoms.forEach((a, i) => { if (a.el !== 'H') { toHIdx.set(i, heavy.length); heavy.push(i); } });

  const fnv = str => {
    let h = 2166136261;
    for (let k = 0; k < str.length; k++) { h ^= str.charCodeAt(k); h = Math.imul(h, 16777619); }
    return h >>> 0;
  };
  let cur = heavy.map(i => {
    const a = mol.atoms[i], Z = ELEMENTS[a.el]?.Z || 0;
    return fnv(`0:${Z}:${env.heavyNbs[i].length}:${env.totalH(i)}:${a.charge}:${arom.atomSet.has(i) ? 1 : 0}:${ringMembership[i] > 0 ? 1 : 0}`);
  });
  const on = new Set(cur.map(h => h % bits));
  for (let r = 1; r <= radius; r++) {
    const next = heavy.map((i, hi) => {
      const pairs = env.heavyNbs[i]
        .map(nb => `${arom.bondSet.has(d_bkey(i, nb.j)) ? 4 : nb.order}:${cur[toHIdx.get(nb.j)]}`)
        .sort()
        .join(',');
      const h = fnv(`${r}:${cur[hi]}:${pairs}`);
      on.add(h % bits);
      return h;
    });
    cur = next;
  }
  const onBits = [...on].sort((x, y) => x - y);
  return { radius, bits, onBits, count: onBits.length, wlSorted: [...cur].sort((a, b) => a - b) };
}

// 对比两个分子：Tanimoto 相似度、结构关系、描述符与官能团增减
export function compareMolecules(inputA, inputB) {
  const mA = d_asMol(inputA), mB = d_asMol(inputB);
  const dA = descriptors(mA), dB = descriptors(mB);
  const aA = analyze(mA), aB = analyze(mB);
  const fpA = morganFingerprint(mA), fpB = morganFingerprint(mB);

  const setA = new Set(fpA.onBits), setB = new Set(fpB.onBits);
  let inter = 0;
  for (const x of setA) if (setB.has(x)) inter++;
  const union = setA.size + setB.size - inter;
  const tanimoto = union ? d_round(inter / union, 4) : 1;

  const sameFormula = aA.elementalFormula === aB.elementalFormula && aA.charge === aB.charge;
  const sameWL = fpA.wlSorted.length === fpB.wlSorted.length && fpA.wlSorted.every((v, k) => v === fpB.wlSorted[k]);
  const sameConnectivity = sameFormula && tanimoto === 1 && sameWL;

  const diffEl = {};
  for (const k of new Set([...Object.keys(aA.elements), ...Object.keys(aB.elements)])) {
    const d = (aB.elements[k] || 0) - (aA.elements[k] || 0);
    if (d) diffEl[k] = d;
  }
  let relationship = '不同分子';
  if (sameConnectivity) relationship = '相同连接性';
  else if (sameFormula) relationship = '构造异构体（同分异构）';
  else if (aA.charge === aB.charge && aA.unsaturation === aB.unsaturation && diffEl.C && diffEl.H === 2 * diffEl.C && Object.keys(diffEl).length === 2) {
    relationship = `同系物（相差 ${Math.abs(diffEl.C)} 个 CH₂）`;
  }

  const mapA = new Map(dA.functionalGroups.map(g => [g.id, g]));
  const mapB = new Map(dB.functionalGroups.map(g => [g.id, g]));
  const addedGroups = [], removedGroups = [];
  for (const [id, g] of mapB) {
    const prev = mapA.get(id)?.count || 0;
    if (g.count > prev) addedGroups.push({ id, zh: g.zh, en: g.en, delta: g.count - prev });
  }
  for (const [id, g] of mapA) {
    const next = mapB.get(id)?.count || 0;
    if (g.count > next) removedGroups.push({ id, zh: g.zh, en: g.en, delta: g.count - next });
  }

  const fmtDiff = Object.entries(diffEl).map(([k, v]) => `${v > 0 ? '+' : '−'}${Math.abs(v)} ${k}`).join('，') || '无元素差异';
  const summary = {
    a: { display: dA.display, molecularWeight: dA.molecularWeight, unsaturation: dA.unsaturation, tpsa: dA.tpsa, functionalGroups: dA.functionalGroups.map(g => `${g.zh}(${g.count})`) },
    b: { display: dB.display, molecularWeight: dB.molecularWeight, unsaturation: dB.unsaturation, tpsa: dB.tpsa, functionalGroups: dB.functionalGroups.map(g => `${g.zh}(${g.count})`) },
  };
  return {
    tanimoto,
    sameFormula,
    sameConnectivity,
    relationship,
    delta: {
      formulaDiff: fmtDiff,
      elements: diffEl,
      mwDiff: d_round(dB.molecularWeight - dA.molecularWeight, 3),
      unsaturationDiff: d_round(dB.unsaturation - dA.unsaturation, 1),
      tpsaDiff: d_round(dB.tpsa - dA.tpsa, 2),
      addedGroups,
      removedGroups,
    },
    ...summary,
  };
}
