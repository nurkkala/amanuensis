#!/usr/bin/env python3
"""Verify a built house paper. One checker, either backend.

    uv run verify.py <document>.html

Every check `paper` defines runs against the *built* document rather than the
source, which is what lets one tool serve the pandoc backend, the authored-HTML
backend, and anything else that emits the same markup. Wire it into `make check`
so a defect fails the build instead of waiting for a reader to find it.

The nine checks:

    1  it exists and parses
    2  self-contained — no resource loads, only prose hyperlinks
    3  no dangling internal links, and every figure holds real content
    4  numbering runs 1..n in document order, per kind
    5  a cross-reference's text matches its target's label
    6  glossary and role linking follow the `glossary` and `roles` contracts
    7  tags balanced, no scaffolding or placeholder text left
    8  references run 1..n, every entry is cited, first citations run in order
    9  no source markup leaked into the text, such as a heading's `{#anchor}`

Checks 5, 6, and 8 are the ones this file exists for. A link check proves an anchor
resolves; it says nothing about whether `<a href="#s6">Section 4</a>` points at
the section it names, and that one passes every automated check while lying to
the reader. The glossary contract is likewise unenforceable by eye: terms get
linked by hand while drafting, and the pass reliably misses the most common term
in the document precisely because it feels too obvious to gloss. Source numbers
are hand-kept in citation order, and an edit that cuts or moves a passage breaks
that order silently: every citation still resolves, so only check 8 can tell.

Stdlib only, by design — the checker must run in any checkout with no install
step, the same rule the rest of the house tooling follows.
"""
from __future__ import annotations


import argparse
import re
import sys
from collections import defaultdict
from html.parser import HTMLParser
from pathlib import Path

KINDS = ('Figure', 'Table', 'Listing', 'Algorithm', 'Checklist', 'Proof')

# Anything left in a shipped document that says the draft was not finished.
#
# Each pattern requires the *marker* form rather than the bare word, because a
# document may legitimately discuss these: "do not grep the tree for TODO
# comments" is prose about TODOs, and a bare-word check reports every sentence
# like it. A real leftover carries punctuation or a task after it.
SCAFFOLDING = (
    # `TODO:` and `TODO - ` are markers; `TODO-40-notes-html` is an identifier,
    # which is how `roadmap` labels a ticket. The hyphen only counts spaced.
    r'\b(?:TODO|FIXME|HACK)\b(?:\s*[:(\[]|\s+-\s)',
    r'\bTKTK\b',
    r'\bXXX+\b',
    r'\blorem ipsum\b',
    r'<<[^>]{1,60}>>',                      # <<fill this in>>
    r'\[\s*(?:fill|insert|add)\s+[^\]]{0,40}\]',   # [insert diagram]
    r'\bTBD\b',
)

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
        'link', 'meta', 'param', 'source', 'track', 'wbr'}

# Text inside these never counts as a glossary term's occurrence: a heading is a
# navigation label, and so is the rail, whose list titles ("Proofs") would otherwise
# count as the first mention of a term no link can be put on; a quotation belongs to whoever said it, code is not prose,
# and the labels inside an inlined figure are the figure's, not the body's.
OPAQUE = {'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'q', 'nav',
          'code', 'pre', 'script', 'style', 'title', 'svg'}


