<div align="center">

<img src="docs/assets/logo.svg" width="96" alt="Organic Chemistry Graph">

# Organic Chemistry Graph

**Every curved arrow must balance the atom and electron ledger.**

Draw the missing arrows in a reaction, then check which bonds and formal charges changed. You can also edit a reaction scheme and share the mechanism as a single offline page.

[简体中文](README.md) · **English**

<p align="center"><a href="https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction#start-of-content" title="Open the repository and select Star at the top right"><img src=".github/star.svg" width="192" height="36" alt="Star on GitHub · Organic-Chemistry-Reaction"></a></p>

[![Engine](https://img.shields.io/badge/engine-v2.10.0-0067e4)](package.json)
[![Live Site](https://img.shields.io/badge/online-GitHub%20Pages-0067e4)](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/)
[![License](https://img.shields.io/badge/license-AGPL--3.0%20%2B%20CC%20BY--SA%204.0-0067e4)](LICENSING)
![Runtime](https://img.shields.io/badge/runtime-Node%20%E2%89%A5%2018%20%7C%20Deno%20%7C%20Browser-9e2f1f)
[![MCP](https://img.shields.io/badge/MCP-24%20tools%20%2B%203%20prompts-0067e4)](mcp/README.md)
[![CDXML](https://img.shields.io/badge/CDXML-editable-0067e4)](#cdxml)
![Core dependencies](https://img.shields.io/badge/runtime%20deps-0-3a7d5c)
![No API Key Needed](https://img.shields.io/badge/API%20key-optional-3a7d5c)

**[Practise online](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) · [Offline trainer](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) · [Single-file app](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) · [macOS](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) · [Six-example kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) · [PyPI 2.10.0](https://pypi.org/project/organic-chemistry-reaction/2.10.0/)**

[Live Catalog](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) · [Desktop App](#desktop-app) · [Edit a reaction](#edit-a-reaction-and-check-the-result) · [Topic Gallery](#topic-gallery) · [Quick Start](#quick-start) · [Core Capabilities](#core-capabilities) · [How It Works](#how-it-works) · [CDXML](#cdxml) · [MCP Ecosystem](#mcp-and-open-source-ecosystem) · [Course Archive](#course-materials) · [Project Rules](#project-rules)

**v2.10.0 · [Trace 2,048 atoms](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions)**　Select an atom on a long chain, inspect the bonds that changed or follow an oxygen through competing assignments. The offline mapper now accepts 2,048 explicit atoms per side, up from 256. [Mapping and limits](#reaction-center-analysis) · [Changelog](CHANGELOG.md)

<a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/index.html?example=large#reactions"><img src="docs/assets/mapping-2100-en.png" width="960" alt="A 2,048-atom substitution showing the C2046–Br2047 bond breaking and the C2046–O2048 bond forming"></a>

</div>

---

## Overview

**Organic Chemistry Graph** turns organic reaction mechanisms and synthesis pathways into **self-contained, offline-ready HTML pages**. Every skeletal formula, formal charge, radical electron, 2D animation, and 3D ball-and-stick model is rendered programmatically as SVG. The verification engine reads back every drawn structure from the exact same data model, checks per-atom valences and non-bonding electrons, computes formulas with implicit hydrogens, and validates element/charge conservation alongside curved-arrow electron pushing between consecutive frames.

| How you want to use it | Entry point | Requirements |
| --- | --- | --- |
| **Practise arrow pushing** | [Start with SN2](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#sn2-azide-inversion) · [Offline trainer](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) | Open the link or download the HTML file. No sign-in or installation required. |
| **Edit one of six worked examples** | [Research kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) | Extract the ZIP and open `index.html`. Choose a reaction, then click **编辑反应图** to edit it. |
| **Draw your own reaction** | [Standalone HTML](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) · [macOS app](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) | A desktop browser with WebGL 2 or WebGPU, or macOS 13+ for the native app |
| **Explore interactive mechanisms** | [Online Topic Catalog](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) ([local `index.html`](index.html)) | Any modern browser; single HTML files work completely offline |
| **Inspect structures, spectra & build pages** | [Structure & Mechanism Playground](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/) ([`playground/`](playground/index.html)) | Runs 100% locally in browser (SMILES, TPSA, IR/pKa, Morgan similarity, export) |
| **Connect to an AI coding agent** | [MCP Server (24 tools)](mcp/README.md) · [Agent Skill](skills/organic-chemistry-graph/SKILL.md) | Node ≥ 18 (or Deno / Bun); optional keyless OPSIN & PubChem lookup |
| **Edit CDXML and prepare journal figures** | Each topic's `.cdxml` · `ochem cdxml` · [ChemDraw Skill](chemdraw/README.md) | Export has no dependencies; readback checks, journal styles and image-to-structure need its Python runtime (`npm run chemdraw:install`) |
| **Run from CLI or scripts** | `ochem` CLI powered by [`core/`](core/) | Node ≥ 18; zero external npm runtime dependencies |
| **Download a mechanism figure** | [Try Diels–Alder, frame 2](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/diels-alder/?view=nvkchem#s2) | Select **精绘**, then **下载本帧 SVG** to save the current frame. All 23 frames work offline |

Three non-negotiable engineering principles:

- **Offline first**: All topic pages, the Playground, and the core engine contain zero CDNs, zero web fonts, and zero external runtime libraries. Build scripts reject any external asset links in generated HTML.
- **No hand-waved valence**: Every depicted structure and arrow transition is mathematically re-checked from source data—catching reversed arrows, octets exceeded, hidden H-shifts, or mismatched electron parities automatically.
- **Explicit provenance layers**: Every page clearly separates the original problem statement, script-verified structural facts, literature conditions, and idealized pedagogical illustrations.

---

## Reaction center analysis

Try these examples in the app's **Reactions & Similarity** view or the [Playground](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions). The original input stays in place. You can copy the mapped SMILES for the selected assignment below it.

- **Ethene + Br₂** · In `C=C.BrBr>>BrCCBr`, exchanging equivalent carbons or bromines gives the same reaction graph. The engine groups those assignments. The C–C bond order drops from 2 to 1, the Br–Br bond breaks and two C–Br bonds form.
- **Fischer esterification** · Paste `CC(=O)O.CCO>>CC(=O)OCC.O` and use **Compare mappings**. Follow the oxygen in the product water back to the acid hydroxyl or to ethanol. Both assignments have the same graph edit cost. The equation alone cannot establish which oxygen entered the water.
- **SN2 · Auto-map** · In `CCBr.[OH-]>>CCO.[Br-]`, the engine matches four atoms and circles the three that change. C2–Br3 breaks, C2–O4 forms and the negative formal charge moves from O4 to Br3.

Install [version 2.10.0 from PyPI](https://pypi.org/project/organic-chemistry-reaction/2.10.0/) with Python 3.10+. The command includes Node. Omit `[node]` if Node.js 18+ is already on your PATH.

```bash
python -m pip install "organic-chemistry-reaction[node]==2.10.0"
ochem check "CCBr.[OH-]>>CCO.[Br-]"
ochem check "[CH3:1][Br:2].[OH-:3]>>[CH3:1][OH:3].[Br-:2]" --no-map
```

```python
from organic_chemistry_reaction import check, map_reaction, reaction_center

rxn = "CCBr.[OH-]>>CCO.[Br-]"
center = check(rxn).center
print(center.status, center.matched, center.maps)  # complete 4 (2, 3, 4)
print(center.mapping.source)                       # inferred
print(center.mapped_reaction)
# [CH3:1][CH2:2][Br:3].[OH-:4]>>[CH3:1][CH2:2][OH:4].[Br-:3]
for bond in center.bonds:
    print(bond.kind, bond.maps, bond.before, bond.after)

print(reaction_center(rxn, auto_map=False).status)  # unmapped

ethene = map_reaction("C=C.BrBr>>BrCCBr")
print(ethene.symmetry_collapsed, ethene.ambiguous)  # True False
ester = map_reaction("CC(=O)O.CCO>>CC(=O)OCC.O")
print(ester.ambiguous)                              # True
print(ester.reaction, *ester.alternatives, sep="\n")

chain = "C" * 2046
large = reaction_center(chain + "Br.[OH-]>>" + chain + "O.[Br-]")
print(large.matched, large.maps)                    # 2048 (2046, 2047, 2048)
```

The first `ochem check` command attempts mapping by default. The second uses `--no-map` with a numbered methyl bromide example to check only the supplied maps. In Python, use `reaction_center(rxn)` for the center alone or `map_reaction(rxn)` for the mapping. Pass `auto_map=False` to `check` or `reaction_center` to skip inference.

In JavaScript, use `mapReaction(rxn)`, `reactionCenter(rxn)` or `checkReaction(rxn).center`. To use supplied numbers only, call `reactionCenter(rxn, { autoMap: false })`. The MCP tool `check_reaction` returns `center.mapping` and accepts `"auto_map": false` to skip inference.

| Python reaction center field | What it tells you |
| --- | --- |
| `mapping.source`, `mapping.reason` | The source is `inferred`, `provided` or `none`. Check `reason` to see why the engine skipped inference. |
| `mapped_reaction`, `mapping.reaction` | Both return the same numbered reaction SMILES, or `None` when no mapping is available. |
| `mapping.pairs` | Each record holds the map number `map`, element `el` and zero-based atom indices `left` and `right` on the two sides. |
| `mapping.symmetry_collapsed` | True when the engine has proved some assignments interchangeable and grouped them. JavaScript and MCP use `center.mapping.symmetryCollapsed`. |
| `mapping.ambiguous`, `mapping.alternatives`, `mapping.truncated` | `ambiguous` is true if several equally scored optima remain after grouping. The result lists up to three alternatives alongside the primary reaction. If `truncated` is true, more may exist. |
| `matched`, `maps` | `matched` counts map numbers shared by both sides. `maps` is a tuple of map numbers involved in changes. |
| `bonds` | A tuple of `BondChange` records with endpoint `maps`, change `kind` and bond orders `before` and `after`. Order 0 means no bond. |
| `atoms` | A tuple of `AtomChange` records with `map`, `el`, `isotope` and states `before` and `after`. Each state includes formal `charge`, H count `h`, `nonbonding` and `unpaired` electron counts. H counts exclude separate hydrogen atoms. Unknown electron counts are `None`. |

**Check coverage and ambiguity separately.** Both ethene bromination and esterification have `status=complete` because the reactions balance and all atoms are paired. For ethene, `ambiguous` is false once equivalent assignments are grouped. For esterification it remains true because two oxygen origins are possible under the scoring rule. A `partial` result can miss changes. With `unmapped` there are no matching numbers. With `invalid` a structure or map failed validation. In both cases an empty change list is inconclusive.

**How the built-in mapper works**

- Inference requires a valid, balanced reaction with no map numbers on either side. Even one supplied number preserves the input mapping without filling gaps. Elements and isotope labels must match exactly. A separate `[H]` counts as a vertex, so `[H]O[H]>>O` is balanced but returns `atom_inventory`.
- The long chain contains 2,046 carbons, one bromine and one oxygen, reaching the automatic mapping limit of **2,048 explicit atoms per side**. Larger inputs return `size_limit`. A search that cannot certify its minimum returns `search_limit`. Both retain balance results. For structures over 256 atoms the workbench shows a local neighborhood. Ellipses mark continuing bonds. Jump to a map number or export the full set of pairs as JSON.
- Breaking or forming a bond to an explicit hydrogen costs less than changing connectivity between heavy atoms. This helps the search distinguish hydrogen transfer from heavy-group migration. In `[H]Cl.N>>[Cl-].[H][NH3+]`, H1 moves from Cl2 to N3. The score ranks assignments and cannot establish a mechanism.
- Grouping requires a relabeling that preserves atom states and bonds on both sides. The engine skips grouping when stereo markers are present or when it cannot prove equivalence within budget. It preserves the middle reagent field and `@`, `@@`, `/` and `\` markers without inferring stereochemistry. The built-in algorithm runs offline without a model. The separate `ochem research --map` option uses the optional Chython model.

**How ties are ranked.** At equal edit cost, the mapper prefers to preserve the carbon skeleton, then saturated C–O, C–N and C–S bonds, then minimize changes in hydrogen counts on carbon. For `C1CO1.CO>>OCCOC`, the first assignment opens the C–O bond while keeping the carbon skeleton intact. The other tied assignment remains visible. Isotopes and supplied atom numbers take precedence.

### Follow an atom

Pick an oxygen in the [Fischer esterification example](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions). Both tied assignments involve the two oxygens, but swap their destinations in the ester and water. Select an option to see its structure. **Simulate a ¹⁸O label** assumes that destination, labels both endpoints and reruns the search without map numbers. This cannot establish the experimental origin of the oxygen.

```bash
ochem check "CC(=O)O.CCO>>CC(=O)OCC.O" --explain
ochem check "CC(=O)O.CCO>>CC(=O)OCC.O" --probe 4 --probe-index 1
```

On 576 constructed acyl transfers and cyclic ether openings, primary bond and hydrogen edits matched the generator in **576 cases, up from 482**. Both versions retained 188 ties. The mapper completed all 168 synthetic ring edits, up from zero. Agreement on 60 teaching steps held at 57 exact and 60 after symmetry adjustment. The controls include rewrites of the same transformations and do not measure experimental accuracy on unseen reactions.

[Atom tracing and APIs](docs/mapping-inspector.md) · [v2.10.0 benchmarks and reproduction](docs/mapping-210.md) · [Teaching references](docs/research.md#反应中心的离线自动映射)

## Arrow practice

<a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/"><img src="docs/assets/practice-en.png" width="960" alt="Arrow practice in English with numbered structures, atom and bond choices, and progress through the exercises"></a>

[Open the trainer](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) and select **English**, or choose **Arrow practice** in the app sidebar. While reading a supported topic in the app, choose **Practice this topic** to start at the corresponding step. Numbers on the diagram identify atoms. Click the structure or use the atom and bond buttons with a keyboard.

| Try a step | What to select | What to watch for |
| --- | --- | --- |
| [SN2 substitution](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#sn2-azide-inversion) | Select N5, then C1. Select the midpoint of C1–Br2, then Br2. | A lone pair on N5 forms a bond and Br2 leaves with the original bonding pair. Both arrows belong to one step. Enter them in either order. |
| [HBr addition to propene](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#alkene-hbr-addition) | Select the midpoint of C1=C2, then H3. Choose C1 as the end that bonds to H3. | Which alkene carbon now carries the positive charge? |
| [Radical bromination](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/#radical-bromination) | Start both fishhooks at the midpoint of Br3–Br4. Send one to Br3 and the other to Br4. | Each bromine atom takes one electron when the bond breaks homolytically. |

**Check your answer.** Open **Compare target** to see the next structure. After finishing the step, select any arrow to isolate its contribution. The bond-order and formal-charge changes cover atoms numbered in both drawings. The 143 reference arrows include 10 single-electron fishhooks.

**Review mistakes.** An error, using a hint or revealing an answer adds the exercise to **Review**. Solve it unassisted to clear it. Progress stays in your browser and lasts only for the session when storage is unavailable.

**How grading works.** The exercises come from 19 verified mechanism specifications. The three hand-drawn topics and the conformation-only step are excluded. The trainer accepts alternative pairings of the same electron donors and destinations when they pass verification. Matching electron counts and bond changes alone cannot establish the actual mechanism or its stereochemistry.

<details>
<summary>Build and test the trainer from source</summary>

Run `npm run build:practice` to generate [`practice/index.html`](practice/index.html) and `npm run build:app` to build the full app. Run `npm test` to check the exercises and generated page. With Playwright and Chromium installed, run `node tools/check-practice-browser.mjs` to solve the exercises offline and check navigation in the app.

</details>

## Topic Gallery

<table>
  <tr>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/">
        <img src="topics/birch-anisic-acid-steps/preview.png" alt="Birch reduction-alkylation step-by-step mechanism preview">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/">Birch Reduction–Alkylation (11 frames)</a></b> · 92/92 checks</sub>
    </td>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/">
        <img src="topics/birch-anisic-acid-animation/preview.png" alt="Birch 2D interactive mechanism animation preview">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/">Birch 2D Animation (13 scenes)</a></b> · 74/74 checks</sub>
    </td>
    <td width="33%" align="center">
      <a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/">
        <img src="topics/ruo4-phenyl-to-cooh/preview.png" alt="RuO4 oxidative phenyl cleavage 2D and 3D mechanism preview">
      </a>
      <br>
      <sub><b><a href="https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/">RuO₄ Oxidative Cleavage (2D + 3D)</a></b> · 76/76 + 43/43</sub>
    </td>
  </tr>
</table>

Currently includes **22 fully verified interactive topics**:

| Topic | Reaction & Highlights | Format & Checks | Live / Source |
| --- | --- | --- | --- |
| **Birch Reduction–Alkylation** | *o*-Anisic acid → 2-butylcyclohex-2-enone; cascade reduction–alkylation, enol ether hydrolysis, β-ketoacid decarboxylation, 19 curved arrows | Custom SVG · 11 frames · **92/92** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-steps/) · [`topics/birch-anisic-acid-steps/`](topics/birch-anisic-acid-steps/) |
| **Birch 2D Mechanism Animation** | Continuous interpolated animation of the same synthesis; reagent entry, stroke-drawn arrows, bond cleavage/formation & scrubber playback | 2D Animation · 13 scenes · **74/74** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/birch-anisic-acid-animation/) · [`topics/birch-anisic-acid-animation/`](topics/birch-anisic-acid-animation/) |
| **RuO₄ Arene Oxidative Cleavage** | Cyclohexylbenzene → cyclohexanecarboxylic acid (Sharpless `RuCl₃ / NaIO₄`); three [3+2] cycloadditions/cleavages, Ru oxidation states & 28 e⁻ ledger | 2D **76/76** + 3D **43/43** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/ruo4-phenyl-to-cooh/) · [`topics/ruo4-phenyl-to-cooh/`](topics/ruo4-phenyl-to-cooh/) |
| **Fischer Esterification (PADPED)** | Acetic acid + ethanol → ethyl acetate; textbook 6-step acid-catalyzed sequence (12 arrows) tracking ethanol O retention; first spec-driven topic | Engine Spec · 7 frames · **42/42** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/fischer-esterification/) · [`topics/fischer-esterification/`](topics/fischer-esterification/) |
| **Aldol Condensation & E1cb** | Acetaldehyde → crotonaldehyde; base-catalyzed α-deprotonation, nucleophilic C–C addition, and E1cb dehydration to the conjugated enal (14 arrows) | Engine Spec · 6 frames · **39/39** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/aldol-condensation/) · [`topics/aldol-condensation/`](topics/aldol-condensation/) |
| **Electrophilic Aromatic Substitution** | Benzene + Br₂ / FeBr₃ → bromobenzene; Lewis acid polarization, Wheland σ-complex formation, and [FeBr₄]⁻ rearomatization | Engine Spec · 4 frames · **21/21** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/eas-bromination/) · [`topics/eas-bromination/`](topics/eas-bromination/) |
| **Diels–Alder [4+2] Cycloaddition** | 1,3-Butadiene + acrolein → cyclohex-3-ene-1-carbaldehyde; s-trans → s-cis rotation & concerted pericyclic closure (`to: [end, X]` bond targeting) | Engine Spec · 3 frames · **11/11** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/diels-alder/) · [`topics/diels-alder/`](topics/diels-alder/) |
| **Alkene HBr Addition (Markovnikov)** | Propene + HBr → 2-bromopropane; regioselective π-protonation via secondary carbocation intermediate and bromide capture | Engine Spec · 3 frames · **12/12** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/alkene-hbr-addition/) · [`topics/alkene-hbr-addition/`](topics/alkene-hbr-addition/) |
| **SN2 with Inversion** | (R)-2-Bromobutane + N₃⁻ → (S)-2-azidobutane; backside attack in one step, R becomes S (2 arrows) | Engine Spec · 2 frames · **8/8** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn2-azide-inversion/) · [`topics/sn2-azide-inversion/`](topics/sn2-azide-inversion/) |
| **SN1 Solvolysis** | *tert*-Butyl bromide + water → *tert*-butanol; ionisation first, then capture of the carbocation (4 arrows) | Engine Spec · 4 frames · **23/23** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/sn1-tert-butyl-bromide/) · [`topics/sn1-tert-butyl-bromide/`](topics/sn1-tert-butyl-bromide/) |
| **E2 Anti Elimination** | *meso*-1,2-Dibromo-1,2-diphenylethane → (E)-1-bromo-1,2-diphenylethene; anti-periplanar and stereospecific (3 arrows) | Engine Spec · 2 frames · **10/10** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e2-anti-elimination/) · [`topics/e2-anti-elimination/`](topics/e2-anti-elimination/) |
| **E1 Dehydration** | 1-Methylcyclohexanol → 1-methylcyclohexene; tertiary carbocation and Zaitsev's rule (5 arrows) | Engine Spec · 4 frames · **21/21** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/e1-dehydration/) · [`topics/e1-dehydration/`](topics/e1-dehydration/) |
| **Acidic Epoxide Opening** | 2,2-Dimethyloxirane + methanol → 2-methoxy-2-methylpropan-1-ol; attack at the more substituted carbon (6 arrows) | Engine Spec · 4 frames · **22/22** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/epoxide-opening-acid/) · [`topics/epoxide-opening-acid/`](topics/epoxide-opening-acid/) |
| **Grignard Addition** | CH₃MgBr + benzaldehyde → 1-phenylethanol; addition and acidic work-up drawn separately (6 arrows) | Engine Spec · 4 frames · **21/21** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/grignard-addition/) · [`topics/grignard-addition/`](topics/grignard-addition/) |
| **Wittig Olefination** | Methylenetriphenylphosphorane + benzaldehyde → styrene; [2+2] and retro-[2+2] through an oxaphosphetane (8 arrows) | Engine Spec · 5 frames · **25/25** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/wittig-olefination/) · [`topics/wittig-olefination/`](topics/wittig-olefination/) |
| **Claisen Condensation** | 2 Ethyl acetate → ethyl acetoacetate; addition–elimination, with the final deprotonation driving the equilibrium (14 arrows) | Engine Spec · 6 frames · **43/43** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/claisen-condensation/) · [`topics/claisen-condensation/`](topics/claisen-condensation/) |
| **Michael Addition** | Diethyl malonate + methyl vinyl ketone; conjugate addition to the β carbon gives a 1,5-dicarbonyl compound (10 arrows) | Engine Spec · 4 frames · **26/26** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/michael-addition/) · [`topics/michael-addition/`](topics/michael-addition/) |
| **Cannizzaro Reaction** | 2 Benzaldehyde + HO⁻ → benzoate + benzyl alcohol; direct hydride transfer (7 arrows) | Engine Spec · 4 frames · **22/22** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/cannizzaro-reaction/) · [`topics/cannizzaro-reaction/`](topics/cannizzaro-reaction/) |
| **Friedel–Crafts Acylation** | Benzene + acetyl chloride / AlCl₃ → acetophenone; acylium ion and arenium ion (8 arrows) | Engine Spec · 6 frames · **33/33** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/friedel-crafts-acylation/) · [`topics/friedel-crafts-acylation/`](topics/friedel-crafts-acylation/) |
| **Hydroboration–Oxidation** | Propene → propan-1-ol; anti-Markovnikov syn addition, then carbon migrates from boron to oxygen (9 arrows) | Engine Spec · 7 frames · **39/39** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/hydroboration-oxidation/) · [`topics/hydroboration-oxidation/`](topics/hydroboration-oxidation/) |
| **Radical Bromination** | Isobutane + Br₂ (light) → *tert*-butyl bromide; every fishhook is checked bond by bond (10 arrows) | Engine Spec · 5 frames · **36/36** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/radical-bromination/) · [`topics/radical-bromination/`](topics/radical-bromination/) |
| **Beckmann Rearrangement** | (E)-Acetophenone oxime → acetanilide; the phenyl group anti to –OH migrates (14 arrows) | Engine Spec · 7 frames · **41/41** | [Open Live](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/topics/beckmann-rearrangement/) · [`topics/beckmann-rearrangement/`](topics/beckmann-rearrangement/) |

---

## Desktop App

The standalone app combines 22 topics, arrow practice, molecular analysis, the structure canvas and a mechanism studio. You can practise, draw, check and export offline. Database lookups and remote model calls are opt-in.

<p align="center"><img src="docs/assets/app-reaction-en.png" width="920" alt="Dark appearance with the balance, formula and reaction-family panel"></p>

<table><tr>
<td width="50%"><img src="docs/assets/app-library.png" alt="Mechanism library: topic cards with curved-arrow covers (screenshot of an earlier version)"></td>
<td width="50%"><img src="docs/assets/app-studio.png" alt="Mechanism studio: edit the JSON spec on the left, verify and export on the right"></td>
</tr></table>

| Form | Download from [Releases](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/tag/v2.10.0) | Notes |
| --- | --- | --- |
| **macOS app** | [Universal DMG](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.dmg) · [ZIP](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0-macOS.zip) | Apple silicon and Intel, macOS 13+. Ad-hoc signed, without Apple notarization. |
| **Full app** | [Organic-Chemistry-Graph-2.10.0.html](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Graph-2.10.0.html) | Open in a current desktop browser. Includes the trainer and full topic pages. The editor loads on demand. |
| **Standalone trainer** | [Organic-Chemistry-Practice-2.10.0.html](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Practice-2.10.0.html) | One offline file contains all 67 exercises and explanations in English and Chinese. |
| **Research kit** | [Organic-Chemistry-Studio-2.10.0.zip](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip) | Includes the app, six editable schemes, five step-by-step mechanisms, reports, workflow inputs and the Python wheel. |

What the app does:

- **Overview**: a frame-by-frame Fischer esterification and quick SMILES analysis.
- **Mechanism library**: filter the 22 topics by category or keyword, read them in the app, and download the HTML page or the ChemDraw `.cdxml`.
- **Arrow practice** lets you pick a topic and step or use **Shuffle**. After solving a step, choose **Read full topic** to return to the corresponding frame.
- **Molecule workbench**: skeletal formula, formula, unsaturation, per-atom electron ledger, functional groups, TPSA, reference IR and pKa; export SVG or ChemDraw.
- **Reactions & Similarity** checks balance, shows [reaction center changes](#reaction-center-analysis) and compares molecular fingerprints.
- **Mechanism studio**: edit a mechanism spec in JSON and verify it frame by frame; once it passes, export an offline page, per-frame SVG and CDXML. It ships with 19 topic specs and a "reversed arrow" example that fails on purpose.

The app follows the system language by default. Switch with the `EN` / `中文` button at the bottom of the sidebar or with **View › Language** on macOS. All 19 practice topics have **English and Chinese** explanations, species labels and hints. Models draft and explain in the interface language. The engine's verification messages, the reference IR and pKa tables, and the original topic pages remain in Chinese.

### Online lookups and models (optional, off by default)

Both features are turned on by hand on the **Online & Models** page. While they are off the app makes no network requests at all; the overview shows how many requests this session has made.

| Feature | What it does | What gets sent | Available in |
| --- | --- | --- | --- |
| **Chemistry database lookups** | The molecule workbench can look up a structure by name ([OPSIN](https://www.ebi.ac.uk/opsin/) parses IUPAC names first, then [PubChem](https://pubchem.ncbi.nlm.nih.gov/) is asked) and check the formula, molecular weight, TPSA and H-bond donor/acceptor counts against the PubChem record | Only the name or SMILES you typed; no account needed | macOS app and single-file HTML |
| **Model API** | In the mechanism studio, describe a reaction and the model drafts a mechanism spec; the engine verifies it frame by frame, and if it fails, the report goes back to the model for a fix, up to 3 rounds. The model can also explain the current step | The reaction description, the spec and the verification report, sent to the service you set up | macOS app only |

There are two kinds of model source:

- **Claude**: paste an API key from the [Claude Console](https://platform.claude.com/); the default model is `claude-opus-5-5`. On the official API, server-side fallbacks are on (`fallbacks: "default"`): if a safety classifier declines a request on the main model, a fallback model finishes it, and the result says so.
- **OpenAI-compatible API**: enter a base URL, model name and key to use DeepSeek, Qwen (DashScope), Kimi, Doubao, Zhipu GLM, OpenAI and similar services; the settings page has presets for their URLs. Local services such as Ollama need no key.

Keys are stored only in the macOS Keychain and are bound to the base URL, so changing the URL means saving the key again. Requests are made by the app's native code, and once saved the key cannot be read back by the interface. Base URLs must use https; http is allowed only for this Mac (localhost, 127.0.0.1). Because the app is not signed with a Developer ID, macOS may ask once after an update before the app can read the Keychain item; choose **Always Allow**. Model APIs are billed by usage by your provider.

> **First launch on macOS**: the app is not signed with an Apple Developer ID, so macOS blocks it. Open **System Settings › Privacy & Security** and click **Open Anyway** near the bottom, or run `xattr -dr com.apple.quarantine "/Applications/Organic Chemistry Graph.app"` in Terminal.

Build from source: `npm run build:app` makes the single-file app, and `npm run build:app:mac` also makes the macOS app, `.zip` and `.dmg` (needs the Xcode command line tools). Output goes to `dist/`. The interface source is in [`app/`](app/).

---

## Edit a reaction and check the result

[Download the research kit](https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/Organic-Chemistry-Studio-2.10.0.zip), extract it and open `index.html`. Choose **编辑反应图** on the Diels–Alder example. Delete a bond and undo the edit to see how the toolbar responds. **Check reaction** sends the reaction SMILES back to the workbench for an element, isotope, charge and atom-map check.

<p align="center"><img src="docs/assets/canvas-en.png" width="940" alt="Diels–Alder reaction in the offline structure canvas with the balance and classification in the top toolbar"></p>

- **Keep your layout.** Export `.rsk` to retain labels, arrows and coordinates. Use **Open file** on the canvas to resume editing. For a hand-drawn reaction, assign reactants and products in the arrow's **Reaction roles** before transferring.
- **Classify a known reaction.** The [browser playground](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/#reactions) and the app rank 20 teaching families. Only the app and research kit include the drawing canvas. The workbench and toolbar support English and Chinese. The editor controls are in English and the kit index and reports are in Chinese.
- **Read predictions critically.** The [bundled model](skills/organic-chemistry-graph/assets/reaction-model.json) was evaluated on 210 teaching reactions, holding out each of 10 groups in turn. After applying its thresholds, it assigned 185 labels, 182 correctly, and abstained on 25. This internal check does not measure performance on new literature reactions. Review atom mappings and predicted NMR shifts. Missing reference data leaves a site blank.

### Reproduce an analysis

Use Python 3.10 or later. The command below installs the v2.10.0 wheel from GitHub Releases along with the Node runtime and extensions for atom mapping, drawing and spectroscopy. Omit `node` if Node.js 18+ is on your PATH.

```bash
python -m pip install "organic-chemistry-reaction[node,mapping,reshiki] @ https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction/releases/download/v2.10.0/organic_chemistry_reaction-2.10.0-py3-none-any.whl"
ochem classify "CCBr.[OH-]>>CCO.[Br-]"
ochem research "CCBr.[OH-]>>CCO.[Br-]" --map --reshiki --nmr -o study.zip
ochem research --verify study.zip
```

Extract `study.zip` and open `report.html`. It includes RDKit checks, bond changes, estimated product ¹H and ¹³C shifts, and links to editable files. To rerun the job from the extracted directory, use `ochem research --input workflow.json -o replay.zip`. The archive check verifies file integrity. It cannot validate the chemical interpretation.

[Editor and source notes](docs/embedded-editor.md) · [Methods and limitations](docs/research.md) · [Python package](https://pypi.org/project/organic-chemistry-reaction/)

## Quick Start

### 1. In the Browser (Zero Install)

| Surface | URL | What it does |
| --- | --- | --- |
| **Topic Catalog** | [felixjiashengfu.github.io/Organic-Chemistry-Reaction](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/) | Search all 22 verified topics and download individual offline pages |
| **Arrow practice** | […/practice/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/practice/) | Add arrows to numbered structures, inspect each step and revisit mistakes |
| **Interactive Playground** | […/playground/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/playground/) | Instant SMILES → SVG rendering, TPSA/IR/pKa analysis, molecule comparison, live mechanism verifier & HTML export |
| **MCP Overview Page** | […/mcp/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/mcp/) | Interactive reference for all 24 MCP tools, client copy snippets, and external open-source MCP pairing |
| **CHMB42 Course Archive** | […/courses/chmb42/](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/courses/chmb42/) | UTSC CHMB42 syllabi, IR spectroscopy notes, past summer exams with keys, and lab resources |

### 2. Connect to AI Agents (MCP + Agent Skill)

```bash
git clone https://github.com/FelixJiashengFu/Organic-Chemistry-Reaction.git
cd Organic-Chemistry-Reaction
node tools/install.mjs --dry-run   # Preview Skill install locations & platform MCP configs
node tools/install.mjs             # Install Agent Skill and print ready-to-paste client configs
```

Quick CLI setup for terminal agents (see [`docs/platforms.md`](docs/platforms.md) for JSON/TOML/HTTP configs across 20+ clients):

```bash
# Claude Code (server name must come before --env)
claude mcp add --scope user organic-chemistry-graph --env OCG_OUTPUT_DIR=/your/output/dir -- node /ABS/PATH/mcp/server.mjs

# OpenAI Codex CLI
codex mcp add organic-chemistry-graph --env OCG_OUTPUT_DIR=/your/output/dir -- node /ABS/PATH/mcp/server.mjs

# Gemini CLI (--env goes at the end)
gemini mcp add --scope user organic-chemistry-graph node /ABS/PATH/mcp/server.mjs --env OCG_OUTPUT_DIR=/your/output/dir
```

Start Streamable HTTP (`/mcp`) + legacy SSE (`/sse`) mode for web connectors (Claude.ai, ChatGPT, Dify, Coze):

```bash
node mcp/server.mjs --http --port 8848
```

### 3. CLI (`ochem`) & Test Suite

```bash
node skills/organic-chemistry-graph/scripts/ochem.mjs analyze "COc1ccccc1C(=O)O"
node skills/organic-chemistry-graph/scripts/ochem.mjs groups  "CC(=O)Oc1ccccc1C(=O)O"
node skills/organic-chemistry-graph/scripts/ochem.mjs compare "CCO" "COC"
node skills/organic-chemistry-graph/scripts/ochem.mjs check   "CC(=O)O.OCC>>CC(=O)OCC.O"
node skills/organic-chemistry-graph/scripts/ochem.mjs stereo  "C[C@H:1](Br)CC.[OH-]>>C[C@@H:1](O)CC.[Br-]" --expect inversion
node skills/organic-chemistry-graph/scripts/ochem.mjs page    topics/fischer-esterification/spec.json -o /tmp/fischer.html
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml   topics/fischer-esterification/spec.json -o /tmp/fischer.cdxml

npm test               # Python tests skip when NVKChem or RDKit is absent
```

### 4. Install with pip (PyPI)

Use Python 3.10+ to install from [PyPI](https://pypi.org/project/organic-chemistry-reaction/2.10.0/). Choose one installation command based on whether you have Node.

```bash
python -m pip install organic-chemistry-reaction==2.10.0          # Node >= 18 already installed
python -m pip install "organic-chemistry-reaction[node]==2.10.0"  # also installs Node from PyPI

ochem analyze "COc1ccccc1C(=O)O"                  # the same CLI as node .../ochem.mjs
organic-chemistry-reaction-mcp                    # MCP server (stdio; --http for remote mode)
python -m organic_chemistry_reaction              # version, the Node in use, the skill directory
```

From Python, `from organic_chemistry_reaction import ochem` and call `ochem("analyze", "CCO")` to get the parsed JSON. The package ships the same `mcp/` and skill files as this repository; see [docs/PYPI.md](docs/PYPI.md).

### Optional NVKChem rendering

Five of the 19 spec-driven topics ship with two sets of embedded diagrams. Readers can switch views and download SVGs offline. Hand-authored animations and the Playground use the built-in OCG renderer.

Local [MCP](mcp/README.md) clients using stdio can pass `"renderer": "nvkchem"` to `render_structure` for an SVG or `build_mechanism_page` for a dual-view HTML page. Both tools default to `ocg`. HTTP and SSE support only `ocg`.

To generate new figures, install [NVKChem 1.0.6](https://github.com/SBP359/NVKChem) (MIT) with Python 3.10 or later. Run these commands from the repository root, or set `OCG_NVKCHEM_PYTHON` to a Python executable with the package installed.

```bash
uv venv .venv --python 3.12
uv pip install nvkchem==1.0.6
node skills/organic-chemistry-graph/scripts/ochem.mjs render "CC(=O)O" --nvkchem -o dist/acetic.svg
node skills/organic-chemistry-graph/scripts/ochem.mjs frame topics/diels-alder/spec.json --frame 2 --nvkchem -o dist/cycloaddition.svg
node skills/organic-chemistry-graph/scripts/ochem.mjs page topics/fischer-esterification/spec.json --nvkchem -o dist/fischer.html
npm run build:topics:nvkchem
```

Frame numbers start at 1. Use `build:topics:nvkchem` for publication. The original `build:topics` and `build:fischer` commands produce OCG-only pages. Both renderers use the same OCG molecular graph and 2D layout. The 2D drawing does not infer configuration from `@`, `/` or `\`.

OCG checks the full mechanism before NVKChem validates each requested scene. Both checks block export on errors, with one documented exception for two-coordinate Br⁺. NVKChem 1.0.6 applies the neutral Br bond-order limit of 1. The second bromination frame preserves the OCG-verified structure and flags the discrepancy on the page and in the SVG description. The displayed check counts come from OCG.

### Optional stereochemistry check (RDKit)

`check` and `verify` read connectivity only. They do not read `@` / `@@` or `/` `\` in SMILES, so for one and the same SN2, inversion and retention look identical to them:

```bash
ochem check "C[C@@H](Br)CC.[OH-]>>C[C@H](O)CC.[Br-]"     # inversion, chemically right → balanced: true
ochem check "C[C@@H](Br)CC.[OH-]>>C[C@@H](O)CC.[Br-]"    # retention, chemically wrong → balanced: true
```

The `stereocenters` field of `groups` finds candidate stereocentres by topological equivalence classes only, and says so: it does not parse the `@`/`\` designations in SMILES. A mechanism spec can therefore balance perfectly and still draw the wrong configuration, with nothing in the verification saying a word.

`ochem stereo` and the MCP tool `check_stereochemistry` fill that gap: they line up the stereocentres on both sides by atom map number and compare how their substituents are arranged. RDKit reads the structures and supplies the R/S labels, which are only displayed. Install [RDKit](https://www.rdkit.org/) (BSD-3-Clause) with Python 3.10 or later, or `pip install "organic-chemistry-reaction[rdkit]==2.10.0"`; `OCG_RDKIT_PYTHON` points at a specific interpreter.

```bash
pip install "organic-chemistry-reaction[rdkit]==2.10.0"
ochem stereo "[CH3:1][C@H:2]([Br:3])[CH2:4][CH3:5].[OH-:6]>>[CH3:1][C@@H:2]([OH:6])[CH2:4][CH3:5].[Br-:3]" --expect inversion
# → "ok": true, centers: [{ "map": 2, "before": "S", "after": "R", "method": "dummy-aligned", "verdict": "pass" }]
# change the product to [C@H:2] (retention) → "ok": false, exit code 2
```

`--expect` takes `inversion` (backside SN2), `retention` (neighbouring-group participation, two inversions), `racemize` (SN1; facts only) or `any` (the default; facts only). Three kinds of verdict come back:

| Verdict | What is judged |
| --- | --- |
| Stereocentres that make or break a bond | whether they invert or retain as `--expect` says |
| Stereocentres that take no part in the reaction | whether they changed quietly — **always an `error`, whatever `--expect` says** |
| Double bonds with a configuration on both sides | whether `E`/`Z` moved |

The result also carries the balance verdict from `check`: when the atom maps do not line up, there is nothing to compare configurations against. Exit code 0 passes and 2 fails, as with `check` and `verify`.

**Why not simply compare R/S on both sides.** Swapping a substituent can reorder the CIP priorities, so the label changes while the geometry does not, and the other way round. Replace the Br of `CH3-CHBr-CH2OH` with CN: Br ranks first in the reactant, while in the product CH2OH moves up to first and CN drops to second. Those two priorities trade places, so a step that **retains** configuration looks like an inversion. The tool therefore compares geometry: it pairs the four substituents of the centre on both sides, by atom map number or, without one, by structure, treats the one that was exchanged as the same placeholder (`method` reads `dummy-aligned`), and checks whether the arrangement changed. If the substituents cannot be paired, the verdict is `unknown` with a `reason`; labels are only displayed.

The offline classifier and core engine work without RDKit. Stereochemistry checks and research analysis require RDKit.

---

## Core Capabilities

| | Capability | Details |
| --- | --- | --- |
| ⚛️ | **Zero-Dep Chemical Graph Engine** | Pure ES modules in [`core/`](core/) (Node ≥ 18 / Deno / browser): parses SMILES (charges, atom maps, isotopes `[13C]`/`[2H]`, aromatic Kekulization) and computes formulas, MW, monoisotopic mass, resonance-invariant unsaturation, electron counts, and per-atom valence diagnostics. |
| 🎯 | **Arrow-by-Arrow Electronic Ledger** | Derives expected bond-order deltas and lone-pair transfers directly from each curved arrow's `from` / `to` fields and checks them against the drawn next frame—flagging reversed arrows, hypervalent violations, and unannotated proton transfers. |
| 🔬 | **Stereochemistry guard (optional)** | `ochem stereo` and the MCP tool `check_stereochemistry` line up the stereocentres on both sides by atom map number and use RDKit's CIP rules to judge whether reacting centres invert or retain as expected, whether spectator centres changed quietly, and whether `E`/`Z` moved — the layer the electronic ledger cannot see. When substituent priorities trade places, it aligns with a dummy atom first, so retention is never mistaken for inversion. |
| 🧪 | **Cheminformatics & Spectra** | [`core/descriptors.js`](core/descriptors.js) computes Hückel aromaticity, 30+ functional groups, Ertl TPSA, HBD/HBA, rotatable bonds, Fsp³, Lipinski checks, per-atom hybridization, topological stereocenter candidates, teaching IR bands & pKa ranges, plus Morgan circular fingerprint Tanimoto similarity. |
| 🌐 | **Keyless Open-Source Chem APIs** | Built-in EMBL-EBI OPSIN (systematic IUPAC → SMILES) and NCBI PubChem PUG REST / View (XLogP, synonyms, GHS hazard pictograms & H/P statements, 2D similarity search), verified locally before returning; set `OCG_OFFLINE=1` for strict air-gapped environments. |
| 🎨 | **Single-File Offline SVG & HTML** | Generates light/dark adaptive skeletal SVGs (⊕/⊖ badges, paired lone-pair dots, radical dots, purple/teal/amber tracking rings) and self-contained interactive HTML mechanism pages. |
| ⚗️ | **Editable ChemDraw export** | `core/cdxml.js` writes each verified frame to CDXML: structures, red curved arrows (fishhooks included), lone pairs, ⊕/⊖ bound to their atoms and tracking circles stay where the page draws them, and hydrogens moved in proton transfers stay separate atoms. The merged ChemDraw Skill then reads every structure back and compares its InChIKey with the spec. |
| 🖥️ | **Browser Playground** | Draw structures, verify balanced reactions, compare molecules by Tanimoto similarity, inspect IR/pKa estimations, and validate/export mechanism pages directly in your browser. |

---

## How It Works

```mermaid
flowchart LR
    I["<b>Inputs</b><br/>SMILES / Reaction SMILES<br/>Mechanism JSON / Chemical Name"] --> C["<b>core/ Zero-Dep Engine</b><br/>smiles · chem · descriptors<br/>layout · mechanism · svg · page"]
    C --> V{"<b>Automated Ledger Check</b><br/>Valence · Balance · Curved Arrows"}
    V -- "Verified per atom" --> O1["<b>Offline Single-File HTML</b><br/>Hand-drawn SVG · Atom Tracking"]
    V -- "Interactive UI" --> O2["<b>Playground & ochem CLI</b><br/>Structure SVG · TPSA / IR / Compare"]
    V -- "Agent Bridge" --> O3["<b>24-Tool MCP & Skill</b><br/>Local Checks + OPSIN / PubChem"]
```

<details>
<summary><b>Unsaturation Convention & Curved-Arrow Specification Details</b></summary>

- **Resonance-invariant unsaturation (`unsaturation`)**: Drawing different resonance contributors or relocating formal charges does not change unsaturation (e.g., both `CS(C)=O` and `C[S+](C)[O-]` for DMSO return `0`). For standard neutral closed-shell molecules this equals `rings + piBonds`; for hypervalent centers (S, P, etc.) expanded beyond an octet, extra electron pairs are subtracted (DMSO = `0`, SF₆ = `−2`). Raw topological rings + π bonds are separately exposed as `ringsPlusPi`.
- **Curved-arrow conventions**:
  1. Every red curved arrow represents one electron pair moving from a valid electron source (`from`: lone pair, negative charge, or bond) to an electron sink (`to`).
  2. Attacking an external atom `X` from a bond `[A, B]` **must disambiguate the bond-forming endpoint**: write `to: [B, X]` (bond-forming end first, e.g., `from: ["ene:1", "ene:2"], to: ["ene:1", "hbr:3"]`). Passing a bare target atom raises a verification error.
  3. Verification depends strictly on `from`/`to` and atom maps—never layout heuristics—and compares deduced bond-order and lone-pair deltas against the next frame.
  4. Single-electron steps use fishhook arrows (`kind: "single"`), one electron each; single-electron transfer is a dashed fishhook; tracked atoms use purple / teal / amber circles. The hand-drawn Birch pages keep their `e⁻` markers. See [`conventions.md`](skills/organic-chemistry-graph/references/conventions.md) §3.

</details>

---

## CDXML

<a id="chemdraw-skill"></a>[`chemdraw/`](chemdraw/) is [ChemDraw Skill](https://github.com/ZiChenWang114514/chemdraw-skill) by ZiChenWang114514, merged with `git subtree` so its layout and tests stay as upstream has them. It builds and checks editable ChemDraw files with `cdxml_toolkit`: figures in 28 journal and group house styles (JACS, Angew, Nature, Science, …), structures recognised from images or PDFs (DECIMER and other OCSR engines), Markush structures, SAR and substrate-scope tables from Excel, stoichiometry, and ChemDraw objects in Word and PowerPoint. See [`chemdraw/README.md`](chemdraw/README.md).

The split: this project decides **whether a mechanism holds** (per-atom ledger, arrow checks, interactive pages); ChemDraw Skill makes **publication-grade editable figures**. CDXML connects them:

```bash
# Verified mechanism → ChemDraw file; ChemDraw Skill reads every structure back and compares it
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml topics/eas-bromination/spec.json -o eas.cdxml --check
# Selected frames, or a single molecule
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml topics/diels-alder/spec.json --frame 2,3 -o da.cdxml
node skills/organic-chemistry-graph/scripts/ochem.mjs cdxml "CC(=O)Oc1ccccc1C(=O)O" -o aspirin.cdxml
# The other way: list the structures in .cdxml / .cdx / .mol / .sdf / Office files with a ledger check each
node skills/organic-chemistry-graph/scripts/ochem.mjs read drawing.cdxml
# Every ChemDraw Skill command (cdx.py)
node skills/organic-chemistry-graph/scripts/ochem.mjs chemdraw doctor --text
node skills/organic-chemistry-graph/scripts/ochem.mjs chemdraw draw --name aspirin aspirin-acs.cdxml
```

- Export needs no dependencies and also runs in the browser and Deno. `npm run build:cdxml` writes `topics/<id>/<id>.cdxml` for each topic, and pages built by `ochem page` carry a "⬇ ChemDraw (.cdxml)" download embedded in the single file.
- `--check`, `read` and `chemdraw` need the ChemDraw Skill Python runtime: `npm run chemdraw:install` (which also installs the `chemdraw` and `chemdraw-figures` Skills into `~/.claude/skills` and `~/.agents/skills`) or `node tools/install.mjs --with-chemdraw`. `npm run chemdraw:doctor` shows its state. Native PNG rendering and Office embedding also need ChemDraw desktop.
- Coordinates are scaled with the label size, so lone pairs, charges and arrow ends sit next to labels as on the page; in ChemDraw use *File › Apply Document Settings from* to switch to ACS Document 1996 or another style. When a spec leaves stereo open, readback derives E/Z from the 2D drawing; the check then compares connectivity and protonation and says so.
- Updating from upstream: `git subtree pull --prefix=chemdraw https://github.com/ZiChenWang114514/chemdraw-skill.git main --squash`. The merge changed two upstream files: `chemdraw/package.json` (declares CommonJS so the root `"type": "module"` does not affect `chemdraw/site/*.js`) and `chemdraw/tests/test_runtime_baseline.py` (understands the subfolder prefix). Upstream tests run inside `chemdraw/`: `npm run test:chemdraw`.

---

## MCP and Open-Source Ecosystem

`mcp/server.mjs` exposes **24 MCP tools** (23 over HTTP or SSE; `research_reaction` is local only, and `read_structure_file` takes only `text` remotely) and **3 workflow prompts** over stdio, Streamable HTTP (`/mcp`), and legacy SSE (`/sse`), isolated with worker-thread execution timeouts and strict `OCG_OUTPUT_DIR` path confinement. See [`mcp/README.md`](mcp/README.md) for all environment variables (`OCG_TOKEN`, `OCG_OFFLINE`, `OCG_TOOL_TIMEOUT_MS`, `OCG_PUBCHEM_BASE`, `OCG_OPSIN_BASE`).

<details>
<summary><b>Inspect All 24 MCP Tools & 3 Prompts</b></summary>

| Category | Name | Purpose | Network |
| --- | --- | --- | --- |
| **Structure & Descriptors** | `analyze_molecule` | SMILES → formula, MW, unsaturation, electron ledger, per-atom valence diagnostics | Offline |
| | `analyze_functional_groups` | 30+ functional groups, Ertl TPSA, Lipinski Ro5, hybridization, stereocenters, IR & pKa | Offline |
| | `compare_molecules` | Morgan circular fingerprint Tanimoto similarity, formula diff, isomer classification | Offline |
| | `render_structure` | House-style adaptive SVG (⊕/⊖, lone pairs, radicals, tracking circles) | Offline |
| **Reactions & Mechanisms** | `check_reaction` | Checks balance and reports net atom and bond changes. Attempts mapping for unnumbered reactions by default. Use `auto_map: false` to skip inference. | Offline |
| | `balance_reaction` | Finds coefficients, proposes missing small molecules, balances redox in acid or base | Offline |
| | `classify_reaction` | Offline reaction family, nearest examples and abstention reason | Offline |
| | `research_reaction` | RDKit properties, conservation and bond changes, optional Chython mapping and product shift estimates | Local stdio |
| | `check_stereochemistry` | Compares configuration across a mapped reaction: whether reacting centres invert or retain as expected, whether spectator centres changed, and whether `E`/`Z` moved (needs `rdkit`) | Offline |
| | `verify_mechanism` | Per-frame valence, conservation, and arrow-deduced bond/lone-pair delta verification | Offline |
| | `suggest_arrows` | Derives curved arrows from the bond and electron changes between two frames and lists the alternatives | Offline |
| | `draft_mechanism` | Drafts and verifies a mechanism spec from `frame1>>frame2>>frame3` | Offline |
| | `build_mechanism_page` | Verifies spec JSON and exports an offline-ready single-file HTML mechanism page | Offline |
| **ChemDraw** | `export_cdxml` | Exports a verified mechanism (all or selected frames) or one SMILES as editable CDXML; locally, `check` reads it back with ChemDraw Skill | Offline |
| | `read_structure_file` | Reads `.mol` / `.sdf` / `.rxn` (built in, also as text) and `.cdxml` / `.cdx` / Office files (local, needs the ChemDraw Skill runtime) with a ledger check each | Offline |
| **Catalog & Docs** | `list_topics` / `get_topic` | Browse and inspect the 22 verified topics and their specs | Offline |
| | `get_style_guide` | Returns the SVG style rules and JSON specification guide | Offline |
| | `search` / `fetch` | ChatGPT Deep Research-compatible search & document retrieval | Offline |
| **Open-Source Services** | `name_to_smiles` | EMBL-EBI OPSIN (primary) + PubChem fallback for IUPAC → locally verified SMILES | Optional |
| | `lookup_compound` | NCBI PubChem CID, canonical SMILES, InChIKey, XLogP, synonyms + local verification | Optional |
| | `get_compound_safety` | PubChem PUG View GHS pictograms, signal words, and H/P hazard statements | Optional |
| | `search_similar_compounds` | PubChem 2D structural similarity search with physicochemical summaries | Optional |
| **Prompts** | `draw_mechanism` / `spectroscopy_and_structure` / `lab_safety_prep` | Guided prompts for mechanism breakdown, functional-group/IR analysis, and lab safety prep | — |

</details>

Need 3D conformers, bulk SMARTS matching, retrosynthesis, or QSAR dataset curation alongside Organic Chemistry Graph? Pair seamlessly with open-source community chemistry MCP servers documented in [`docs/platforms.md`](docs/platforms.md) §6:

- [`OSU-NLP-Group/ChemMCP`](https://github.com/OSU-NLP-Group/ChemMCP) · Retrosynthesis, forward reaction prediction, and property models
- [`tandemai-inc/rdkit-mcp-server`](https://github.com/tandemai-inc/rdkit-mcp-server) · Full Python RDKit bindings (3D conformers, force fields, SMARTS)
- [`molML/ChemLint`](https://github.com/molML/ChemLint) · Molecular dataset curation, Bemis–Murcko scaffolds, and activity cliffs
- [`Augmented-Nature/PubChem-MCP-Server`](https://github.com/Augmented-Nature/PubChem-MCP-Server) · Deep PubChem BioAssay and patent mining

### Open-source chemistry tools that pair with this one

The core verifies and renders mechanisms. Optional extensions add structure checks, atom mapping and NMR predictions. The table includes both integrated and complementary tools. The licence column was read from each repository's own `LICENSE` and from PyPI metadata; versions are as of December 2026.

| Gap it fills | Tool | Licence | How it connects |
| --- | --- | --- | --- |
| Molecular properties and stereo checks | [RDKit](https://www.rdkit.org/) | BSD-3-Clause | `ochem stereo` and `ochem research` |
| Optional research mapping | [Chython ONNX](https://pypi.org/project/chython-rxnmap/) | LGPL-3.0-or-later | `ochem research --map` runs locally for unnumbered reactions and preserves supplied mappings |
| Drawing and shift estimates | [ReShiki](third_party/reshiki/README.md) | MIT option, separate data and component terms | In-app editor, `--reshiki` and `--nmr` |
| Alternative mapping | [RXNMapper](https://github.com/rxn4chemistry/rxnmapper) | MIT | Numbers the atoms of a reaction automatically; its output feeds straight into `ochem check` (which verifies that each map number keeps its element) and into a mechanism spec |
| External reaction naming | [rxn-insight](https://github.com/schwallergroup/rxn-insight) | MIT | One call returns the class and the name (esterification, nitration, Suzuki, Diels–Alder, …), ready for a spec's `title` / `title_en`; it bundles RXNMapper already |
| Real literature conditions and yields | [Open Reaction Database](https://github.com/open-reaction-database/ord-schema) | Apache-2.0 for the code, **CC BY-SA 4.0 for the data** | The data licence matches this project's prose licence. The data lives as parquet on a Hugging Face mirror, and a subset can be downloaded on its own |
| Retrosynthetic routes | [AiZynthFinder](https://github.com/MolecularAI/aizynthfinder) | MIT | Plans multi-step routes, which this project then draws step by step. **Needs Python 3.10–3.12**, so it cannot share a 3.13 environment with RXNMapper: give it its own environment or Docker |
| Barriers and reaction paths | [GFN2-xTB](https://github.com/grimme-lab/xtb) | LGPL-3.0-or-later | Called as a CLI subprocess, which forms no combined work. The PyPI package stopped at 2022 and has no cp313 wheel, so use the GitHub release binary or conda-forge |
| Rigorous transition-state search | [autodE](https://github.com/duartegroup/autodE) | MIT | Conformer search, NEB and a frequency check, which is stricter than a hand-rolled scan. conda-forge only; it does not install from PyPI |

**Three pitfalls already hit.**

1. **RXNMapper fails on a fresh install.** Its bundled weights are in the pre-PyTorch-1.6 pickle format, and torch ≥ 2.6 defaults to `weights_only=True`, so loading raises `UnpicklingError`. Convert the weights to safetensors (ALBERT shares its embedding tensors, so `detach().clone()` them before `save_file`), or pin `torch` below 2.6.
2. **RXNMapper does not map hydrogens.** It handles heavy atoms only, so implicit hydrogens get no number, while a spec here needs a transferred proton written as an explicit `[H:n]`. Its output is therefore enough for `check` (overall balance) but not enough to generate a mechanism spec on its own: the proton still needs a number from somewhere.
3. **xTB without a solvent model produces a barrier that is simply wrong.** For one SN2 (bromoethane + hydroxide), a gas-phase relaxed scan climbs monotonically to **+56 kcal/mol** — the first optimization stretches C–Br from 1.94 Å to 3.63 Å, so the curve is not that reaction at all. Add `--alpb water` and the same scan starts at C–Br 1.94 Å, passes through C–O 2.19 Å / C–Br 2.50 Å (a textbook SN2 transition state) and ends at C–O 1.40 Å, giving ΔE‡ ≈ **3.9 kcal/mol** and ΔE ≈ **−58 kcal/mol**. `xtb --path` also fails to converge on this intermolecular reaction; a constrained relaxed scan is steadier. A semi-empirical absolute value is not trustworthy, so use the number only to rank two competing paths.

**Two kinds of data whose licence does not fit — keep them out of the repository.** This project is AGPL-3.0-only plus CC BY-SA 4.0, and ShareAlike is incompatible with NonCommercial and with NoDerivatives:

- The [IUPAC Digitized pKa Dataset](https://github.com/IUPAC/Dissociation-Constants) is **CC BY-NC 4.0** (no commercial use). For pKa prediction, [Uni-pKa](https://github.com/dptech-corp/Uni-pKa) (Apache-2.0) is an alternative.
- [RMechDB / PMechDB](https://deeprxn.ics.uci.edu/pmechdb) are **CC BY-NC-ND**. They store each elementary step as a balanced SMIRKS with an "arrow code", which maps almost one to one onto the `arrows` field here, but NC and ND both block inclusion: download them yourself and use them as a reference only.
- The atom-mapping model [LocalMapper](https://github.com/snu-micc/LocalMapper) is **CC BY-NC-SA 4.0**, so it is out too.

**Pipeline order.** Mapping → this project's balance and atom-map checks → the stereochemistry check → the frame-by-frame ledger → the drawing. pKa, barriers and literature evidence fire only where there is a dispute, and never block the drawing. The two slow ones (retrosynthesis, xTB) belong in asynchronous jobs rather than blocking calls, and a model should not run them on every step.

---

## Course Materials

| Directory | Contents | Online |
| --- | --- | --- |
| [`courses/chmb42`](courses/chmb42/) | UTSC CHMB42 Organic Chemistry II archive: syllabi (Summer 2026 & Winter 2015), CHMB41 review checklist, Lecture 4 IR spectroscopy slides, 2010 / 2018 / 2019 / 2022 summer finals (3 with answer keys), Week 11 FSG heterocycles, Lab 4 (benzil reduction) seminar, lab report template & original lab report, and research infographic (18 PDF / Word files) | [`courses/chmb42/index.html`](https://felixjiashengfu.github.io/Organic-Chemistry-Reaction/courses/chmb42/) |

---

## Project Rules

1. **Zero external resources in HTML pages**: No CDNs, external fonts, or third-party scripts; `build.mjs` aborts on external references (reference bibliography links excluded).
2. **Every rendered structure must verify cleanly**: `verify.mjs` / `core/` recompute valences, formal charges, radical parities, step conservation, and structural assertions from the rendered scene data.
3. **Strict curved-arrow notation**: Full curved arrows trace two-electron flow (`to: [bondEnd, targetAtom]` required when forming a bond from a bond); fishhook arrows move one electron each; tracked atoms use purple / teal / amber rings.
4. **Explicit provenance layers**: Separate original problem images, verified math, literature context, and teaching simplifications.
5. **Bilingual terminology**: Technical nouns and mechanistic verbs include Chinese–English equivalents plus a glossary table per page.
6. **`main`-branch discipline & LF endings**: Single `main` branch and `.gitattributes`-enforced LF line endings across all source, doc, and SVG files.

<details>
<summary><b>Repository Layout</b></summary>

```text
Organic-Chemistry-Graph/
├── index.html                                   Main adaptive catalog page
├── README.md / README.en.md                     Bilingual documentation (CN / EN)
├── .nojekyll / .gitattributes                   GitHub Pages toggle & repo-wide LF enforcement
├── package.json                                 test / sync / build:topics / build:practice / build:playground
├── core/                                        Zero-dep engine (elements, smiles, chem, layout, descriptors, mechanism, svg, page)
├── docs/
│   ├── assets/logo.svg · hero-preview.svg       Brand icon & hero dual-panel showcase
│   └── platforms.md                             MCP & Skill setup across 20+ AI platforms
├── playground/index.html                        Browser structure & mechanism workbench
├── practice/                                    Arrow trainer source and standalone index.html
├── mcp/                                         MCP server (server.mjs, index.html, synced lib/, docs/, catalog.json)
├── skills/organic-chemistry-graph/              Agent Skill (SKILL.md, scripts/ochem.mjs, references/, assets/)
├── tools/                                       sync.mjs, build-playground.mjs, pack-skill.mjs, install.mjs
├── tests/                                       node --test suite (core, descriptors, mechanism, render, MCP, CLI, NVKChem)
├── courses/chmb42/                              UTSC CHMB42 course materials archive
└── topics/                                      22 verified topics (3 hand-drawn and 19 spec-driven)
    ├── birch-anisic-acid-steps/                 11 frames, hand-crafted SVG (92/92)
    ├── birch-anisic-acid-animation/             13-scene 2D interpolated animation (74/74)
    ├── ruo4-phenyl-to-cooh/                     11 frames 2D + 9-scene 3D ball-and-stick (76/76 + 43/43)
    ├── fischer-esterification/                  PADPED esterification (42/42, spec.json → HTML)
    ├── aldol-condensation/                      Aldol addition & E1cb (39/39, spec.json → HTML)
    ├── eas-bromination/                         Benzene bromination / Wheland intermediate (21/21, spec.json → HTML)
    ├── diels-alder/                             Concerted [4+2] cycloaddition (11/11, spec.json → HTML)
    └── alkene-hbr-addition/                     Markovnikov alkene hydrobromination (12/12, spec.json → HTML)
```

</details>

---

## License

This repository is released together with [ChemDraw Skill](https://github.com/ZiChenWang114514/chemdraw-skill) by ZiChenWang114514 and uses its two copyleft licenses; [LICENSING](LICENSING) lists which files fall under which:

- **Code** (`core/`, `mcp/`, `skills/*/scripts/`, `tools/`, `tests/`, scripts embedded in pages, and the code in `chemdraw/`) is licensed under [AGPL-3.0-only](LICENSE). Anyone who runs a modified version as a network service must offer its source to the users of that service.
- **Prose and figures** (READMEs, docs, SKILL.md, topic specs and page text, and the prompts and style cards in `chemdraw/`) are licensed under [CC BY-SA 4.0](LICENSE-CC-BY-SA-4.0.txt).
- [ReShiki 0.18.0](third_party/reshiki/README.md) is included under the MIT option for its original code. Its fonts, data and other third-party components retain their [own terms](third_party/reshiki/licenses/NOTICE).
- Course files under [`courses/`](courses/) belong to their original authors and institutions and are excluded. The upstream cdxml-toolkit code in `chemdraw/toolkit/` keeps its MIT License; other third-party material is listed in [`chemdraw/LICENSING`](chemdraw/LICENSING).

v1.0.0 and earlier releases, published before the merge under the MIT License, remain available under it.
