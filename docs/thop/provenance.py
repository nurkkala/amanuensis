#!/usr/bin/env python3
"""What a built document says about where it came from. One tool, every backend.

    uv run provenance.py --source index.md --backend pandoc --pandoc
    uv run provenance.py --source index.html --backend html --json

Every field is computed at build time from the tree the build is running in, so
nothing here is ever typed by hand or stored in the source. The one exception is
`created`, which the templates let the front matter override, because git loses a
file's origin when history is rewritten or a file is moved without `--follow`
finding it.

The fields, and who consumes each:

    builtat     when this build ran                              masthead stamp
    commit      short id of HEAD, `-dirty` when the tree differs  masthead stamp
    tag         the release tag on HEAD, when there is one        masthead stamp
    nearest     the last tag behind HEAD and how far behind       colophon
    branch      the branch HEAD is on                             colophon
    remote      origin's URL, as a display string                 colophon
    remote_url  origin's URL, as something a browser can open     colophon
    source      the source file, led by the checkout name, or ~   colophon
    created     when the source file first entered the repo       colophon
    toolchain   the renderers and their versions                  colophon
    template    a fingerprint of the vendored template code       colophon

The fingerprint is how a vendored copy shows its age. `paper` vendors its tools
into every document rather than linking them, and warns that the copies drift
with nothing to notice; a document that prints the fingerprint of the code it was
built with can be compared against the skill's copy at a glance. It hashes the
code and not the stylesheet or the Makefile, because those two are the files a
document is expected to customize.

Stdlib only, like the rest of the house tooling.
"""
from __future__ import annotations


import argparse
import hashlib
import json
import shlex
import subprocess
import sys
import time
from pathlib import Path

# The template's code, in every backend. A file missing from a document's
# directory is skipped, so one fingerprint serves the pandoc, HTML and Typst
# copies alike. Order fixed so the hash is. The Mermaid renderer and its helper
# are left out because a document vendors them only when a figure needs them,
# and a fingerprint that depends on whether a document draws with Mermaid would
# say the copies differ when they do not.
TEMPLATE_CODE = (
    'paper.lua', 'template.html', 'zoom.js', 'zoom.html',
    'rollup.py',
    'typst.lua', 'template.typst',
    'verify.py', 'svgtools.py', 'provenance.py',
)

# What each backend renders with. Python is named for the HTML backend because
# rollup.py is the whole renderer there.
BACKEND_TOOLS = {
    'pandoc': ('pandoc', 'pandoc-crossref'),
    'typst': ('pandoc', 'pandoc-crossref', 'typst'),
    'html': ('python',),
}


# --------------------------------------------------------------- pure helpers

def home_relative(path: Path, home: Path) -> str:
    """`~/src/x/index.md` for a path under the home directory; absolute otherwise."""
    try:
        return '~/' + path.relative_to(home).as_posix()
    except ValueError:
        return path.as_posix()


def checkout_relative(path: Path, root: Path) -> str:
    """`cleanroom/docs/design.md` — repo-relative, led by the checkout's name.

    A bare `docs/design.md` is relative to a root the reader cannot see, and a
    reader working across sibling checkouts holds several with a `docs/` in
    them. The name comes from the root directory rather than from the remote, so
    it stays true in a fork, in a clone made under another name, and in a
    worktree: the row describes the tree the build ran in. Raises `ValueError`
    for a path outside `root`, like `Path.relative_to` itself.
    """
    return f'{root.name}/{path.relative_to(root).as_posix()}'


def display_remote(url: str) -> tuple[str, str | None]:
    """A remote URL as (display text, browser URL or None).

    `git@host:org/repo.git` is what most clones carry and no browser opens it;
    the https form of the same path usually does, and is what a reader wants to
    click. The display text keeps the host and path and drops the `.git`, which
    says nothing. A URL on an unusual scheme or port is shown as it is and not
    linked, since guessing wrong produces a link that 404s.
    """
    u = url.strip()
    if u.endswith('.git'):
        u = u[:-4]
    if u.startswith('https://') or u.startswith('http://'):
        return u.split('://', 1)[1], u
    if u.startswith('ssh://'):
        rest = u[len('ssh://'):]
        if '@' in rest.split('/', 1)[0]:
            rest = rest.split('@', 1)[1]
        host, _, path = rest.partition('/')
        if ':' in host:            # a port: leave the URL alone
            return rest, None
        return f'{host}/{path}', f'https://{host}/{path}'
    if ':' in u and '://' not in u:   # scp-like: user@host:path
        hostpart, _, path = u.partition(':')
        host = hostpart.split('@', 1)[-1]
        return f'{host}/{path}', f'https://{host}/{path}'
    return u, None


def fingerprint(paths: list[Path]) -> str | None:
    """Seven hex digits over the template code present, in fixed order."""
    h = hashlib.sha256()
    found = False
    for p in paths:
        if p.exists():
            found = True
            h.update(p.name.encode())
            h.update(p.read_bytes())
    return h.hexdigest()[:7] if found else None