class Doc(HTMLParser):
    """One pass over the built document, collecting everything the checks need."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, dict]] = []
        self.ids: set[str] = set()
        self.links: list[dict] = []            # {href, text, section}
        self.labels: dict[str, str] = {}       # element id -> "Figure 3"
        self.numbering: dict[str, list[int]] = defaultdict(list)
        self.sections: list[str] = []          # top-level section titles, in order
        self.glossary_terms: dict[str, str] = {}   # anchor id -> term text
        self.homographs: set[str] = set()          # anchors marked data-homograph
        self._gloss_row = False                    # the id sits on a <tr>
        self.glossary_sections: set[int] = set()   # sections holding the entries
        self.role_terms: dict[str, str] = {}       # `r-` anchor id -> role name
        self.role_sections: set[int] = set()       # sections holding the roles table
        self._cur_role: tuple[str, str] | None = None   # (anchor id, its tag)
        self.runs: list[dict] = []             # {text, section, opaque, href}
        self.figures_with_content: dict[str, bool] = {}
        self.unembedded_figures: list[tuple[str, str]] = []
        self.unbalanced: list[str] = []
        self.source_entries: list[int] = []    # src-N ids under .sources, in order
        self._cur_link: dict | None = None
        self._cur_label: str | None = None
        self._cur_gloss: str | None = None

    # -- context helpers -------------------------------------------------
    @property
    def section(self) -> int:
        return max(0, len(self.sections) - 1)

    def _opaque(self) -> bool:
        return any(t in OPAQUE for t, _ in self.stack)

    def _enclosing_id(self) -> str | None:
        for _tag, attrs in reversed(self.stack):
            if attrs.get('id'):
                return attrs['id']
        return None

    def _enclosing_figure(self) -> str | None:
        """The id of the nearest <figure>, not merely the nearest id.

        An inlined SVG carries an id of its own, so walking to the first id
        finds the artwork rather than the figure holding it — which reports
        every figure as empty while the page renders correctly.
        """
        for tag, attrs in reversed(self.stack):
            if tag == 'figure':
                return attrs.get('id')
        return None

    def _in_svg(self) -> bool:
        return any(t == 'svg' for t, _ in self.stack)

    def _in_nav(self) -> bool:
        """Inside the contents rail, where a link is navigation rather than a reference.

        A rail entry's text is its label followed by the heading's own title, which
        reads as a cross-reference claiming the wrong target. Numbered sections escape
        check 5 by accident -- '11References' does not start with a kind word -- and
        lettered appendices do not, so 'Appendix AReproducing the resolution rules'
        was reported against a section correctly labeled 'Appendix A'.
        """
        return any(t == 'nav' for t, _ in self.stack)

    def _in_sources(self) -> bool:
        """Inside the references list, where a numeral is an entry, not a citation."""
        return any('sources' in a.get('class', '').split() for _, a in self.stack)

    # -- parser hooks ----------------------------------------------------
    def handle_starttag(self, tag: str, attrs_list: list) -> None:
        attrs = {k: (v or '') for k, v in attrs_list}
        if tag not in VOID:
            self.stack.append((tag, attrs))

        if attrs.get('id'):
            self.ids.add(attrs['id'])
            if re.match(r'^g-', attrs['id']):
                self._cur_gloss = attrs['id']
                self._gloss_row = (tag == 'tr')
                self.glossary_terms.setdefault(attrs['id'], '')
                self.glossary_sections.add(self.section)
                # A term that is also an ordinary English word. The exclusion is
                # about sense and this check can only match text, so the entry
                # declares the collision rather than the checker guessing at it.
                if 'data-homograph' in attrs:
                    self.homographs.add(attrs['id'])
            m = re.match(r'^src-(\d+)$', attrs['id'])
            if m and self._in_sources():
                self.source_entries.append(int(m.group(1)))

        if attrs.get('id', '').startswith('r-'):
            self._cur_role = (attrs['id'], tag)
            self.role_terms.setdefault(attrs['id'], '')
            self.role_sections.add(self.section)

        if tag == 'h2':
            self.sections.append('')

        if tag == 'a' and attrs.get('href'):
            self._cur_link = {'href': attrs['href'], 'text': '',
                              'section': self.section, 'nav': self._in_nav(),
                              'sources': self._in_sources()}
            self.links.append(self._cur_link)

        if tag == 'span' and attrs.get('class') in ('n', 'lbl'):
            self._cur_label = ''

        if tag == 'figure':
            self.figures_with_content.setdefault(attrs.get('id') or f'#{len(self.stack)}', False)
        if tag in ('svg', 'img'):
            fid = self._enclosing_figure()
            if fid:
                # An <img> whose src is not a data: URI never embedded. Pandoc
                # warns and carries on when it cannot fetch a resource, leaving a
                # figure with its caption, its number, and its entry in the list
                # of figures intact -- so every signal this checker reads is
                # present and only the picture is gone. Counting that as content
                # is how a page with missing figures passes.
                src = attrs.get('src', '')
                if tag == 'img' and not src.startswith('data:'):
                    self.unembedded_figures.append((fid, src))
                else:
                    self.figures_with_content[fid] = True

    def handle_endtag(self, tag: str) -> None:
        if tag == 'a':
            self._cur_link = None
        if self._cur_role and self._cur_role[1] == tag:
            self._cur_role = None
        if tag == 'span' and self._cur_label is not None:
            self._cur_label = None
        if re.match(r'^g-', self._cur_gloss or ''):
            # Close the glossary entry when its own element closes -- unless that
            # element carried no text, which is the `<a id="g-term"></a>` written
            # before a heading. Then the term is the heading that follows, and the
            # entry stays open until a heading closes. Closing it on the empty
            # anchor left every term blank, so the linking check tested nothing
            # and passed every document.
            # A glossary written as a table puts the id on the <tr>, which does not
            # close until the definition has gone by, so the whole row accumulated
            # into the term. The first cell is the term; close the entry there.
            # Reported without this, an orphan names a 60-word paragraph and the
            # message cannot be read.
            if tag in ('td', 'th') and self._gloss_row:
                self._cur_gloss = None
                self._gloss_row = False
            for t, a in reversed(self.stack):
                if a.get('id') == self._cur_gloss and t == tag:
                    if self.glossary_terms.get(self._cur_gloss, '').strip():
                        self._cur_gloss = None
                    else:
                        self._gloss_pending = True
                    break
            else:
                if getattr(self, '_gloss_pending', False) and tag in ('h3', 'h4', 'h5', 'h6', 'dt'):
                    self._cur_gloss = None
                    self._gloss_pending = False

        # Inline SVG is XML: its elements are all closed, but an HTML parser has
        # no void-element table for them, so reporting balance inside a figure
        # produces noise about markup that is already well formed.
        quiet = self._in_svg()
        for i in range(len(self.stack) - 1, -1, -1):
            if self.stack[i][0] == tag:
                if i != len(self.stack) - 1 and not quiet:
                    self.unbalanced.append(
                        f'</{tag}> closed while {self.stack[-1][0]} was still open')
                del self.stack[i:]
                return
        if tag not in VOID and not quiet:
            self.unbalanced.append(f'stray </{tag}> with nothing open to close')

    def handle_data(self, text: str) -> None:
        if not text.strip():
            return
        if self.sections and self.stack and self.stack[-1][0] == 'h2':
            self.sections[-1] += text
        if self._cur_link is not None:
            self._cur_link['text'] += text
        if self._cur_label is not None:
            self._cur_label += text
            eid = self._enclosing_id()
            label = self._cur_label.strip()
            if eid and label:
                self.labels[eid] = label
            m = re.match(rf'({"|".join(KINDS)})\s+(\d+)', label)
            if m:
                self.numbering[m.group(1)].append(int(m.group(2)))
        if self._cur_gloss:
            self.glossary_terms[self._cur_gloss] += text
        if self._cur_role:
            self.role_terms[self._cur_role[0]] += text
        self.runs.append({
            'text': text,
            'section': self.section,
            'opaque': self._opaque(),
            'href': self._cur_link['href'] if self._cur_link else None,
            'sources': self._in_sources(),
        })


# -- individual checks ---------------------------------------------------

def check_self_contained(html: str) -> list[str]:
    """No resource loads. Prose hyperlinks are fine; so is the delivery record."""
    out = []
    # The `<!-- paper: … artifact-url=… -->` record is an expected http hit under
    # the authored-HTML backend, where the source is the built file. A check that
    # cries wolf on every artifact-backed page stops being read.
    stripped = re.sub(r'<!--\s*paper:.*?-->', '', html, flags=re.S)
    for m in re.finditer(r'(?:src|href)="(https?://[^"]+)"', stripped):
        before = stripped[max(0, m.start() - 200):m.start()]
        if not re.search(r'<a\s[^>]*$', before):
            out.append(f'external resource load: {m.group(1)}')
    return out


def check_links(doc: Doc) -> list[str]:
    out = []
    for link in doc.links:
        if link['href'].startswith('#'):
            target = link['href'][1:]
            if target and target not in doc.ids:
                out.append(f'dangling link: {link["href"]} ({link["text"].strip()!r})')
    # Only a figure that claims to *be* a figure owes artwork. `<figure>` is also
    # the wrapper for a captioned listing, table, algorithm, or checklist, and demanding an
    # image of those reports every code block in the document as broken.
    for fid, has in sorted(doc.figures_with_content.items()):
        if has:
            continue
        label = doc.labels.get(fid, '')
        if label.startswith('Figure'):
            out.append(f'{label} ({fid}) embeds no image or svg content')
    for fid, src in doc.unembedded_figures:
        label = doc.labels.get(fid, fid)
        out.append(f'{label} ({fid}) links {src!r} rather than embedding it; '
                   f'pandoc could not fetch it, or the path is wrong')
    return out


# A numbered reference written as plain text: "Section 24", "Table 3", "Appendix B",
# "Part II". Each one names a target the document has, so each one is a link.
BARE_REF = re.compile(
    rf'\b(?:{"|".join(KINDS)}|Section|Appendix|Part)s?\s+'
    r'(?:\d+(?:\.\d+)*|[IVX]+\b|[A-Z]\b(?:\.\d+)*)')


class _BareRefs(HTMLParser):
    """Text outside links, code, figures' artwork, and the labels a heading or caption
    carries for itself, where a numbered reference would have to be a link."""

    # A heading names its own subject and is never a link, since the contents rail
    # links it already; "Part III" as an appendix's subheading is a title, not a pointer.
    SKIP_TAGS = {'a', 'code', 'pre', 'script', 'style', 'svg', 'title', 'head',
                 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'}
    LABEL_CLASSES = {'n', 'lbl', 'part-n', 'nb'}

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[bool] = []          # per open element: does it suppress text?
        self.found: list[str] = []
        self.empty: list[str] = []           # "[]": a citation whose number never arrived

    def handle_starttag(self, tag, attrs):
        if tag in ('br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr', 'source'):
            return
        classes = set((dict(attrs).get('class') or '').split())
        self.stack.append(tag in self.SKIP_TAGS or bool(classes & self.LABEL_CLASSES))

    def handle_endtag(self, tag):
        if tag in ('br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr', 'source'):
            return
        if self.stack:
            self.stack.pop()

    def handle_data(self, data):
        if any(self.stack):
            return
        for m in re.finditer(r'\[\s*\]', data):
            start = max(0, m.start() - 40)
            self.empty.append(' '.join(data[start:m.end() + 20].split()))
        for m in BARE_REF.finditer(data):
            start = max(0, m.start() - 40)
            context = ' '.join(data[start:m.end() + 20].split())
            self.found.append(f'{m.group(0)!r} is not a link (…{context}…)')


class _KeyPoints(HTMLParser):
    """Each item of a key-points list, as the text after its last link and that link's
    target, so the check can ask whether the item ends in a dive link."""

    VOID = ('br', 'img', 'hr', 'meta', 'link', 'input', 'col', 'wbr', 'source')

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.depth = 0                       # div depth inside a key-points div, 0 = outside
        self.item = None                     # [text since last link, last href, all text]
        self.in_link = False
        self.items: list[tuple[str, str, str]] = []

    def handle_starttag(self, tag, attrs):
        if tag in self.VOID:
            return
        a = dict(attrs)
        if tag == 'div':
            if self.depth:
                self.depth += 1
            elif 'key-points' in (a.get('class') or '').split():
                self.depth = 1
        if not self.depth:
            return
        if tag == 'li':
            self.item = ['', '', '']
        elif tag == 'a' and self.item is not None:
            self.item[0], self.item[1] = '', a.get('href', '')
            self.in_link = True

    def handle_endtag(self, tag):
        if tag == 'div' and self.depth:
            self.depth -= 1
        elif tag == 'a':
            self.in_link = False
        elif tag == 'li' and self.depth and self.item is not None:
            self.items.append(tuple(self.item))
            self.item = None

    def handle_data(self, data):
        if self.depth and self.item is not None:
            self.item[2] += data
            if not self.in_link:
                self.item[0] += data


def check_key_points(html: str) -> list[str]:
    """Every key point ends in a dive link: an in-page link with nothing after it but
    punctuation, pointing at the (sub)section that develops the point."""
    parser = _KeyPoints()
    parser.feed(html)
    out = []
    for after, href, text in parser.items:
        tail = after.strip().strip('.;:,)')
        if not href.startswith('#') or tail:
            out.append('key point does not end in a dive link: '
                       f'{" ".join(text.split())[:80]!r}')
    return out


def check_bare_refs(html: str) -> list[str]:
    """Every reference to a section, appendix, part, figure, or table is a link, in the
    body, the front matter, and the colophon alike."""
    parser = _BareRefs()
    parser.feed(html)
    return parser.found


def check_empty_brackets(html: str) -> list[str]:
    """An empty "[]" in the text is a citation or a link whose content never arrived."""
    parser = _BareRefs()
    parser.feed(html)
    return [f'empty brackets in the text (…{c}…)' for c in parser.empty]


def check_numbering(doc: Doc) -> list[str]:
    out = []
    for kind in KINDS:
        found = doc.numbering.get(kind, [])
        if found and found != list(range(1, len(found) + 1)):
            out.append(f'{kind} numbering is {found}, expected 1..{len(found)}')
    return out


def check_xref_text(doc: Doc) -> list[str]:
    """Check 5. An anchor that resolves can still name the wrong thing."""
    out = []
    for link in doc.links:
        if not link['href'].startswith('#') or link.get('nav'):
            continue
        target = link['href'][1:]
        label = doc.labels.get(target)
        text = ' '.join(link['text'].split())
        if not label or not text:
            continue
        # Only judge links whose text claims to be a numbered reference.
        m = re.search(rf'\b({"|".join(KINDS)}|Section|Appendix|Part)\s+([\w.]+)', text)
        if not m:
            continue
        kind, number = m.group(1), m.group(2)
        claimed = f'{kind} {number}'
        shown = ' '.join(label.split())
        # A figure, table, listing, algorithm, or checklist carries its kind word in its own
        # label, so the whole reference text has to appear there. A subsection
        # does not: paper.lua shows the bare number in the margin and puts the
        # kind word in the reference instead, so "Section 1.3" points at a
        # heading labeled "1.3" and both are right. Comparing the full phrase
        # against that label failed every subsection reference in the corpus.
        if claimed.lower() not in shown.lower() and shown != number:
            out.append(
                f'cross-reference text {claimed!r} points at #{target}, '
                f'which is labeled {label.strip()!r}')
    return out


def _aliases(term: str) -> list[str]:
    """A term, plus the short form an abbreviation entry carries beside it."""
    term = ' '.join(term.split()).strip(' .·—–-')
    if not term:
        return []
    out = [term]
    m = re.match(r'^(.*?)\s*\(([^)]+)\)\s*$', term)
    if m:
        out = [m.group(1).strip(), m.group(2).strip()]
    return [a for a in out if len(a) > 1]


def check_glossary(doc: Doc, html: str = '') -> tuple[list[str], list[str]]:
    """Check 6. Returns (hard failures, advisories) per `glossary`'s table."""
    hard, advisory = [], []
    if not doc.glossary_terms:
        return hard, advisory

    # A link to a #g- anchor with no matching entry.
    for link in doc.links:
        if link['href'].startswith('#g-') and link['href'][1:] not in doc.ids:
            hard.append(f'glossary link {link["href"]} has no matching entry')

    linked_anchors = {lk['href'][1:] for lk in doc.links if lk['href'].startswith('#g-')}

    # `glossary` asks for the page's own hover card on every link to an entry. The
    # build appends gloss.js beside zoom.js; a page with entries and no card has a
    # front matter promising a definition on hover that nothing keeps.
    if html and 'setAttribute("role", "tooltip")' not in html:
        hard.append('glossary present but no hover card script (gloss.js) in the page')

    # An entry nothing links to is an orphan: either padding, or a definition no
    # reader will ever reach.
    for anchor in sorted(doc.glossary_terms):
        if anchor not in linked_anchors:
            term = ' '.join(doc.glossary_terms[anchor].split())
            hard.append(f'orphan glossary entry: {anchor} ({term!r}) is linked from nowhere')

    # A marked homograph still has to resolve and still may not be an orphan, both
    # checked above. Only the per-section requirement is dropped: every section of a
    # document contains "when" or "build" in its ordinary sense, and no link belongs
    # on those.
    terms = {a: t for a, t in doc.glossary_terms.items() if a not in doc.homographs}
    h, a = _section_linking(doc, terms, doc.glossary_sections)
    return hard + h, advisory + a


