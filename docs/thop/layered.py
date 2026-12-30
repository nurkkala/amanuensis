#!/usr/bin/env python3
"""Draw a layered graph as an SVG: hierarchies, dependency maps, package diagrams.

    from layered import render
    svg, stats = render(
        nodes=[{'id': 'a', 'label': 'core'}, {'id': 'b', 'label': 'ui'}],
        edges=[('b', 'a')],          # b points at a; a is drawn below b
        root_id='fig-modules',
    )

The shape is any figure whose boxes sit in levels with every edge running the
same direction between them — a module dependency map, a UML package diagram, a
build pipeline, a call tree. It recurs often enough, and goes wrong in repeatable
enough ways, to be worth one implementation.

**This file is not the rule.** The `diagrams` skill states the eight steps under
*The layered figure*, written to be followed with a pencil, because a figure of
this shape may be hand-drawn or drawn somewhere this file cannot reach. What is
here is a convenience that happens to implement them. Where the two disagree,
the skill wins and this file is the thing with the bug.

The steps, and where each lives below:

    1  levels from the edges                _depths
    2  drop edges a path already implies    _reduce
    3  independent groups get their band    _components, and the layout loop
    4  order each row by its neighbors      _order
    5  position on the neighbors' centroid  _place
    6  let a hub grow                       _widths
    7  fan endpoints at both ends           _slots
    8  count what was dropped               returned in stats

Stdlib only.
"""
from __future__ import annotations


from collections import defaultdict

__all__ = ['render']

# Geometry. VGAP is set by the arrows rather than the boxes: every shaft has to
# read as an arrow, which means several times the head's length.
BOX_H, HGAP, VGAP, PAD, BAND_GAP = 34, 18, 80, 22, 54
BOX_W_MIN, BOX_W_MAX, BOX_W_PER_EDGE = 108, 196, 30
HEAD = 9.0
LEGEND_H = 74
LEGEND_EM = 5.6   # estimated glyph width at 11.5px; see the legend layout below
LABEL_EM, LABEL_PAD = 5.9, 12   # the same estimate at the 12px box label, plus margin


def _reduce(reqs: dict[str, set[str]]) -> dict[str, set[str]]:
    """Step 2. Drop A->B wherever a longer path from A already reaches B."""
    def reaches(start: str, goal: str, banned: tuple[str, str]) -> bool:
        stack, seen = [start], set()
        while stack:
            node = stack.pop()
            for nxt in reqs.get(node, ()):
                if (node, nxt) == banned:
                    continue
                if nxt == goal:
                    return True
                if nxt not in seen:
                    seen.add(nxt)
                    stack.append(nxt)
        return False

    return {a: {b for b in bs if not reaches(a, b, (a, b))} for a, bs in reqs.items()}


def _depths(reduced: dict[str, set[str]], live: set[str]) -> dict[str, int]:
    """Step 1. One more than the deepest thing a box points at."""
    depth: dict[str, int] = {}

    def of(n: str) -> int:
        if n not in depth:
            depth[n] = 1 + max((of(d) for d in reduced[n]), default=-1)
        return depth[n]

    for n in live:
        of(n)
    return depth


def _components(edges: list[tuple[str, str]], live: set[str]) -> list[set[str]]:
    """Step 3. Connected groups, largest first, so each can have its own band."""
    adj: dict[str, set[str]] = {n: set() for n in live}
    for a, b in edges:
        adj[a].add(b)
        adj[b].add(a)
    out, unseen = [], set(live)
    while unseen:
        stack, comp = [min(unseen)], set()
        while stack:
            n = stack.pop()
            if n in comp:
                continue
            comp.add(n)
            unseen.discard(n)
            stack.extend(adj[n])
        out.append(comp)
    return sorted(out, key=lambda c: (-len(c), min(c)))


def _widths(live: set[str], edges: list[tuple[str, str]],
            label: dict[str, str]) -> dict[str, float]:
    """Step 6. A box grows with how many arrows land on it — but never below its
    own label.

    Hub sizing encodes something true and says nothing about the text, so a long
    label in a box nothing much points at overflowed its rectangle: one arrow
    lands on `docs/dev/roadmap.md`, which sized it to the 108-unit floor while
    the label wants about 136. The label floor is applied after the hub cap, so a
    name longer than `BOX_W_MAX` still gets a box that holds it — clipping the
    text to preserve a maximum would be the same defect wearing a constant.
    """
    indeg = {n: sum(1 for _, b in edges if b == n) for n in live}
    return {n: max(BOX_W_MIN,
                   min(BOX_W_MAX, BOX_W_PER_EDGE * indeg[n]),
                   LABEL_EM * len(label[n]) + 2 * LABEL_PAD)
            for n in live}


