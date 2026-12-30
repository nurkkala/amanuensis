#!/usr/bin/env python3
"""Making an external SVG safe to inline into a page. One home for the rules.

Two figures drawn from one template define the same gradient, marker, or pattern
id. Inlined into a single document those collide silently, and the second figure
renders with the first one's fill — a defect invisible in both source files and
visible only in the built page.

A figure's own `<style>` is the second half of the problem. SVG `<style>` is not
scoped to the SVG: inlined literally, a figure's `text { … }` rule reaches every
piece of text on the page. That is why the house contract restricts a figure's
stylesheet to rules that are already scoped — custom properties on `:root`, or
selectors rooted at an id the figure itself defines — and why this module
rewrites `:root` to the figure's own root before the figure joins the document.

The alternative, embedding a styled SVG as a `data:` URI, keeps the page safe at
the cost of the figure: a data URI is its own document, so the page's custom
properties never reach it, `figure svg { … }` never matches, and an explicit
theme toggle on the page leaves the figure showing the other ground.

Imported by `rollup.py` and `render_mmd.py`; `paper.lua` implements the same
rules for the pandoc backend, because a pandoc filter has to be Lua. Those two
implementations are the one duplication here that nothing can remove — keep them
in step deliberately.
"""
from __future__ import annotations


import re

__all__ = ['namespace_ids', 'scope_root', 'prepare_for_inline', 'unscoped_rules',
           'declared_leaks', 'LEAKS_FILE']

#: Beside the Makefile whose build it describes. One selector per line, `#` a comment.
LEAKS_FILE = '.figure-leaks'

# A rule is safely scoped when its selector reaches into the figure: `:root`
# (rewritten to the figure's own root), or anything naming an id. Everything
# else — a bare element or class selector — escapes into the page.
_SAFE_SELECTOR = re.compile(r'(^|[\s,>+~])(:root\b|#[\w-]+)')


def _rewrite_css(css: str, fn) -> str:
    """Apply `fn` to selector text only, protecting declaration blocks.

    A blanket rewrite corrupts colors: `fill:#abc123` is a hex literal, and an id
    named `abc123` would turn it into `#f1-abc123` — a silent, figure-wide color
    change that reads as a design choice rather than as damage. Selectors sit
    outside braces and declarations sit inside them, so stash the innermost
    `{…}` blocks and rewrite only what is left.
    """
    blocks: list[str] = []

    def stash(m: re.Match) -> str:
        blocks.append(m.group(0))
        return f'\x00{len(blocks) - 1}\x00'

    css = re.sub(r'\{[^{}]*\}', stash, css)
    css = fn(css)
    return re.sub(r'\x00(\d+)\x00', lambda m: blocks[int(m.group(1))], css)


def _map_styles(svg: str, fn) -> str:
    return re.sub(r'(<style[^>]*>)(.*?)(</style>)',
                  lambda m: m.group(1) + _rewrite_css(m.group(2), fn) + m.group(3),
                  svg, flags=re.S)


def namespace_ids(svg: str, prefix: str, extra_ids=()) -> str:
    """Prefix every id this markup defines, and every reference to one.

    References live in four places, and missing any one leaves a figure that
    looks right in the XML and renders wrong: the attribute itself, a `url(#…)`
    paint reference, an `href="#…"` link, and a `#id` selector inside `<style>`.
    Generators that scope their whole stylesheet by the root id — Mermaid does —
    break entirely when that last case is skipped.

    `extra_ids` carries ids the CSS refers to that are defined outside this
    markup, which is what a caller rebuilding the root element needs.
    """
    ids = sorted(set(re.findall(r'\sid="([^"]+)"', svg)) | set(extra_ids),
                 key=len, reverse=True)
    for old in ids:
        new, pat = prefix + old, re.escape(old)
        svg = re.sub(rf'(\sid="){pat}(")', rf'\g<1>{new}\g<2>', svg)
        svg = re.sub(rf'(url\(#){pat}(\))', rf'\g<1>{new}\g<2>', svg)
        svg = re.sub(rf'(href="#){pat}(")', rf'\g<1>{new}\g<2>', svg)

    def rewrite(css: str) -> str:
        for old in ids:
            css = re.sub(rf'(#){re.escape(old)}(?![\w-])', rf'\g<1>{prefix}{old}', css)
        return css

    return _map_styles(svg, rewrite)