def _section_linking(doc: Doc, terms: dict[str, str],
                     exempt: set[int]) -> tuple[list[str], list[str]]:
    """Every section that uses a term links its first mention to the term's anchor.

    Shared by the glossary and the roles table, whose anchors `roles` puts under the
    same rule. The section holding the entries is exempt: requiring the glossary to
    link its own terms back to itself would fail every document that has one. The
    references list is exempt too. Its entries are titles quoted from other people's
    pages, and a link inside a quotation puts this document's definition into someone
    else's words; a market report had to link four source titles to pass before this
    exemption.
    """
    hard, advisory = [], []
    for sec, anchor, alias, linked_here, first_plain in section_uses(doc, terms, exempt):
        title = doc.sections[sec] if sec < len(doc.sections) else '(front matter)'
        title = ' '.join(title.split())[:40] or f'section {sec}'
        if not linked_here:
            hard.append(
                f'section {title!r} uses {alias!r} but never links it to #{anchor}')
        elif first_plain != 'linked':
            advisory.append(
                f'section {title!r} links {alias!r}, but not at its first '
                f'occurrence (…{first_plain}…)')
    return hard, advisory


def section_uses(doc: Doc, terms: dict[str, str],
                 exempt: set[int]) -> list[tuple[int, str, str, bool, str]]:
    """Each section's use of each term, as (section, anchor, alias, linked, first).

    `linked` says whether the section links the alias to its anchor anywhere; `first` is
    'linked' when the first mention is the link, else the text of the first plain one.
    The facts `_section_linking` grades, kept apart so tidy.py links exactly the
    mentions this check fails, from this one reading of the rule.
    """
    by_section: dict[int, list[dict]] = defaultdict(list)
    for r in doc.runs:
        if r['section'] not in exempt and not r.get('sources'):
            by_section[r['section']].append(r)

    out = []
    for anchor, raw in sorted(terms.items()):
        for alias in _aliases(raw):
            pat = re.compile(rf'\b{re.escape(alias)}(?:s|es)?\b', re.I)
            for sec, runs in sorted(by_section.items()):
                first_plain = None
                linked_here = False
                for r in runs:
                    if r['opaque']:
                        continue
                    # pandoc wraps long paragraphs, so a two-word term can carry a
                    # newline inside its own link text; match on collapsed spaces.
                    if not pat.search(' '.join(r['text'].split())):
                        continue
                    if r['href'] == f'#{anchor}':
                        linked_here = True
                        if first_plain is None:
                            first_plain = 'linked'
                        break
                    if r['href'] is None and first_plain is None:
                        first_plain = ' '.join(r['text'].split())[:60]
                if first_plain is not None:
                    out.append((sec, anchor, alias, linked_here, first_plain))
    return out


