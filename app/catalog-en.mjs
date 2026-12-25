// 专题目录与示例规格的英文版，打包时并入 App 数据（tools/build-app.mjs）。专题页正文不在这里。
// SPEC_EN 只覆盖文字（标题、说明、物种标签），结构与箭头仍取自原规格，所以不会和中文版走样。
import { SPECS_EN } from './specs-en.mjs';

export const CATS_EN = { synth: 'Synthesis routes', subst: 'Substitution & elimination', carbonyl: 'Carbonyl chemistry', arom: 'Aromatic & pericyclic', alkene: 'Alkene addition', rad: 'Radicals & rearrangements' };

export const TOPICS_EN = {
  'fischer-esterification': { short: 'Fischer esterification', title: 'PADPED in six steps: acetic acid + ethanol → ethyl acetate', subtitle: 'Acid-catalysed addition–elimination: protonation, tetrahedral intermediate, proton transfer and loss of water.', kind: 'Stepwise mechanism' },
  'birch-anisic-acid-steps': { short: 'Birch reduction–alkylation', title: 'Carboxyl leads the way, methoxy is a ketone in disguise', subtitle: '2-Methoxybenzoic acid → 2-butylcyclohex-2-enone: Birch reduction, alkylation, enol ether hydrolysis and decarboxylation.', kind: 'Stepwise mechanism · 11 frames' },
  'birch-anisic-acid-animation': { short: 'Birch route, animated', title: 'The same route, with the molecules moving', subtitle: 'A 2D scene-by-scene animation of the Birch reduction–alkylation. Bonds break and form smoothly, and every scene is checked for conservation.', kind: '2D animation · 13 scenes' },
  'ruo4-phenyl-to-cooh': { short: 'RuO₄ ring degradation', title: 'Turning a benzene ring into a carboxyl group', subtitle: 'Cyclohexylbenzene → cyclohexanecarboxylic acid: stepwise oxidative degradation of the ring with RuCl₃ / NaIO₄, plus a 3D animation.', kind: 'Stepwise mechanism + 3D animation' },
  'aldol-condensation': { short: 'Aldol condensation', title: 'Enolate chemistry and E1cB dehydration', subtitle: 'Acetaldehyde → crotonaldehyde: α-deprotonation, nucleophilic addition, proton transfer and E1cB elimination.', kind: 'Stepwise mechanism' },
  'eas-bromination': { short: 'Benzene bromination', title: 'Electrophilic aromatic substitution: FeBr₃-catalysed bromination', subtitle: 'FeBr₃ activates Br₂, the π electrons attack to give the Wheland intermediate, and losing a proton restores aromaticity.', kind: 'Stepwise mechanism' },
  'diels-alder': { short: 'Diels–Alder', title: 'Concerted [4+2] cycloaddition: butadiene + acrolein', subtitle: 'An s-cis diene and a dienophile close the ring in one step, with three curved arrows moving at once.', kind: 'Stepwise mechanism' },
  'alkene-hbr-addition': { short: 'Alkene + HBr', title: 'Electrophilic addition to alkenes and Markovnikov’s rule', subtitle: 'Propene + HBr → 2-bromopropane: protonating the π bond gives the more stable secondary carbocation, which Br⁻ then captures.', kind: 'Stepwise mechanism' },
  'sn2-azide-inversion': { short: 'SN2 inversion', title: 'Backside attack and Walden inversion', subtitle: '(R)-2-Bromobutane + azide → (S)-2-azidobutane: C–N forms and C–Br breaks in one step, and R becomes S.', kind: 'Stepwise mechanism' },
  'sn1-tert-butyl-bromide': { short: 'SN1 solvolysis', title: 'Ionise first, then capture', subtitle: 'tert-Butyl bromide + water → tert-butanol: slow C–Br heterolysis, water captures the carbocation, then loses a proton.', kind: 'Stepwise mechanism' },
  'e2-anti-elimination': { short: 'E2 elimination', title: 'Anti-periplanar and stereospecific', subtitle: 'meso-1,2-Dibromo-1,2-diphenylethane → (E)-1-bromo-1,2-diphenylethene: three arrows in one step, and the substrate decides E or Z.', kind: 'Stepwise mechanism' },
  'e1-dehydration': { short: 'E1 dehydration', title: 'A tertiary alcohol loses water in acid', subtitle: '1-Methylcyclohexanol → 1-methylcyclohexene: protonation, loss of water, then loss of a β-hydrogen following Zaitsev’s rule.', kind: 'Stepwise mechanism' },
  'epoxide-opening-acid': { short: 'Epoxide opening in acid', title: 'The more substituted carbon is attacked', subtitle: '2,2-Dimethyloxirane + methanol: after protonation, methanol comes in behind the leaving oxygen at the tertiary carbon.', kind: 'Stepwise mechanism' },
  'grignard-addition': { short: 'Grignard addition', title: 'A carbon nucleophile meets a carbonyl group', subtitle: 'CH₃MgBr + benzaldehyde → 1-phenylethanol: C–C bond formation, magnesium alkoxide, then a separate acidic work-up.', kind: 'Stepwise mechanism' },
  'wittig-olefination': { short: 'Wittig reaction', title: 'Turn C=O into C=C', subtitle: 'Ylide + benzaldehyde → styrene: [2+2] to the oxaphosphetane, then retro-[2+2] with Ph₃P=O leaving.', kind: 'Stepwise mechanism' },
  'claisen-condensation': { short: 'Claisen condensation', title: 'Two esters make a β-keto ester', subtitle: '2 Ethyl acetate → ethyl acetoacetate: enolate, addition–elimination, and a final deprotonation that pulls the equilibrium.', kind: 'Stepwise mechanism' },
  'michael-addition': { short: 'Michael addition', title: 'Conjugate addition to the β-carbon', subtitle: 'Diethyl malonate + methyl vinyl ketone: a stabilised carbanion adds 1,4 and gives a 1,5-dicarbonyl compound.', kind: 'Stepwise mechanism' },
  'cannizzaro-reaction': { short: 'Cannizzaro reaction', title: 'Hydride moves from one aldehyde to another', subtitle: '2 Benzaldehyde + HO⁻ → benzoate + benzyl alcohol: disproportionation by direct hydride transfer.', kind: 'Stepwise mechanism' },
  'friedel-crafts-acylation': { short: 'Friedel–Crafts acylation', title: 'Acylium ion and arenium ion', subtitle: 'Benzene + acetyl chloride / AlCl₃ → acetophenone: the acylium ion does not rearrange, and the product ties up AlCl₃.', kind: 'Stepwise mechanism' },
  'hydroboration-oxidation': { short: 'Hydroboration–oxidation', title: 'Anti-Markovnikov hydration', subtitle: 'Propene → propan-1-ol: concerted addition of B–H, then 1,2-migration of carbon from boron to oxygen.', kind: 'Stepwise mechanism' },
  'radical-bromination': { short: 'Radical bromination', title: 'A chain reaction, one electron at a time', subtitle: 'Isobutane + Br₂ (light) → tert-butyl bromide: initiation, propagation and termination with fishhook arrows.', kind: 'Stepwise mechanism' },
  'beckmann-rearrangement': { short: 'Beckmann rearrangement', title: 'The group anti to –OH migrates', subtitle: '(E)-Acetophenone oxime → acetanilide: aryl migration to nitrogen as water leaves, then water adds to the nitrilium ion.', kind: 'Stepwise mechanism' },
};