def scope_root(svg: str, selector: str) -> str:
    """Rewrite `:root` in the figure's stylesheet to the figure's own root.

    Standing alone, an SVG's `:root` is its `<svg>` element, so a figure defines
    its palette there and looks right opened on its own. Inlined, `:root` becomes
    the *page*, and the figure would redefine the document's tokens for every
    element on it. Pointing it at the figure keeps both readings true.
    """
    return _map_styles(svg, lambda css: re.sub(r':root\b', selector, css))


# `from`, `to`, and `40%` inside @keyframes are keyframe stops, not element
# selectors — they cannot escape anywhere, and scanning them reports every
# animated figure as broken. @media and @supports are different: the selectors
# inside those are real and do need checking, so only keyframes are dropped.
_KEYFRAMES = re.compile(r'@(?:-\w+-)?keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}',
                        re.I | re.S)


def unscoped_rules(svg: str) -> list[str]:
    """Selectors in this figure that would escape into the page. Empty is good."""
    bad = []
    for style in re.findall(r'<style[^>]*>(.*?)</style>', svg, flags=re.S):
        stripped = re.sub(r'/\*.*?\*/', '', style, flags=re.S)
        stripped = _KEYFRAMES.sub('', stripped)
        # Walk selector/block pairs; an at-rule prelude is not a selector.
        for sel in re.findall(r'([^{}]+)\{[^{}]*\}', stripped):
            sel = ' '.join(sel.split())
            if not sel or sel.startswith('@'):
                continue
            for one in sel.split(','):
                one = one.strip()
                if one and not _SAFE_SELECTOR.search(' ' + one):
                    bad.append(one)
    return bad


def declared_leaks(root) -> set:
    """Selectors this build knowingly lets escape, read from `.figure-leaks`.

    An unscoped selector fails the build, and a document that already leaks would stop
    building the day that check arrived. The file is how such a document says the leak is
    known: listed, it warns as it always did; unlisted, it fails at the author who
    introduced it. So an existing document keeps building and a new leak does not slip in.

    Per build rather than per figure, because the effect is per page. A selector that
    escapes reaches every element on the page whichever figure emitted it, so the
    declaration a reader needs is what this page carries, not which drawing carries it.

    Absent, no selector is declared, which is the right default: a build that has never
    seen this check has nothing to declare.
    """
    from pathlib import Path
    f = Path(root) / LEAKS_FILE
    if not f.exists():
        return set()
    out = set()
    for line in f.read_text(encoding='utf-8').splitlines():
        line = line.partition('#')[0].strip()
        if line:
            out.add(line)
    return out


def prepare_for_inline(svg: str, index: int) -> str:
    """Make one figure safe to drop into a page, returning the rewritten markup.

    `index` distinguishes figures within one document; it is the whole of what
    keeps two figures' ids apart.
    """
    svg = re.sub(r'<\?xml.*?\?>', '', svg, flags=re.S)
    svg = re.sub(r'<!DOCTYPE[^>]*>', '', svg, flags=re.S).strip()

    prefix = f'f{index}-'
    m = re.search(r'<svg\b[^>]*\sid="([^"]+)"', svg)
    if m:
        root = prefix + m.group(1)
        svg = namespace_ids(svg, prefix)
    else:
        root = f'{prefix}root'
        svg = namespace_ids(svg, prefix)
        svg = re.sub(r'<svg\b', f'<svg id="{root}"', svg, count=1)

    return scope_root(svg, f'#{root}')
