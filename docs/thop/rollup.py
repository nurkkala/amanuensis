#!/usr/bin/env python3
"""Roll an authored document plus its assets into one standalone HTML file.

Stdlib only, by design: the rollup must run in any checkout without an
install step. It inlines the stylesheet, inlines each external SVG, and
base64-encodes any raster image, so the result renders offline with zero
network requests.

    uv run rollup.py                   # index.html + style.css + assets/ -> paper.html

Verification lives in `verify.py`, which runs against the built document and
serves either backend. Wire it as `make check`.

Every SVG is inlined literally — never as a `data:` URI — so the page's custom
properties reach it, `figure svg { … }` matches it, and an explicit theme toggle
moves it along with everything else. `svgtools` is what makes that safe: it
prefixes the figure's ids and points its `:root` at its own root, so a figure's
stylesheet cannot reach anything outside the figure.
"""
from __future__ import annotations


import argparse
import base64
import re
import shlex
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
# The hover card every in-page link gets, shared with the pandoc backend: beside this
# file in a vendored copy, in the pandoc template while the template sits in the skill.
GLOSS = next((g for g in (HERE / 'gloss.js', HERE.parent / 'pandoc' / 'gloss.js')
              if g.exists()), None)
RASTER = {'.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
          '.gif': 'image/gif', '.webp': 'image/webp'}

# Beside this file once vendored into a document's own directory; one level up
# while the template still sits in the skill, where the tools are shared.
sys.path.insert(0, str(HERE if (HERE / 'svgtools.py').exists() else HERE.parent))
from svgtools import (prepare_for_inline, unscoped_rules,  # noqa: E402
                      declared_leaks, LEAKS_FILE)
from provenance import collect as collect_provenance  # noqa: E402


def inline_svg(path: Path, index: int, alt: str, leaked: list) -> str:
    svg = prepare_for_inline(path.read_text(), index)
    # Collected rather than reported here: the build fails on the ones nobody declared, and
    # a decision that ends the build belongs where every figure has been seen.
    leaked += [(path.name, sel) for sel in unscoped_rules(svg)]
    # The caption carries the takeaway; the alt text names the figure.
    return re.sub(r'<svg\b', f'<svg role="img" aria-label="{alt}"', svg, count=1)


def delivery_record(html: str) -> dict:
    """The `<!-- paper: delivery=file theme=dark artifact-url=… -->` record, as a dict.

    Under this backend the record is the only front matter there is, so it is
    also where `created` may be written by hand to override what git reports.
    """
    m = re.search(r'<!--\s*paper:(.*?)-->', html, re.S)
    if not m:
        return {}
    # shlex, so a value may carry spaces when quoted: remote="an internal forge".
    return dict(kv.split('=', 1) for kv in shlex.split(m.group(1)) if '=' in kv)


def esc(s: str) -> str:
    return (s.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')
             .replace('"', '&quot;'))


def build_stamp(p: dict, linked: bool = True) -> str:
    """The freshness line: when this build ran, the commit and tag it ran against.

    The commit names the tree actually rendered, so uncommitted changes mark it
    dirty — a bare SHA claims the reader can check that commit out and get this
    document. Outside a repo the commit half drops rather than printing a
    placeholder that reads like a version. The line points at the colophon,
    which carries the rest of what the build knows, unless the page has none.
    """
    parts = [f'Built <time>{esc(p["builtat"])}</time>']
    if p.get('commit'):
        parts.append(f'<code>{esc(p["commit"])}</code>')
    if p.get('tag'):
        parts.append(f'<code>{esc(p["tag"])}</code>')
    if linked:
        parts.append('<a href="#colophon">colophon</a>')
    return ' · '.join(parts)


def build_colophon(p: dict, record: dict) -> str:
    """Where the source is and how to make this page again, for the reader who
    will edit it. Each row is present only when the build could establish it."""
    rows = []
    created = record.get('created') or p.get('created')
    if created:
        rows.append(('Created', f'<time>{esc(created)}</time>'))
    if p.get('source'):
        rows.append(('Source', f'<code>{esc(p["source"])}</code>'))
    if record.get('remote'):
        # The document names its repository in its own words, withholding the address.
        cell = esc(record['remote'])
        if p.get('branch'):
            cell += f'<span class="chip">{esc(p["branch"])}</span>'
        rows.append(('Repository', cell))
    elif p.get('remote'):
        cell = (f'<a href="{esc(p["remote_url"])}">{esc(p["remote"])}</a>'
                if p.get('remote_url') else f'<code>{esc(p["remote"])}</code>')
        if p.get('branch'):
            cell += f'<span class="chip">{esc(p["branch"])}</span>'
        rows.append(('Repository', cell))
    elif p.get('branch'):
        rows.append(('Branch', f'<code>{esc(p["branch"])}</code>'))
    if p.get('tag'):
        rows.append(('Release', f'<code>{esc(p["tag"])}</code>'))
    elif p.get('nearest'):
        rows.append(('Release',
                     f'none at this commit; the last was <code>{esc(p["nearest"])}</code>'))
    if record.get('artifact-url'):
        u = esc(record['artifact-url'])
        rows.append(('Published', f'<a href="{u}">{u}</a>'))
    if p.get('toolchain'):
        cell = esc(p['toolchain'])
        if p.get('template'):
            cell += f' · template <code>{esc(p["template"])}</code>'
        rows.append(('Built with', cell))
    body = '\n'.join(f'<div><dt>{k}</dt><dd>{v}</dd></div>' for k, v in rows)
    return ('<footer class="colophon" id="colophon">\n'
            '<p class="colophon-title">Colophon</p>\n<dl>\n' + body + '\n</dl>\n</footer>')


