import { useEffect, useRef, useState, type ReactNode } from "react";
import { counted } from "../../shared/counts";
import { allAuthors, identifyAll, plainText, sameWork, shortAuthors, yearOf, type Paper, type WorkNotice } from "../../shared/csl";
import { detectFormat } from "../../shared/bibtex";
import type { ZoteroItem } from "../../shared/scholarship";
import { app } from "../lib/app";
import type { Reference } from "../lib/doc";
import { referenceToCsl } from "../lib/reference";
import { addReference, importBibliography, type Added } from "../lib/references";
import { scholarApi } from "../lib/scholarApi";
import { useStore } from "../lib/store";
import { Icon, openDialog, Spinner } from "./common";

export function NoticeBadge({ notice }: { notice?: WorkNotice }) {
  if (!notice) return null;
  const text = notice.kind === "retracted" ? "Retracted" : "Concern raised";
  const title = `${notice.label}${notice.date ? `, ${notice.date}` : ""}`;
  const cls = `tag sch-notice sch-${notice.kind}`;
  return notice.url ? (
    <a className={cls} href={notice.url} target="_blank" rel="noopener noreferrer" title={`${title} (open the notice)`}>
      {text}
    </a>
  ) : (
    <span className={cls} title={title}>
      {text}
    </span>
  );
}

const report = (added: Added[]): string => {
  const n = (how: Added["how"]) => added.filter((a) => a.how === how).length;
  if (added.length === 1) {
    const [a] = added;
    return a.how === "new" ? `Added @${a.ref.id}.` : a.how === "updated" ? `Filled in the details of @${a.ref.id}.` : `Already in your references as @${a.ref.id}.`;
  }
  const bits = [n("new") && `added ${n("new")}`, n("updated") && `filled in ${n("updated")}`, n("existing") && `${n("existing")} already in your references`].filter(Boolean).join(", ");
  return `${bits.charAt(0).toUpperCase()}${bits.slice(1)}.`;
};

/** One box for everything: identifiers, links, pasted bibliographies, or words to search papers for. */
export function AddReference({ onCite, onQuery, autoFocus, children }: { onCite: (ref: Reference) => void; onQuery?: (q: string) => void; autoFocus?: boolean; children?: ReactNode }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState<{ text: string; bad?: boolean }[]>([]);
  const [papers, setPapers] = useState<Paper[] | null>(null);
  const ctl = useRef<AbortController | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const change = (v: string) => {
    setText(v);
    onQuery?.(v);
  };
  const ids = identifyAll(text);
  const format = detectFormat(text);
  const searching = !!text.trim() && !ids && !format;

  const importText = (src: string, from: string) => {
    let added: Added[] = [];
    try {
      added = importBibliography(src);
    } catch {
      /* reported below */
    }
    setNotes(added.length ? [{ text: report(added) }] : [{ text: `No references could be read from ${from}. It should be BibTeX, RIS or CSL-JSON.`, bad: true }]);
    return added.length > 0;
  };

  const submit = async () => {
    const q = text.trim();
    if (!q) return;
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    setNotes([]);
    setPapers(null);
    if (format) {
      if (importText(q, "that text")) change("");
      return;
    }
    const { docId } = app.get();
    setBusy(ids ? "Looking it up…" : "Searching papers…");
    try {
      if (ids) {
        const found = await scholarApi.resolve(q, mine.signal);
        if (mine.signal.aborted || app.get().docId !== docId) return;
        const added = found.flatMap((r) => (r.item ? [addReference(r.item, r.notice)] : []));
        setNotes([
          ...(added.length ? [{ text: report(added) }] : []),
          ...found.flatMap((r) => (r.error ? [{ text: found.length > 1 ? `${r.input}: ${r.error}` : r.error, bad: true }] : r.warning ? [{ text: r.warning, bad: true }] : [])),
          ...found.flatMap((r) => (r.notice ? [{ text: `${r.notice.kind === "retracted" ? "This paper has been retracted" : "An expression of concern has been published about this paper"}${r.notice.date ? ` (${r.notice.date})` : ""}.`, bad: true }] : [])),
        ]);
        if (added.length) change("");
      } else {
        const r = await scholarApi.search(q, mine.signal);
        if (mine.signal.aborted) return;
        setPapers(r.papers);
        setNotes([...(r.papers.length ? [] : [{ text: "No papers matched. Try fewer or different words.", bad: true }]), ...r.notes.map((n) => ({ text: n, bad: true }))]);
      }
    } catch (err) {
      if (!mine.signal.aborted) setNotes([{ text: (err as Error).message, bad: true }]);
    } finally {
      if (ctl.current === mine) setBusy("");
    }
  };

  return (
    <div className="sch-add">
      <div className="sch-add-row">
        <textarea
          className="input"
          rows={text.includes("\n") ? 4 : 1}
          autoFocus={autoFocus}
          value={text}
          aria-label="Add a reference or find papers"
          placeholder="DOI, link, ISBN, BibTeX or a topic"
          title="A DOI, arXiv number, PMID, ISBN or link; pasted BibTeX, RIS or CSL-JSON; or words to search papers for"
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !format) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        <button className="btn btn-primary" onClick={() => void submit()} disabled={!text.trim() || !!busy}>
          {searching ? "Find papers" : format ? "Import" : "Add"}
        </button>
      </div>
      <div className="sch-add-more small">
        <button className="link-btn" onClick={() => file.current?.click()}>
          Import a file…
        </button>
        <button
          className="link-btn"
          onClick={async () => {
            const added = await openDialog<Added[]>({ title: "Add from Zotero", wide: true, body: (close) => <ZoteroPicker close={close} /> });
            if (added?.length) setNotes([{ text: report(added) }]);
          }}
        >
          From Zotero…
        </button>
        <input
          ref={file}
          type="file"
          hidden
          accept=".bib,.bibtex,.ris,.json,.txt"
          onChange={async (e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) importText(await f.text(), f.name);
          }}
        />
      </div>
      {busy && (
        <div className="working">
          <Spinner /> {busy}
          <button className="btn btn-small btn-ghost" onClick={() => (ctl.current?.abort(), setBusy(""))}>
            Stop
          </button>
        </div>
      )}
      <div role="status">
        {notes.map((n, i) => (
          <div key={i} className={`small sch-note ${n.bad ? "bad" : ""}`}>
            {n.text}
          </div>
        ))}
      </div>
      {children}
      {papers && papers.length > 0 && (
        <div className="sch-papers">
          <div className="small-head">
            Papers found
            <button className="icon-btn subtle" aria-label="Close results" onClick={() => setPapers(null)}>
              <Icon name="x" size={13} />
            </button>
          </div>
          {papers.map((p, i) => (
            <PaperRow key={p.url + i} p={p} onCite={onCite} />
          ))}
        </div>
      )}
    </div>
  );
}