def _cells(row_html: str, tag: str) -> list[str]:
    cells = re.findall(rf'<{tag}\b[^>]*>(.*?)</{tag}>', row_html, re.S)
    return [' '.join(re.sub(r'<[^>]+>', ' ', c).split()) for c in cells]


def check_roles(doc: Doc, html: str) -> tuple[list[str], list[str]]:
    """Check 6, for roles. Returns (hard failures, reports) per `roles`' table.

    A roles table is the one whose rows carry `r-` anchors. Its columns are found by
    their headers, since *Side* is present only where a document has more than one.
    """
    hard, report = [], []
    for link in doc.links:
        if link['href'].startswith('#r-') and link['href'][1:] not in doc.ids:
            hard.append(f'role link {link["href"]} has no row in the roles table')
    if not doc.role_terms:
        return hard, report

    # The build links every chip to its row and stops on one naming no row, so a bare
    # chip here means the page was built some other way.
    for m in re.finditer(r'<span class="who">(?!<a href="#r-)(.*?)</span>', html, re.S):
        name = ' '.join(re.sub(r'<[^>]+>', ' ', m.group(1)).split())
        hard.append(f'a checklist chip names {name!r}, which links to no role row')

    tables = [t for t in re.findall(r'<table\b.*?</table>', html, re.S) if 'id="r-' in t]
    other_names: list[tuple[str, str]] = []
    for table in tables:
        heads = [h.lower() for h in _cells(table, 'th')]
        held = heads.index('held by') if 'held by' in heads else None
        other = heads.index('other names') if 'other names' in heads else None
        if held is None:
            hard.append('the roles table has no Held by column')
        for row in re.findall(r'<tr\b[^>]*>(.*?)</tr>', table, re.S):
            if 'id="r-' not in row:
                continue
            cells = _cells(row, 'td')
            role = cells[0] if cells else '?'
            if held is not None and (held >= len(cells) or not cells[held]):
                hard.append(f'the role {role!r} has a blank Held by cell; write who, '
                            f'not named, open, or a count')
            if other is not None and other < len(cells):
                for name in re.split(r'[;,]|\bor\b', cells[other]):
                    name = re.sub(r'^\s*(?:also called|and)\s+', '', name).strip(' .')
                    if len(name) > 1 and name not in ('—', '–', '-'):
                        other_names.append((name, role))

    # An other name in the body is a report, not a failure: it is often an ordinary
    # word, as "manager" is, and only its author can say which sense a sentence meant.
    # Headings count, since `roles` keeps other names out of them too.
    for name, role in other_names:
        pat = re.compile(rf'\b{re.escape(name)}\b', re.I)
        for r in doc.runs:
            if r['section'] in doc.role_sections or r['href']:
                continue
            if pat.search(' '.join(r['text'].split())):
                title = doc.sections[r['section']] if r['section'] < len(doc.sections) else ''
                report.append(f'section {" ".join(title.split())[:40]!r} says {name!r}, '
                              f'an other name for the role {role!r}')
                break

    linked = {lk['href'][1:] for lk in doc.links if lk['href'].startswith('#r-')}
    for anchor in sorted(doc.role_terms):
        if anchor not in linked:
            report.append(f'the role {anchor} ({doc.role_terms[anchor].strip()!r}) '
                          f'is mentioned by no section')

    h, a = _section_linking(doc, doc.role_terms, doc.role_sections)
    return hard + h, report + a