def version_line(tool: str, output: str) -> str | None:
    """`pandoc 3.11` from the first line of a --version banner; None if unreadable."""
    first = output.strip().splitlines()[0] if output.strip() else ''
    parts = first.split()
    if len(parts) < 2:
        return None
    ver = parts[1].lstrip('v').rstrip(',')
    return f'{tool} {ver}'


# ---------------------------------------------------------------- collection

def _run(args: list[str], cwd: Path) -> str | None:
    try:
        r = subprocess.run(args, cwd=cwd, capture_output=True, text=True, check=True)
        return r.stdout.strip()
    except (subprocess.CalledProcessError, FileNotFoundError, OSError):
        return None


def _git(*args: str, cwd: Path) -> str | None:
    return _run(['git', *args], cwd)


def _birth_date(path: Path) -> str | None:
    """When the file was created, for a source outside any repository."""
    try:
        st = path.stat()
    except OSError:
        return None
    born = getattr(st, 'st_birthtime', None)
    if born is None:
        return None
    return time.strftime('%Y-%m-%d %H:%M %Z', time.localtime(born))


def collect(source: Path, backend: str) -> dict:
    source = source.resolve()
    here = source.parent
    out: dict = {'builtat': time.strftime('%Y-%m-%d %H:%M %Z')}

    top = _git('rev-parse', '--show-toplevel', cwd=here)
    if top:
        root = Path(top)
        commit = _git('rev-parse', '--short', 'HEAD', cwd=here)
        if commit:
            if _git('diff', '--quiet', 'HEAD', cwd=here) is None:
                commit += '-dirty'
            out['commit'] = commit
        tag = _git('describe', '--tags', '--exact-match', cwd=here)
        if tag:
            out['tag'] = tag
        else:
            last = _git('describe', '--tags', '--abbrev=0', cwd=here)
            if last:
                behind = _git('rev-list', '--count', f'{last}..HEAD', cwd=here) or '?'
                out['nearest'] = f'{last} +{behind}'
        branch = _git('rev-parse', '--abbrev-ref', 'HEAD', cwd=here)
        if branch and branch != 'HEAD':
            out['branch'] = branch
        remote = _git('remote', 'get-url', 'origin', cwd=here)
        if remote:
            shown, link = display_remote(remote)
            out['remote'] = shown
            if link:
                out['remote_url'] = link
        try:
            out['source'] = checkout_relative(source, root)
        except ValueError:
            out['source'] = home_relative(source, Path.home())
        # The author time as a Unix stamp, formatted here the way the build time
        # is, with the local zone name; git's own format strings drop the zone.
        # The last line is the earliest commit.
        first = _git('log', '--diff-filter=A', '--follow', '--format=%at', '--',
                     source.name, cwd=here)
        if first and first.splitlines()[-1].isdigit():
            born = int(first.splitlines()[-1])
            out['created'] = time.strftime('%Y-%m-%d %H:%M %Z', time.localtime(born))
    else:
        out['source'] = home_relative(source, Path.home())

    if 'created' not in out:
        born = _birth_date(source)
        if born:
            out['created'] = born

    tools = []
    for tool in BACKEND_TOOLS.get(backend, ()):
        if tool == 'python':
            v = sys.version.split()[0]
            tools.append(f'python {v}')
            continue
        banner = _run([tool, '--version'], here)
        line = version_line(tool, banner) if banner else None
        if line:
            tools.append(line)
    if tools:
        out['toolchain'] = ' · '.join(tools)

    # Beside the source once vendored; one directory up while the template still
    # sits in the skill, where the shared tools live. The same rule the Makefiles
    # use to find verify.py, so the seed and a faithful copy hash the same.
    fp = fingerprint([(here / n) if (here / n).exists() else (here.parent / n)
                      for n in TEMPLATE_CODE])
    if fp:
        out['template'] = fp
    return out


# ----------------------------------------------------------------------- CLI

def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--source', type=Path, required=True,
                    help='the document source file (index.md, index.html)')
    ap.add_argument('--backend', choices=sorted(BACKEND_TOOLS), default='pandoc')
    how = ap.add_mutually_exclusive_group()
    how.add_argument('--pandoc', action='store_true',
                     help='print `-M key=value` arguments, shell-quoted, one line')
    how.add_argument('--json', action='store_true', help='print the fields as JSON')
    a = ap.parse_args()

    fields = collect(a.source, a.backend)
    if a.json:
        json.dump(fields, sys.stdout, indent=2)
        print()
    elif a.pandoc:
        print(' '.join(f'-M {shlex.quote(f"{k}={v}")}' for k, v in fields.items()))
    else:
        w = max(len(k) for k in fields)
        for k, v in fields.items():
            print(f'{k:<{w}}  {v}')


if __name__ == '__main__':
    main()