export const DEMO_LABELS_EN = { 'sn2-demo': 'SN2 substitution', 'reversed-arrow-demo': 'Deliberate mistake: reversed arrow' };

// 整份规格的英文文字：首页动画、机理工作室与给模型的示例都用它
export const SPEC_EN = {
  ...SPECS_EN,
  'fischer-esterification': {
    title: 'Fischer esterification: acetic acid + ethanol → ethyl acetate',
    summary: 'A carboxylic acid and an alcohol condense to an ester under acid catalysis. There are six steps with two curved arrows each (12 in all): protonation (P), addition (A), deprotonation (D), protonation (P), elimination (E), deprotonation (D), or **PADPED**. The purple circle tracks the carbonyl carbon C1. The teal circle tracks the ethanol oxygen O4, which ends up in the ester; the water that leaves carries O3 from the original carboxyl group. H₃O⁺ is consumed in frame 1 and regenerated by frame 7, so it is a catalyst.',
    notes: '**Why PADPED**: P = protonation, A = addition, D = deprotonation, E = elimination. Acid-catalysed substitutions of carboxylic acid derivatives (esterification, ester hydrolysis, amide hydrolysis) all follow this pattern.\n**Electron count**: every change in bond order between frames is derived from the curved arrows, then compared with the structures drawn in the next frame. The overall composition stays C₄H₁₃O₄⁺ in all 7 frames.',
    frames: [
      { title: 'Protonate the carbonyl oxygen', caption: 'The carbonyl oxygen O2 uses a lone pair to take the proton H9 from H₃O⁺. The O5–H9 bonding electrons return to O5, and H₃O⁺ becomes water. Protonation makes the carbonyl carbon more electron-poor, so ethanol, a weak nucleophile, can attack it.', labels: { etoh: 'ethanol', acid: 'acetic acid', h3o: 'H₃O⁺' } },
      { title: 'Ethanol attacks the carbonyl carbon', caption: 'A lone pair on the ethanol oxygen O4 attacks C1. The C1=O2 π electrons move back to O2 and cancel its positive charge. C1 goes from trigonal planar to tetrahedral.', labels: { acidH: 'protonated acid', etoh: 'ethanol', w: 'water' } },
      { title: 'Deprotonate the oxonium ion', caption: 'O4 carries a positive charge in this tetrahedral intermediate. Water takes H6, and the O4–H6 bonding electrons stay on O4, giving the neutral tetrahedral intermediate.', labels: { tet: 'tetrahedral oxonium ion', w: 'water' } },
      { title: 'Protonate a hydroxyl to make a good leaving group', caption: 'H₃O⁺ gives the proton H6 to O3. O3H becomes O3H₂⁺, which leaves far more easily as neutral water (OH⁻ is a very poor leaving group). In the real system, protons exchange quickly among all three oxygens; this is the path that leads to product.', labels: { tet: 'neutral tetrahedral intermediate', h3o: 'H₃O⁺' } },
      { title: 'Lose water and re-form C=O', caption: 'A lone pair on O2 pushes back to form the C1=O2 π bond as the C1–O3 bond breaks, its electrons leaving with O3. What leaves is a water molecule (O3, H6 and the hydrogen already on O3).', labels: { tet: 'O3-protonated intermediate', w: 'water' } },
      { title: 'Deprotonate to the ester and regenerate the catalyst', caption: 'Water takes H9 from O2, giving ethyl acetate and regenerating H₃O⁺. Every step is reversible: excess ethanol, or distilling off water (Dean–Stark), pushes the equilibrium toward the ester.', labels: { esterH: 'protonated ester', w: 'water', lv: 'departed water' } },
      { title: 'Products: ethyl acetate + water', caption: 'Net reaction: CH₃COOH + C₂H₅OH ⇌ CH₃COOC₂H₅ + H₂O, with H₃O⁺ unchanged. O4, circled in teal, is the alkoxy oxygen of the ester. That is what ¹⁸O labelling shows: the alcohol oxygen goes into the ester, and the hydroxyl oxygen of the acid goes into the water.', labels: { ester: 'ethyl acetate', water: 'water', h3o: 'H₃O⁺ (regenerated)' } },
    ],
  },
  'sn2-demo': {
    title: 'SN2 substitution: HO⁻ + CH₃Br → CH₃OH + Br⁻',
    frames: [
      { title: 'Backside attack with concerted departure', caption: 'HO⁻ attacks C2 as the C2–Br3 bond breaks heterolytically, its electrons going to the leaving group Br3.', labels: { oh: 'HO⁻', mebr: 'bromomethane' } },
      { title: 'Products: methanol + Br⁻', caption: 'The configuration inverts and charge is conserved.', labels: { meoh: 'methanol', br: 'Br⁻' } },
    ],
  },
  'reversed-arrow-demo': {
    title: 'Deliberate mistake: the SN2 arrow drawn backwards',
    frames: [
      { title: 'Arrow from carbon to oxygen (backwards)', caption: 'Electrons should flow from electron-rich HO⁻ to the electron-poor carbon. Verification points out that the electrons in this frame don’t add up.', labels: { oh: 'HO⁻', mebr: 'bromomethane' } },
      { title: 'Products: methanol + Br⁻', caption: 'The products are right. The arrow is wrong.', labels: { meoh: 'methanol', br: 'Br⁻' } },
    ],
  },
};

