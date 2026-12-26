"""Render OCG's already checked and positioned frames via NVKChem, over JSON stdio."""

from dataclasses import dataclass, replace
import json
import math
import sys
from xml.etree import ElementTree
from xml.sax.saxutils import escape

try:
    import nvkchem as nvk
    if nvk.__version__ != "1.0.6":
        raise ImportError(f"expected nvkchem==1.0.6, got {nvk.__version__}")
    from nvkchem.core.primitives import HighlightPanel, PlusSign, RenderedCurvedArrow
except ImportError as exc:
    print(exc, file=sys.stderr)
    sys.exit(3)


PALETTE = {
    "purple": ("#eeedfe", "#534ab7"), "teal": ("#e1f5ee", "#0f6e56"),
    "amber": ("#fdf1d8", "#a5640b"), "blue": ("#e3eefc", "#2a66ad"),
}
BR_WARNING = "NVKChem 1.0.6 将 Br 的键级和上限设为 1，因而对二配位 Br⁺ 报超价。图中保留了通过 OCG 电子账核验的结构。"


class PositionedMolecule(nvk.Molecule):
    """Keep OCG's free slots around each label so that the arrow routing stays valid."""

    def __init__(self, name, data):
        super().__init__(name)
        self.layout = data["atoms"]
        for a in self.layout:
            i = self.add_atom(a["el"], a["x"], a["y"], charge=a["charge"],
                              show_label=a["showLabel"], explicit_h=a["h"],
                              charge_angle_deg=a["chargeAngle"], radical=bool(a["radAngles"]))
            for angle in a["lpAngles"]:
                self.add_lone_pair(i, angle_deg=angle)
        for left, right, order in data["bonds"]:
            if order not in (1, 2, 3):
                raise ValueError(f"NVKChem 不支持键级 {order}")
            self.add_bond(left, right, ("single", "double", "triple")[order - 1])

    def atom_display_label(self, atom_idx):
        # The H label has its own position. Keep explicit_h for valence checks.
        atom = self.atoms[atom_idx]
        return atom.symbol if atom.show_label else ""

    def resolve_lone_pairs(self, **kwargs):
        for pair in super().resolve_lone_pairs(**kwargs):
            radius = self.layout[pair.atom_index]["lpR"][pair.lp_index]
            center = self.atoms[pair.atom_index].pos + pair.normal * radius
            offset = center - pair.center
            yield replace(pair, center=center, dot1=pair.dot1 + offset, dot2=pair.dot2 + offset)

    def resolve_charges(self, **kwargs):
        for charge in super().resolve_charges(**kwargs):
            a = self.layout[charge.atom_index]
            offset = nvk.Vec2.from_polar(a["chargeR"], math.radians(a["chargeAngle"]))
            yield replace(charge, center=self.atoms[charge.atom_index].pos + offset)


def annotate_atoms(scene, mol):
    for atom, a in zip(mol.atoms, mol.layout):
        if box := a.get("hBox"):
            label = "H" if a["h"] == 1 else f'H{a["h"]}'
            pos = nvk.Vec2((box["x0"] + box["x1"]) / 2, box["y0"] + 5.6)
            scene.annotations.append(nvk.Annotation(label, pos, scene.theme.ink_color, font_size=14))
        if box := a.get("isoBox"):
            pos = nvk.Vec2(box["x1"], box["y1"] - 5)
            scene.annotations.append(nvk.Annotation(str(a["isotope"]), pos, font_size=9, align="end"))
        if point := a.get("mapPoint"):
            scene.annotations.append(nvk.Annotation(str(a["map"]), nvk.Vec2(**point), "#5c6068", font_size=9))
        # NVKChem's native radical marker is one dot at a fixed offset. Draw each
        # unpaired electron in the distinct free slot assigned by OCG instead.
        atom.radical = False
        for angle, radius in zip(a["radAngles"], a["radR"]):
            pos = atom.pos + nvk.Vec2.from_polar(radius, math.radians(angle))
            scene.annotations.append(nvk.Annotation("•", pos, scene.theme.ink_color, font_size=16))


class PositionedScene(nvk.Scene):
    def bounding_box(self):
        # NVKChem assumes Latin text widths. Include OCG's CJK label extents.
        return nvk.BBox.merge([super().bounding_box(), *self.label_boxes])


@dataclass
class PositionedArrow(RenderedCurvedArrow):
    half: str | None
    transfer: bool