def _order(rows: dict[int, list[str]], reduced: dict[str, set[str]],
           parents: dict[str, list[str]], top: int) -> None:
    """Step 4. Order each row by its neighbors' mean position, both directions.

    A box with no neighbor in the row being compared keeps the index it has.
    Falling back to zero drags every unconnected box to one end of the row and
    splits apart the ones that should sit together.
    """
    for _ in range(4):
        for lvl in range(top, -1, -1):
            below = {n: i for i, n in enumerate(rows.get(lvl - 1, []))}
            row = rows.get(lvl, [])
            kin = {n: [below[d] for d in reduced[n] if d in below] for n in row}
            here = {n: i for i, n in enumerate(row)}
            row.sort(key=lambda n: (sum(kin[n]) / len(kin[n]) if kin[n] else here[n], n))
        for lvl in range(top + 1):
            above = {n: i for i, n in enumerate(rows.get(lvl + 1, []))}
            row = rows.get(lvl, [])
            kin = {n: [above[p] for p in above if n in reduced[p]] for n in row}
            here = {n: i for i, n in enumerate(row)}
            row.sort(key=lambda n: (sum(kin[n]) / len(kin[n]) if kin[n] else here[n], n))


def _place(comp: set[str], rows: dict[int, list[str]], reduced, parents,
           w: dict[str, float], top: int, x0: float) -> tuple[dict[str, float], float]:
    """Step 5. Every box centered on the mean of its neighbors' centers.

    Anchored on the widest row and worked outward. Sweeping up and down instead
    does not converge — the downward pass centers a parent on its children, the
    upward pass drags those children back under the parent, and whichever ran
    last decides the figure.
    """
    x: dict[str, float] = {}
    for nodes in rows.values():
        cx = 0.0
        for n in nodes:
            x[n] = cx
            cx += w[n] + HGAP

    def center(n: str) -> float:
        return x[n] + w[n] / 2

    def pack(nodes: list[str], want: dict[str, float]) -> None:
        k = len(nodes)
        lo, hi = [0.0] * k, [0.0] * k
        for i, n in enumerate(nodes):
            v = want.get(n, center(n)) - w[n] / 2
            lo[i] = max(v, lo[i - 1] + w[nodes[i - 1]] + HGAP) if i else v
        for i in range(k - 1, -1, -1):
            v = want.get(nodes[i], center(nodes[i])) - w[nodes[i]] / 2
            hi[i] = min(v, hi[i + 1] - w[nodes[i]] - HGAP) if i < k - 1 else v
        for i, n in enumerate(nodes):
            x[n] = (lo[i] + hi[i]) / 2
        for i in range(1, k):
            prev = nodes[i - 1]
            x[nodes[i]] = max(x[nodes[i]], x[prev] + w[prev] + HGAP)

    anchor = max(rows, key=lambda lv: (len(rows[lv]), -lv))
    cx = 0.0
    for n in rows[anchor]:
        x[n] = cx
        cx += w[n] + HGAP

    placed = set(rows[anchor])
    for lvl in sorted(rows, key=lambda lv: abs(lv - anchor)):
        if lvl == anchor:
            continue
        nodes = rows[lvl]
        want = {}
        for n in nodes:
            near = [m for m in list(reduced[n]) + parents[n] if m in placed]
            if near:
                want[n] = sum(center(m) for m in near) / len(near)
        pack(nodes, want)
        placed.update(nodes)

    left = min(x[n] for n in comp)
    right = max(x[n] + w[n] for n in comp)
    return {n: x[n] - left + x0 for n in comp}, right - left


def _slots(edges: list[tuple[str, str]], end: int, pos, w) -> dict:
    """Step 7. Spread each box's edges across its edge, ordered by the far end.

    Collapsing them onto the center renders six arrows as one blob with a single
    head. Ordering by where the far end sits is what keeps the fan from crossing
    itself: with both ends running left to right, the lines stay nested.
    """
    by_node: dict[str, list] = defaultdict(list)
    for e in edges:
        by_node[e[end]].append(e)
    out = {}
    for node, group in by_node.items():
        group.sort(key=lambda e: pos[e[1 - end]][0])
        for i, e in enumerate(group):
            out[e] = pos[node][0] + w[node] * (i + 1) / (len(group) + 1)
    return out


STYLE = """
    #{r} .box{{fill:var(--paper,#fff); stroke:var(--rule-firm,#C3CDCE); stroke-width:1.2;}}
    #{r} .box.key{{fill:var(--teal-tint,#E4EEF0); stroke:var(--teal-edge,#8FB3BB);}}
    #{r} .lbl{{fill:var(--ink,#16262B); font-family:var(--mono,monospace);
      font-size:12.5px; text-anchor:middle;}}
    #{r} .edge{{fill:none; stroke:var(--teal-edge,#8FB3BB); stroke-width:1.6;}}
    #{r} .head{{fill:var(--teal-edge,#8FB3BB);}}
    #{r} .leg{{fill:var(--muted,#5E7178); font-family:var(--sans,sans-serif); font-size:11.5px;}}
    #{r} .leg.dim{{fill:var(--faint,#7C8D92);}}
    #{r} a:hover .box{{stroke:var(--teal,#24616F); stroke-width:2;}}"""