// 以下专题只翻译封面那一帧（图里有标题和物种标签）：专题页本身还是中文
export const COVER_EN = {
  'aldol-condensation': { title: 'The enolate attacks a second acetaldehyde', labels: { enol: 'enolate', ald2: 'acetaldehyde', w: 'water' } },
  'eas-bromination': { title: 'The ring attacks activated bromine, giving the Wheland intermediate', labels: { bz: 'benzene', cplx: 'polarised Br₂–FeBr₃ complex' } },
  'diels-alder': { title: 'Concerted [4πs + 2πs] cycloaddition (three arrows in a loop)', labels: { diene: 'buta-1,3-diene (s-cis)', dienophile: 'acrolein (dienophile)' } },
  'alkene-hbr-addition': { title: 'Protonate the π bond: secondary carbocation (rate-determining)', labels: { ene: 'propene', hbr: 'HBr' } },
};

const CJK = /[\u3400-\u9fff]/;
function frameText(frame, en, where) {
  const ids = frame.species.map(s => s.id), extra = Object.keys(en.labels).filter(k => !ids.includes(k));
  if (extra.length) throw new Error(`${where} 的英文标签对不上物种：${extra.join(', ')}`);
  frame.title = en.title;
  if (en.caption) frame.caption = en.caption;
  for (const s of frame.species) if (en.labels[s.id]) s.label = en.labels[s.id];
  const left = [frame.title, ...frame.species.map(s => s.label || ''), ...(frame.hidden || []).map(h => h.label || '')].filter(x => CJK.test(x));
  if (left.length) throw new Error(`${where} 还有没翻译的文字：${left.join(' / ')}`);
}
/** 整份规格换成英文；没有英文版时返回 null。 */
export function specInEnglish(spec) {
  const en = SPEC_EN[spec.id]; if (!en) return null;
  const s = structuredClone(spec);
  if (en.frames.length !== s.frames.length) throw new Error(`${spec.id} 的英文帧数与规格不同`);
  s.title = en.title;
  for (const k of ['summary', 'notes']) if (s[k]) s[k] = en[k];
  if (s.glossary) s.glossary = s.glossary.map(({ zh, en: term }) => ({ zh, en: term }));
  s.frames.forEach((f, i) => frameText(f, en.frames[i], `${spec.id} 第 ${i + 1} 帧`));
  return s;
}
/** 只换封面帧的文字，用来画英文封面。 */
export function coverInEnglish(spec, i) {
  const en = COVER_EN[spec.id]; if (!en) return null;
  const s = structuredClone(spec);
  frameText(s.frames[i], en, `${spec.id} 封面`);
  return s;
}