class OCGBackend(nvk.SVGBackend):
    """Match OCG's half-head geometry. Only an explicit SET has a dashed shaft."""

    def _render_curved_arrow(self, rca):
        if rca.arrow.arrow_type != "fishhook":
            return super()._render_curved_arrow(rca)
        marker = f"md-fishhook-{rca.half}-{self._color_key(rca.color)}"
        color = escape(rca.color)
        wing = 0.4 if rca.half == "left" else 9.6
        self._markers[marker] = (
            f'<marker id="{marker}" viewBox="0 0 9 10" refX="9" refY="5" '
            f'markerWidth="9" markerHeight="10" orient="auto" markerUnits="userSpaceOnUse">'
            f'<path d="M9,5 L0,{wing} L3.42,5 Z" fill="{color}"/></marker>'
        )
        dash = ' stroke-dasharray="4 3"' if rca.transfer else ''
        return [
            f'<path class="md-curved-arrow" d="{rca.curve.to_svg_path()}" fill="none" '
            f'stroke="{color}" stroke-width="1.4"{dash} marker-end="url(#{marker})"/>',
        ]


def validate(scene):
    # NVKChem 1.0.6 applies neutral Br's limit to Br+ as well. Match ONLY
    # the specific two-single-bond cation, never suppress other valence errors.
    exceptions = set()
    for mol in scene.molecules:
        for a in mol.atoms:
            if a.symbol == "Br" and a.charge == 1 and not a.explicit_h:
                bonds = [b.bond_type for b in mol.bonds if a.index in (b.a1, b.a2)]
                if bonds == ["single", "single"]:
                    exceptions.add((mol.name, f"Atom {a.index} (Br) has total bond order 2 exceeding limit 1."))
    warnings = []
    for issue in nvk.validate_scene(scene).issues:
        if issue.code == "VALENCE_EXCEEDED" and (issue.entity, issue.message) in exceptions:
            warnings.append(BR_WARNING)
        elif issue.severity == "error":
            raise ValueError(f"{issue.code}: {issue.message}")
        else:
            warnings.append(issue.message)
    return " ".join(dict.fromkeys(warnings))


def render(data):
    theme = nvk.StyleTheme(canvas_padding=18, charge_radius=5.2, lone_pair_radius=1.4,
                           lone_pair_spacing=5.2, annotation_font_size=11.5)
    scene = PositionedScene(theme=theme)
    scene.label_boxes = []
    for i, mol in enumerate(data["molecules"]):
        scene.molecules.append(PositionedMolecule(f"m{i}", mol))
    for p in data["pluses"]:
        scene.plus_signs.append(PlusSign(nvk.Vec2(**p)))
    for h in data["halos"]:
        r = h["r"]
        box = nvk.BBox.from_center(nvk.Vec2(h["x"], h["y"]), 2*r, 2*r)
        scene.panels.append(HighlightPanel(box, *PALETTE[h["color"]], radius=r))
    for label in data["labels"]:
        # Keep the baseline clear of tracking circles on terminal carbons.
        pos = nvk.Vec2(label["x"], label["y"] + 6)
        scene.annotations.append(nvk.Annotation(label["text"], pos, "#475569"))
        scene.label_boxes.append(nvk.BBox.from_center(pos, label["width"], 15))
    for a in data["arrows"]:
        arrow = nvk.CurvedArrow(nvk.AnchorRef(**a["source"]), nvk.AnchorRef(**a["target"]), a["kind"])
        curve = nvk.QuadraticBezier(*(nvk.Vec2(**p) for p in a["curve"])).to_cubic()
        scene.curved_arrows.append(PositionedArrow(arrow, curve, theme.curved_arrow_color,
                                                   a.get("half"), a.get("transfer", False)))

    warning = validate(scene)
    for mol in scene.molecules:
        annotate_atoms(scene, mol)
    svg = OCGBackend(scene).render()
    if warning:
        svg = svg.replace("</svg>", "<desc>" + escape(warning) + "</desc>\n</svg>")
    ElementTree.fromstring(svg)
    return {"svg": svg, "warning": warning}


if __name__ == "__main__":
    try:
        json.dump([render(data) for data in json.load(sys.stdin)], sys.stdout, ensure_ascii=False)
    except (ValueError, KeyError, ElementTree.ParseError) as exc:
        print(exc, file=sys.stderr)
        sys.exit(1)