def rollup(src: Path, css: Path, out: Path) -> str:
    html = src.read_text()

    # The stamp and the colophon are generated at build time, never stored in
    # the source. The colophon takes the `<!--COLOPHON-->` marker where the page
    # places one, the end of <main> otherwise, and the end of <body> on a page with
    # no <main>, which is every cheat sheet. The stamp links it only once it is
    # placed: a link with no target fails verify.py (TODO-048-colophon-link).
    prov = collect_provenance(src, 'html')
    record = delivery_record(html)
    colophon = build_colophon(prov, record)
    for at, put in (('<!--COLOPHON-->', colophon), ('</main>', colophon + '\n</main>'),
                    ('</body>', colophon + '\n</body>')):
        if at in html:
            html = html.replace(at, put, 1)
            placed = True
            break
    else:
        placed = False
    html = html.replace('<!--STAMP-->',
                        f'<p class="stamp">{build_stamp(prov, linked=placed)}</p>', 1)

    if css.exists():
        style = css.read_text()
        html = re.sub(r'<link[^>]+rel="stylesheet"[^>]*>',
                      lambda _m: f'<style>\n{style}\n</style>', html, count=1)

    # Appended at the end of <body>, as the pandoc build appends it beside zoom.js.
    # verify.py fails a page with glossary entries and no card, and this backend
    # used to have no way to carry one (TODO-054-html-gloss-card).
    if GLOSS is not None and '</body>' in html:
        script = f'<script>\n{GLOSS.read_text()}\n</script>\n</body>'
        head, _, tail = html.rpartition('</body>')
        html = head + script + tail

    seen, leaked = {'n': 0}, []

    # `src` and `alt` are read wherever they sit in the tag: a pattern that wanted
    # `src` first left `<img alt="…" src="…">` neither inlined nor reported
    # (TODO-052-img-attr-order).
    def swap(m):
        tag = m.group(0)
        found = re.search(r'\ssrc="([^"]+)"', tag)
        if not found:
            return tag
        src_attr = found.group(1)
        if src_attr.startswith('data:'):
            return tag
        named = re.search(r'\salt="([^"]*)"', tag)
        alt = named.group(1) if named else ''
        asset = (src.parent / src_attr).resolve()
        if not asset.exists():
            sys.exit(f'missing asset: {src_attr}')
        if asset.suffix == '.svg':
            seen['n'] += 1
            return inline_svg(asset, seen['n'], alt, leaked)
        mime = RASTER.get(asset.suffix)
        if not mime:
            return tag
        data = base64.b64encode(asset.read_bytes()).decode()
        return tag.replace(src_attr, f'data:{mime};base64,{data}')

    html = re.sub(r'<img\b[^>]*>', swap, html)
    out.write_text(html)
    return html, leaked


def unresolved_assets(html: str) -> list[str]:
    """The one build-time check that belongs here rather than in verify.py.

    Everything else a shipped document must satisfy is checked against the built
    file by `verify.py`, which serves both backends. This one is about whether
    the rollup did its own job.
    """
    return [m.group(0) for m in
            re.finditer(r'<img\b[^>]*\ssrc="(?!data:)[^"]*\.(?:svg|png|jpe?g|gif|webp)"', html)]


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--src', type=Path, default=HERE / 'index.html')
    # Beside the source once copied into a project; one level up while the
    # template still sits in the skill, where the stylesheet is shared.
    ap.add_argument('--css', type=Path,
                    default=HERE / 'style.css' if (HERE / 'style.css').exists()
                    else HERE.parent / 'style.css')
    ap.add_argument('-o', '--out', type=Path, default=HERE / 'paper.html')
    a = ap.parse_args()

    html, leaked = rollup(a.src, a.css, a.out)
    print(f'→ {a.out} ({len(html):,} bytes)')

    missed = unresolved_assets(html)
    for m in missed:
        print(f'  FAIL an asset reference was not inlined: {m}', file=sys.stderr)

    # An unscoped selector reaches every element on the page, and `verify.py` cannot see it:
    # by the time it reads the built document the rule is indistinguishable from the page's
    # own CSS. So it fails here, where the figure's author is standing.
    known = declared_leaks(a.src.parent)
    undeclared = [(name, sel) for name, sel in leaked if sel not in known]
    for name, sel in undeclared:
        print(f'  FAIL {name} has an unscoped rule ({sel!r}); it applies to the whole '
              f'page. Scope it to an id the figure defines, or add it to {LEAKS_FILE} '
              f'to declare the leak known', file=sys.stderr)
    for name, sel in leaked:
        if sel in known:
            print(f'  known leak: {name} ({sel!r}), declared in {LEAKS_FILE}')

    if missed or undeclared:
        sys.exit(1)
    print('  run `make check` to verify the built document')


if __name__ == '__main__':
    main()