def check_sources(doc: Doc) -> list[str]:
    """Check 8. The references and the `[N]` citations that point into them.

    `paper.lua` links a citation only where entry N exists, so a citation with no
    entry arrives as plain text and passes the link check. Entries are numbered by
    hand in the order the body first cites them; a cut or a moved paragraph leaves
    every link resolving while the order no longer matches, which is the promise a
    references section makes about itself.
    """
    out = []
    entries = doc.source_entries
    if entries and entries != list(range(1, len(entries) + 1)):
        out.append(f'reference entries are numbered {_runs(entries)}, '
                   f'expected 1..{len(entries)} in document order')

    cited: list[int] = []
    for link in doc.links:
        m = re.match(r'^#src-(\d+)$', link['href'])
        if m and not link.get('nav') and not link.get('sources'):
            cited.append(int(m.group(1)))

    for n in sorted(set(entries) - set(cited)):
        out.append(f'reference [{n}] is cited from nowhere in the body')

    # Plain `[N]` in the body is a citation paper.lua could not link. Only judged
    # when the document has references at all, and never inside code.
    if entries:
        for r in doc.runs:
            if r['opaque'] or r['href'] or r.get('sources'):
                continue
            for m in re.finditer(r'\[(\d{1,3})\]', r['text']):
                out.append(f'citation [{m.group(1)}] has no entry in the references')

    firsts = list(dict.fromkeys(cited))
    if firsts and firsts != sorted(firsts):
        for i, n in enumerate(firsts):
            if i and n < firsts[i - 1]:
                out.append(f'first citations are out of order: [{n}] is first cited '
                           f'after [{firsts[i - 1]}]; renumber the references by '
                           f'position of first citation')
                break
    return out


