import { tally } from "../../shared/counts";
import { CiteButton, useCiting } from "./CiteButton";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { parseLibraryUrl, type LibraryFile, type LibraryPage, type LibraryPassage } from "../../shared/library";
import type { Source } from "../../shared/schemas";
import { app, toast } from "../lib/app";
import { addFiles, askAbout, citeLibrary, library, libraryApi, removeFile, updateFile } from "../lib/library";
import { useStore } from "../lib/store";
import { confirmDialog, Icon, openDialog, promptText, Spinner } from "./common";

const ACCEPT = ".pdf,.docx,.md,.markdown,.txt,.text,.html,.htm,.vtt,.srt,.csv,.tex,.rst";
const KIND: Record<LibraryFile["kind"], string> = { pdf: "PDF", docx: "Word", md: "Markdown", html: "HTML", txt: "Text" };

export function Library() {
  const files = useStore(library, (s) => s.files);
  const docId = useStore(app, (s) => s.docId);
  const [problems, setProblems] = useState<string[]>([]);
  const [adding, setAdding] = useState(0);
  const [over, setOver] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  useEffect(() => setProblems([]), [docId]);

  const add = async (items: { name: string; data: Blob; title?: string }[]) => {
    if (!items.length) return;
    setProblems([]);
    setAdding((n) => n + 1);
    const refused = await addFiles(items);
    setAdding((n) => n - 1);
    setProblems((p) => [...p, ...refused]);
  };
  const addList = (list: FileList | null) => add([...(list ?? [])].map((f) => ({ name: f.name, data: f })));

  // A file dropped just outside the area would otherwise replace the app with that file.
  useEffect(() => {
    const guard = (e: DragEvent) => {
      if (!e.defaultPrevented && e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    window.addEventListener("dragover", guard);
    window.addEventListener("drop", guard);
    return () => {
      window.removeEventListener("dragover", guard);
      window.removeEventListener("drop", guard);
    };
  }, []);

  const paste = async () => {
    const got = await openDialog<{ title: string; text: string }>({ title: "Paste text into the library", body: (close) => <PasteBody close={close} /> });
    if (got) await add([{ name: `${got.title}.txt`, data: new Blob([got.text]), title: got.title }]);
  };

  return (
    <section className="library" aria-label="Library">
      <div className="small-head">Library</div>
      <div
        className={`lib-drop ${over ? "over" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void addList(e.dataTransfer.files);
        }}
      >
        <div>{over ? "Drop to add to the library" : "Drop PDFs, Word files or notes here"}</div>
        <div className="row">
          <button className="btn btn-small" onClick={() => picker.current?.click()}>
            Choose files
          </button>
          <button className="btn btn-small" onClick={() => void paste()}>
            Paste text
          </button>
          {adding > 0 && <Spinner />}
        </div>
        <input
          ref={picker}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(e) => {
            void addList(e.target.files).then(() => picker.current && (picker.current.value = ""));
          }}
        />
      </div>
      {files.length === 0 && <p className="muted small pad">Amanuensis looks here first when it checks facts, researches, drafts and chats, and tells you the page. Files stay on this computer; passages that match go to the AI you've chosen.</p>}
      {problems.map((p, i) => (
        <div key={i} className="error-box">
          {p}
          <button className="icon-btn subtle" aria-label="Dismiss" onClick={() => setProblems(problems.filter((_, j) => j !== i))}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
      {files.map((f) => (
        <FileRow key={f.id} file={f} />
      ))}
      {files.some((f) => f.status === "ready") && <LibrarySearch files={files} />}
    </section>
  );
}

function PasteBody({ close }: { close: (v: unknown) => void }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  return (
    <div className="modal-body">
      <label className="field-label" htmlFor="lib-paste-title">
        Name
      </label>
      <input id="lib-paste-title" className="input" autoFocus value={title} placeholder="Interview with the test team" onChange={(e) => setTitle(e.target.value)} />
      <label className="field-label" htmlFor="lib-paste-text">
        Text
      </label>
      <textarea id="lib-paste-text" className="input" rows={10} value={text} onChange={(e) => setText(e.target.value)} />
      <div className="modal-actions">
        <span className="grow" />
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!title.trim() || !text.trim()} onClick={() => close({ title: title.trim(), text })}>
          Add to library
        </button>
      </div>
    </div>
  );
}

function FileRow({ file: f }: { file: LibraryFile }) {
  const refs = useStore(app, (s) => s.meta.references);
  const [open, setOpen] = useState(false);
  const linked = refs.find((r) => r.id === f.referenceId);
  const remove = async () => {
    if (await confirmDialog("Remove from library", `Remove “${f.title}” and its text from this document's library? References and citations in the document stay.`, "Remove")) await removeFile(f.id);
  };
  const rename = async () => {
    const title = await promptText("Rename source", { label: "Title, as it should appear in a reference", initial: f.title });
    if (title) await updateFile(f.id, { title });
  };
  const count = tally(f.pages, f.unit);
  return (
    <div className="lib-file">
      <div className="lib-file-main">
        <div className="grow">
          {f.status === "ready" ? (
            <button className="lib-title" onClick={() => openLibrary(f.id)} title={`Read ${f.name}`}>
              {f.title}
            </button>
          ) : (
            <div className="lib-title">{f.title}</div>
          )}
          <div className="muted small">
            {f.status === "processing" && (
              <span className="lib-progress">
                <Spinner /> {f.progress?.total ? `Reading page ${Math.min(f.progress.done + 1, f.progress.total).toLocaleString()} of ${f.progress.total.toLocaleString()}…` : "Waiting to be read…"}
              </span>
            )}
            {f.status === "ready" && `${KIND[f.kind]} · ${count}${linked ? ` · @${linked.id}` : ""}`}
            {f.status === "error" && KIND[f.kind]}
          </div>
        </div>
        {f.status === "ready" && (
          <>
            <button className="btn btn-small btn-ghost" title="Cite the whole source at the cursor" onClick={() => citeLibrary({ fileId: f.id, where: "" })}>
              Cite
            </button>
            <button className="icon-btn subtle" aria-label="More" title="More" aria-expanded={open} onClick={() => setOpen(!open)}>
              <Icon name="gear" size={14} />
            </button>
          </>
        )}
        {f.status !== "ready" && (
          <button className="icon-btn subtle" aria-label="Remove from library" title="Remove" onClick={() => void remove()}>
            <Icon name="trash" size={14} />
          </button>
        )}
      </div>
      {f.status === "error" && <div className="error-box">{f.error}</div>}
      {f.note && <div className="lib-note small">{f.note}</div>}
      {open && f.status === "ready" && (
        <div className="lib-more">
          <div className="row">
            <button className="btn btn-small" onClick={() => askAbout(f.id)}>
              Ask about this source
            </button>
            <button className="btn btn-small" onClick={() => void rename()}>
              Rename
            </button>
            <button className="btn btn-small" onClick={() => void remove()}>
              Remove
            </button>
          </div>
          <label className="lib-link small">
            <span>Reference</span>
            <select className="input input-small" value={linked?.id ?? ""} onChange={(e) => void updateFile(f.id, { referenceId: e.target.value })}>
              <option value="">Added when you first cite it</option>
              {refs.map((r) => (
                <option key={r.id} value={r.id}>
                  @{r.id}: {r.title}
                </option>
              ))}
            </select>
          </label>
          <div className="muted small">{f.name}</div>
        </div>
      )}
    </div>
  );
}

function LibrarySearch({ files }: { files: LibraryFile[] }) {
  const [q, setQ] = useState("");
  const [result, setResult] = useState<{ q: string; hits: LibraryPassage[] } | null>(null);
  const query = q.trim();
  const version = files.map((f) => f.id + f.status + f.title).join();
  useEffect(() => {
    if (!query) return setResult(null);
    let stale = false;
    const t = setTimeout(() => {
      libraryApi
        .search(query)
        .then((hits) => !stale && setResult({ q: query, hits }))
        .catch((err) => toast((err as Error).message));
    }, 180);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [query, version]);
  return (
    <div className="lib-search">
      <input className="input" type="search" value={q} placeholder="Search the library…" aria-label="Search the library" onChange={(e) => setQ(e.target.value)} />
      {result && result.hits.length === 0 && <p className="muted small">Nothing in the library matches “{result.q}”. It looks for words, so try the terms the source would use.</p>}
      {result?.hits.map((h, i) => (
        <div key={i} className="lib-hit">
          <button className="lib-hit-head" onClick={() => openLibrary(h.fileId, { n: h.n, highlight: h.text, words: result.q })}>
            <span className="lib-hit-title">{h.title}</span>
            <span className="lib-where">{h.where}</span>
          </button>
          <Clamp text={h.text} words={result.q} />
          <div className="row">
            <button className="btn btn-small btn-ghost" onClick={() => openLibrary(h.fileId, { n: h.n, highlight: h.text, words: result.q })} title="Open the page and select the words to quote">
              Quote…
            </button>
            <button className="btn btn-small btn-ghost" onClick={() => citeLibrary(h)}>
              Cite
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A few lines of a passage, starting near the first match. */
function Clamp({ text: raw, words }: { text: string; words: string }) {
  const text = raw.replace(/\s*\n\s*/g, "  ");
  const terms = searchWords(words);
  const re = terms.length ? wordPattern(terms) : null;
  const first = re ? text.search(re) : 0;
  const start = first > 160 ? text.lastIndexOf(" ", first - 80) + 1 : 0;
  const shown = text.slice(start, start + 320);
  return (
    <p className="lib-snippet">
      {start > 0 && "… "}
      {mark(shown, re)}
      {start + 320 < text.length && " …"}
    </p>
  );
}

const searchWords = (q: string) => (q.match(/[\p{L}\p{N}][\p{L}\p{N}.\-/]*/gu) ?? []).filter((w) => w.length > 2 || /[^a-z]/.test(w));
const wordPattern = (words: string[]) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.map((w) => (w.length > 5 && /^\p{L}+$/u.test(w) ? w.slice(0, -2) : w).replace(/[.\-/]/g, "\\$&")).join("|")})\\p{L}*`, "giu");

function mark(text: string, re: RegExp | null): ReactNode {
  if (!re) return text;
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(re)) {
    out.push(text.slice(at, m.index), <mark key={m.index}>{m[0]}</mark>);
    at = m.index + m[0].length;
  }
  return [...out, text.slice(at)];
}

// ------------------------------------------------------------------ reading

interface Place {
  n?: number;
  where?: string;
  /** A passage to highlight; with `words`, only those words within it. */
  highlight?: string;
  words?: string;
}

/** Open a file at a page, optionally with some of its words highlighted. */
export function openLibrary(fileId: string, at: Place = {}) {
  const file = library.get().files.find((f) => f.id === fileId);
  if (!file) return toast("That file is no longer in the library.");
  void openDialog({ title: file.title, wide: true, body: (close) => <Reader file={file} at={at} close={() => close(null)} /> });
}

function Reader({ file, at, close }: { file: LibraryFile; at: Place; close: () => void }) {
  const [pages, setPages] = useState<LibraryPage[] | null>(null);
  const [error, setError] = useState("");
  const [n, setN] = useState(at.n ?? 1);
  const [picked, setPicked] = useState("");
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    libraryApi
      .pages(file.id)
      .then((r) => {
        setPages(r.pages);
        const target = !at.n && at.where ? r.pages.find((p) => p.where === at.where || p.where === at.where!.replace(/^pp\. (.+?)[–-].*/, "p. $1")) : undefined;
        if (target) setN(target.n);
      })
      .catch((err) => setError((err as Error).message));
  }, [file.id, at.n, at.where]);
  useEffect(() => {
    const onSelect = () => {
      const sel = getSelection();
      const inside = !!sel && !sel.isCollapsed && !!body.current?.contains(sel.anchorNode) && !!body.current.contains(sel.focusNode);
      setPicked(inside ? sel.toString().trim() : "");
    };
    document.addEventListener("selectionchange", onSelect);
    return () => document.removeEventListener("selectionchange", onSelect);
  }, []);
  const page = pages?.find((p) => p.n === n) ?? pages?.[0];
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const hit = el.querySelector("mark");
    if (hit) hit.scrollIntoView({ block: "center" });
    else el.scrollTop = 0;
  }, [page]);
  const shown = useMemo(() => (page ? highlight(page.text, at.highlight ?? "", at.words ?? "") : null), [page, at]);

  if (error) return <div className="modal-body error-box">{error}</div>;
  if (!pages || !page)
    return (
      <div className="modal-body">
        <Spinner />
      </div>
    );
  const go = (to: number) => setN(Math.max(1, Math.min(pages.length, to)));
  return (
    <div className="modal-body lib-reader">
      <div className="lib-nav">
        <button className="btn btn-small" disabled={page.n <= 1} onClick={() => go(page.n - 1)}>
          Previous
        </button>
        <select className="input input-small" aria-label={`Go to ${file.unit}`} value={page.n} onChange={(e) => go(Number(e.target.value))}>
          {pages.map((p) => (
            <option key={p.n} value={p.n}>
              {p.where}
            </option>
          ))}
        </select>
        <button className="btn btn-small" disabled={page.n >= pages.length} onClick={() => go(page.n + 1)}>
          Next
        </button>
        <span className="grow" />
        <a className="small" href={`${libraryApi.originalUrl(file.id)}${file.kind === "pdf" ? `#page=${page.n}` : ""}`} target="_blank" rel="noopener noreferrer">
          {file.kind === "pdf" ? "Open the PDF here" : "Download the original"}
        </a>
      </div>
      <div className="lib-page" ref={body} tabIndex={0}>
        {page.text ? shown : <span className="muted">There's no text on this page.</span>}
      </div>
      <div className="lib-actions">
        <span className="muted small grow">{picked ? `${tally(picked.split(/\s+/).length, "word")} selected` : "Select words above to quote them."}</span>
        <button
          className="btn"
          onClick={() => {
            close();
            askAbout(file.id);
          }}
        >
          Ask about this source
        </button>
        <button
          className="btn"
          onClick={() => {
            close();
            citeLibrary({ fileId: file.id, where: page.where });
          }}
        >
          Cite this {file.unit}
        </button>
        <button
          className="btn btn-primary"
          disabled={!picked}
          onMouseDown={(e) => e.preventDefault()} // keep the selection
          onClick={() => {
            close();
            citeLibrary({ fileId: file.id, where: page.where }, { quote: picked });
          }}
        >
          Quote
        </button>
      </div>
    </div>
  );
}

/** Highlight a passage of the page, allowing for differences in line breaks. */
function highlight(text: string, passage: string, only: string): ReactNode {
  const words = passage.replace(/ … [\s\S]*/, "").trim().split(/\s+/).filter(Boolean).slice(0, 400);
  if (!words.length) return text;
  const m = text.match(new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")));
  if (!m || m.index === undefined) return text;
  const terms = searchWords(only);
  return [text.slice(0, m.index), <span key="m">{terms.length ? mark(m[0], wordPattern(terms)) : <mark>{m[0]}</mark>}</span>, text.slice(m.index + m[0].length)];
}

// Library links in chat answers (see linkLibraryCitations).
document.addEventListener("click", (e) => {
  const href = (e.target as Element | null)?.closest?.('a[href^="#library/"]')?.getAttribute("href");
  const m = href?.match(/^#library\/([a-f0-9]{12})\/(.*)$/);
  if (!m) return;
  e.preventDefault();
  openLibrary(m[1], { where: decodeURIComponent(m[2]) });
});

// ------------------------------------------------------------------ in cards and chat

/** A source on a card that is a page of the author's own library. */
export function LibrarySourceRow({ source, onCite, at }: { source: Source; onCite?: () => unknown; at?: number }) {
  const place = parseLibraryUrl(source.url);
  const c = useCiting(source, at, onCite);
  if (!place) return null;
  return (
    <div className={`source stance-${source.stance} ${c.cited ? "cited" : ""}`}>
      <div className="source-main">
        <button className="lib-title source-title" onClick={() => openLibrary(place.fileId, { n: place.n, highlight: source.quote })}>
          {source.title}, {place.where}
        </button>
        {!c.shut && (
          <div className="source-host">
            <span className={`stance-dot stance-${source.stance}`} title={source.stance} />
            Your library
            {source.stance !== "context" && <span className="muted"> · {source.stance}</span>}
          </div>
        )}
        {!c.shut && source.quote && <blockquote className="source-quote">{source.quote}</blockquote>}
      </div>
      <div className="lib-source-actions">
        {!c.shut && source.quote && (
          <button className="btn btn-small btn-ghost" title="Insert these words with a citation at the cursor" onClick={() => citeLibrary(place, { quote: source.quote })}>
            Quote
          </button>
        )}
        {onCite && <CiteButton c={c} again={at === undefined} />}
      </div>
    </div>
  );
}

/** Above the chat box while a question is about one source. */
export function ChatSourceChip() {
  const file = useStore(library, (s) => s.files.find((f) => f.id === s.asking));
  if (!file) return null;
  return (
    <div className="lib-chip small">
      <Icon name="book" size={13} />
      <span className="grow">Asking about “{file.title}”</span>
      <button className="icon-btn subtle" aria-label="Ask about everything again" title="Ask about everything again" onClick={() => library.set({ asking: null })}>
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}