function PaperRow({ p, onCite }: { p: Paper; onCite: (ref: Reference) => void }) {
  const refs = useStore(app, (s) => s.meta.references);
  const have = refs.find((r) => sameWork(referenceToCsl(r), p.csl));
  const where = plainText(p.csl["container-title"]) || plainText(p.csl.publisher);
  const title = plainText(p.csl.title);
  return (
    <div className="sch-paper">
      {/^https?:/i.test(p.url) ? (
        <a className="source-title" href={p.url} target="_blank" rel="noopener noreferrer">
          {title}
        </a>
      ) : (
        <div className="source-title">{title}</div>
      )}
      <div className="muted small" title={allAuthors(p.csl.author)}>
        {[shortAuthors(p.csl.author), yearOf(p.csl), where].filter(Boolean).join(" · ")}
      </div>
      <NoticeBadge notice={p.notice} />
      {p.abstract && (
        <details>
          <summary className="small">Abstract</summary>
          <p className="small sch-abstract">{p.abstract}</p>
        </details>
      )}
      <div className="card-actions">
        <button className="btn btn-small btn-primary" onClick={() => onCite(have ?? addReference(p.csl, p.notice).ref)}>
          {have ? "Cite" : "Add & cite"}
        </button>
        {have ? (
          <span className="muted small">In your references</span>
        ) : (
          <button className="btn btn-small" onClick={() => addReference(p.csl, p.notice)}>
            Add
          </button>
        )}
        <span className="grow" />
        <span className="muted small">{p.via.join(", ")}</span>
      </div>
    </div>
  );
}

function ZoteroPicker({ close }: { close: (v: unknown) => void }) {
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ZoteroItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Record<string, ZoteroItem>>({});
  const [attempt, setAttempt] = useState(0);
  const refs = useStore(app, (s) => s.meta.references);
  useEffect(() => {
    const ctl = new AbortController();
    const t = setTimeout(
      async () => {
        setLoading(true);
        try {
          const found = await scholarApi.zotero(q, ctl.signal);
          setItems(found);
          setError("");
        } catch (err) {
          if (ctl.signal.aborted) return;
          setError((err as Error).message);
        }
        setLoading(false);
      },
      q ? 300 : 0,
    );
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, attempt]);
  const chosen = Object.values(picked);
  return (
    <div className="modal-body">
      <input className="input" autoFocus placeholder="Search your Zotero library by title, author or year…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="ref-list sch-zotero">
        {error && (
          <div className="error-box">
            {error}
            <button className="btn btn-small" onClick={() => setAttempt(attempt + 1)}>
              Try again
            </button>
          </div>
        )}
        {loading && !items.length && !error && (
          <div className="working">
            <Spinner /> Asking Zotero…
          </div>
        )}
        {!loading && !error && !items.length && <p className="muted">Nothing found.</p>}
        {!error &&
          items.map((z) => {
            const id = `${z.library}/${z.key}`;
            const have = refs.some((r) => sameWork(referenceToCsl(r), z.item));
            return (
              <label key={id} className="sch-zotero-item">
                <input
                  type="checkbox"
                  checked={have || !!picked[id]}
                  disabled={have}
                  onChange={(e) => {
                    const on = e.target.checked;
                    setPicked(({ [id]: _, ...rest }) => (on ? { ...rest, [id]: z } : rest));
                  }}
                />
                <span>
                  {plainText(z.item.title)}
                  <span className="muted small sch-block">
                    {[shortAuthors(z.item.author), yearOf(z.item), plainText(z.item["container-title"]), z.library !== "My library" ? z.library : "", have ? "in your references" : ""].filter(Boolean).join(" · ")}
                  </span>
                </span>
              </label>
            );
          })}
      </div>
      <div className="modal-actions">
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" disabled={!chosen.length} onClick={() => close(chosen.map((z) => addReference(z.item)))}>
          {chosen.length > 1 ? `Add ${counted(chosen.length, "reference")}` : "Add reference"}
        </button>
      </div>
    </div>
  );
}