def check_source_card(doc: Doc, html: str) -> list[str]:
    """A page with references owes each citation the same hover card as a glossary link."""
    if doc.source_entries and 'a[href^="#src-"]' not in html:
        return ['references present but the hover card script (gloss.js) does not '
                'cover citations; re-vendor gloss.js from the template']
    return []


def _runs(nums: list[int]) -> str:
    """`[1, 2, 3, 5]` as '1-3, 5', so a long list of entries reports readably."""
    parts, start = [], None
    for i, n in enumerate(nums):
        if start is None:
            start = n
        nxt = nums[i + 1] if i + 1 < len(nums) else None
        if nxt != n + 1:
            parts.append(str(start) if start == n else f'{start}-{n}')
            start = None
    return ', '.join(parts)


def check_scaffolding(html: str, doc: Doc) -> list[str]:
    out = list(doc.unbalanced)
    text = re.sub(r'<[^>]+>', ' ', html)
    for pat in SCAFFOLDING:
        for m in re.finditer(pat, text, re.I):
            ctx = ' '.join(text[max(0, m.start() - 40):m.end() + 40].split())
            out.append(f'scaffolding text left in the document: …{ctx}…')
    return out


# Pandoc attribute syntax that reached the page as text means the source around it did not
# parse as intended. The usual cause is a heading with no blank line before it, which the
# list item above swallows: the page then shows "# How do we benefit? {#benefit}" inside a
# bullet and loses the section, and every other check still passes.
LEAKED = re.compile(r'\{[#.][\w:-]+(?:\s+[^{}<>\n]*)?\}')