def render(nodes, edges, *, root_id='fig-layered', legend=(), note=None, aria=''):
    """Lay out and draw a layered graph.

    nodes   — [{'id', 'label', 'href' (optional)}]
    edges   — [(src, dst)]; the arrow runs src -> dst, and dst is drawn below.
    legend  — [(kind, text)] where kind is 'key', 'plain', or 'arrow'.
    note    — trailing dim text, e.g. naming the boxes that have no edges.

    Returns (svg, stats). Boxes with no edges at all are *not drawn*: they are
    returned in stats['standalone'] so the caller can name them in a line of
    text, which reads better than rectangles floating in space.
    """
    label = {n['id']: n['label'] for n in nodes}
    href = {n['id']: n.get('href') for n in nodes}
    reqs = {n['id']: set() for n in nodes}
    for a, b in edges:
        reqs[a].add(b)

    reduced = _reduce(reqs)
    drawn = [(a, b) for a, bs in reduced.items() for b in sorted(bs)]
    live = {n for e in drawn for n in e}
    standalone = sorted(set(reqs) - live)
    if not live:
        raise ValueError('no edges to draw: a layered figure needs a graph')

    depth = _depths(reduced, live)
    top = max(depth[n] for n in live)
    w = _widths(live, drawn, label)
    parents = {n: [p for p in live if n in reduced[p]] for n in live}

    pos: dict[str, tuple[float, float]] = {}
    cursor = float(PAD)
    for comp in _components(drawn, live):
        rows: dict[int, list[str]] = {}
        for n in sorted(comp):
            rows.setdefault(depth[n], []).append(n)
        _order(rows, reduced, parents, top)
        xs, width = _place(comp, rows, reduced, parents, w, top, cursor)
        for n, x in xs.items():
            pos[n] = (x, PAD + (top - depth[n]) * (BOX_H + VGAP))
        cursor += width + BAND_GAP

    fig_w = cursor - BAND_GAP + PAD
    fig_h = PAD + (top + 1) * BOX_H + top * VGAP + PAD + LEGEND_H
    exit_x, entry_x = _slots(drawn, 0, pos, w), _slots(drawn, 1, pos, w)

    parts = []
    for e in drawn:
        a, b = e
        parts.append(
            f'<path class="edge" d="M{exit_x[e]:.1f},{pos[a][1] + BOX_H:.1f} '
            f'L{entry_x[e]:.1f},{pos[b][1]:.1f}" marker-end="url(#{root_id}-head)"/>')

    depended_on = {b for _, b in drawn}
    for n, (x, y) in sorted(pos.items()):
        cls = 'box key' if n in depended_on else 'box'
        box = (f'<rect class="{cls}" x="{x:.1f}" y="{y:.1f}" width="{w[n]:.0f}" '
               f'height="{BOX_H}" rx="5"/>'
               f'<text class="lbl" x="{x + w[n] / 2:.1f}" '
               f'y="{y + BOX_H / 2 + 4:.1f}">{label[n]}</text>')
        parts.append(f'<a href="{href[n]}">{box}</a>' if href.get(n) else box)

    # Legend items flow left to right. Text width has to be estimated, since
    # nothing here can measure a glyph — 5.6 units per character at 11.5px in the
    # sans stack, checked against getBBox in a browser, where the real figure is
    # 5.2. Erring wide keeps items from colliding; erring much wider than that
    # leaves visibly uneven gaps, which reads as ad-hoc placement.
    ly = PAD + (top + 1) * BOX_H + top * VGAP + 26
    lx = float(PAD)
    for kind, text in legend:
        if kind == 'arrow':
            parts.append(f'<path class="edge" d="M{lx:.0f},{ly + 6.5} h40" '
                         f'marker-end="url(#{root_id}-head)"/>')
            lx += 40 + HEAD + 8      # the head extends past the path's end
        else:
            cls = 'box key' if kind == 'key' else 'box'
            parts.append(f'<rect class="{cls}" x="{lx:.0f}" y="{ly}" '
                         f'width="26" height="13" rx="3"/>')
            lx += 26 + 7
        parts.append(f'<text class="leg" x="{lx:.0f}" y="{ly + 11}">{text}</text>')
        lx += LEGEND_EM * len(text) + 26
    if note:
        parts.append(f'<text class="leg dim" x="{lx:.0f}" y="{ly + 11}">{note}</text>')
        lx += LEGEND_EM * len(note)
    fig_w = max(fig_w, lx + PAD)

    svg = f"""<svg id="{root_id}" viewBox="0 0 {fig_w:.0f} {fig_h:.0f}" role="img"
     aria-label="{aria}">
  <style>{STYLE.format(r=root_id)}
  </style>
  <defs>
    <!-- markerUnits="userSpaceOnUse" so the head is the size written rather than
         that size times the stroke width, and refX on the tip so the tip lands
         on the target's edge instead of overshooting or stopping short. -->
    <marker id="{root_id}-head" markerUnits="userSpaceOnUse" viewBox="0 0 9 9"
            refX="9" refY="4.5" markerWidth="9" markerHeight="9" orient="auto">
      <path class="head" d="M0,0 L9,4.5 L0,9 z"/>
    </marker>
  </defs>
  {''.join(parts)}
</svg>"""
    return svg, {'levels': top + 1, 'drawn': len(drawn),
                 'dropped': sum(len(v) for v in reqs.values()) - len(drawn),
                 'standalone': standalone}