def check_leaked_markup(html: str) -> list[str]:
    body = re.sub(r'<(script|style|code|pre)\b.*?</\1>', ' ', html, flags=re.S | re.I)
    text = re.sub(r'<[^>]+>', ' ', body)
    out = []
    for m in LEAKED.finditer(text):
        ctx = ' '.join(text[max(0, m.start() - 50):m.end() + 10].split())
        out.append(f'source markup shows as text (a heading or span that did not parse): …{ctx}…')
    return out


def verify(path: Path) -> int:
    if not path.exists():
        print(f'verify: no such file: {path}', file=sys.stderr)
        return 1
    html = path.read_text(errors='replace')

    doc = Doc()
    try:
        doc.feed(html)
    except Exception as exc:                      # noqa: BLE001 — report, don't crash
        print(f'verify: {path.name} did not parse: {exc}', file=sys.stderr)
        return 1

    gloss_hard, gloss_advisory = check_glossary(doc, html)
    role_hard, role_report = check_roles(doc, html)
    groups = [
        ('self-contained', check_self_contained(html)),
        ('internal links', check_links(doc)),
        ('numbering', check_numbering(doc)),
        ('cross-reference text', check_xref_text(doc)),
        ('unlinked references', check_bare_refs(html)),
        ('empty brackets', check_empty_brackets(html)),
        ('key points', check_key_points(html)),
        ('glossary linking', gloss_hard),
        ('roles', role_hard),
        ('references', check_sources(doc) + check_source_card(doc, html)),
        ('scaffolding and tags', check_scaffolding(html, doc)),
        ('leaked markup', check_leaked_markup(html)),
    ]
    failures = sum(len(v) for _, v in groups)

    print(f'{path.name}: {len(html):,} bytes · {len(doc.ids)} anchors · '
          f'{len(doc.sections)} sections · {len(doc.glossary_terms)} glossary entries')
    for name, problems in groups:
        for p in problems:
            print(f'  FAIL  [{name}] {p}')
    for a in gloss_advisory:
        print(f'  note  [glossary linking] {a}')
    for a in role_report:
        print(f'  note  [roles] {a}')

    notes = len(gloss_advisory) + len(role_report)
    if failures:
        print(f'\n{failures} failure(s).')
    else:
        print('  all checks pass' + (f' ({notes} advisory note(s))' if notes else ''))
    return 1 if failures else 0


def main() -> int:
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('document', type=Path,
                    help='the built HTML document, as the Makefile passes it')
    return verify(ap.parse_args().document)


if __name__ == '__main__':
    raise SystemExit(main())
