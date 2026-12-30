import { capital, counted, inWords, times } from "../../shared/counts";
import { Library } from "./Library";
import type { Editor } from "@tiptap/core";
import { useEffect, useMemo, useState } from "react";
import { dateText, escapeUrl, nameLine, namesOf, parseDate, parseName, plainText, sameWork, shortAuthors, yearOf, type CslItem, type WorkNotice } from "../../shared/csl";
import { cite } from "../lib/amanuensis";
import { app, editorRef, toast } from "../lib/app";
import { checkCitations } from "../lib/citationCheck";
import { removeCitations, usage, type Place, type Usage } from "../lib/citations";
import type { Reference } from "../lib/doc";
import { referenceToCsl } from "../lib/reference";
import { bibtexFor, deleteReference, insertCitation, notices, restoreReference, updateReference } from "../lib/references";
import { useStore } from "../lib/store";
import { AddReference, NoticeBadge } from "./AddReference";
import { SourceRow } from "./cards";
import { Icon, openDialog } from "./common";

/** Where each reference is cited, kept current as the author writes. */
function useUsage(refs: Reference[]): Usage {
  const [u, setU] = useState<Usage>({ places: [], cited: new Set(), missing: [] });
  useEffect(() => {
    let editor: Editor | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => editorRef.current && setU(usage(editorRef.current, refs.map((r) => r.id)));
    const soon = ({ transaction }: { transaction: { docChanged: boolean } }) => {
      if (!transaction.docChanged) return;
      clearTimeout(timer);
      timer = setTimeout(update, 400);
    };
    const attach = () => {
      if (editor || !editorRef.current) return;
      editor = editorRef.current;
      editor.on("transaction", soon);
      update();
    };
    attach();
    // The editor is created after the first render.
    const wait = setInterval(() => (attach(), editor && clearInterval(wait)), 200);
    return () => {
      clearInterval(wait);
      clearTimeout(timer);
      editor?.off("transaction", soon);
    };
  }, [refs]);
  return u;
}

function goTo(p: Place) {
  const editor = editorRef.current;
  if (!editor || p.pos + p.size > editor.state.doc.content.size) return;
  editor.chain().focus().setTextSelection(p.pos + p.size).run();
  const dom = editor.view.nodeDOM(p.pos) as HTMLElement | null;
  dom?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  dom?.classList?.add("sch-flash");
  setTimeout(() => dom?.classList?.remove("sch-flash"), 1600);
}


export function SourcesTab() {
  const refs = useStore(app, (s) => s.meta.references);
  const seen = useStore(app, (s) => s.seen);
  const docId = useStore(app, (s) => s.docId);
  const known = useStore(notices, (s) => s);
  const u = useUsage(refs);
  const [only, setOnly] = useState(false);
  const [removed, setRemoved] = useState<{ ref: Reference; index: number; cites: number; shared: number } | null>(null);
  useEffect(() => setRemoved(null), [docId]);

  const uncited = refs.filter((r) => !u.cited.has(r.id));
  const order = useMemo(() => new Map([...new Set(u.places.flatMap((p) => p.keys))].map((k, i) => [k, i])), [u]);
  const filtered = only && uncited.length > 0;
  // In the order they're first cited, like the numbers in the text; uncited ones last.
  const shown = [...(filtered ? uncited : refs)].sort((a, b) => (order.get(a.id) ?? 1e6) - (order.get(b.id) ?? 1e6));
  const unused = useMemo(() => {
    const have = refs.map(referenceToCsl);
    return seen.filter((s) => !s.url.startsWith("library:") && !have.some((r) => sameWork(r, { title: s.title, URL: s.url })));
  }, [seen, refs]);

  const remove = async (r: Reference) => {
    const cites = u.places.filter((p) => p.keys.includes(r.id)).length;
    let also = false;
    if (cites || u.cited.has(r.id)) {
      const answer = await openDialog<"ref" | "both">({
        title: "Remove reference",
        wide: true,
        body: (close) => (
          <div className="modal-body">
            <p>
              “{r.title}” is cited {cites ? `${times(cites)} in the text` : "inside a footnote or caption"}. If you remove only the reference, {cites > 1 ? "those citations" : "that citation"} will show as missing.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => close(null)}>
                Cancel
              </button>
              <button className="btn" onClick={() => close("ref")}>
                Remove reference only
              </button>
              {cites > 0 && (
                <button className="btn btn-danger" onClick={() => close("both")}>
                  Remove reference and citations
                </button>
              )}
            </div>
          </div>
        ),
      });
      if (!answer) return;
      also = answer === "both";
    }
    const index = refs.findIndex((x) => x.id === r.id);
    const gone = also && editorRef.current ? removeCitations(editorRef.current, r.id) : { removed: 0, shared: 0 };
    deleteReference(r.id);
    setRemoved({ ref: r, index, cites: gone.removed, shared: gone.shared });
  };

  const exportBib = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`${bibtexFor(refs)}\n`], { type: "application/x-bibtex" }));
    a.download = `${docId ?? "references"}.bib`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="sources-tab">
      <Library />
      <div className="small-head sch-head">
        References{refs.length > 0 && ` · ${refs.length}`}
        <span className="grow" />
        {uncited.length > 0 && refs.length > 1 && (
          <button className={`chip ${filtered ? "on" : ""}`} aria-pressed={filtered} onClick={() => setOnly(!only)}>
            {capital(inWords(uncited.length))} not cited
          </button>
        )}
      </div>
      <AddReference onCite={(r) => insertCitation(r.id)} />

      {u.missing.length > 0 && (
        <div className="error-box sch-missing">
          <span>{u.missing.length === 1 ? "This citation has" : "These citations have"} no reference:</span>
          {u.missing.map((k) => {
            const p = u.places.find((x) => x.keys.includes(k));
            return (
              <button key={k} className="link-btn" disabled={!p} title={p ? "Go to it in the text" : "Inside a footnote or caption"} onClick={() => p && goTo(p)}>
                @{k}
              </button>
            );
          })}
        </div>
      )}
      {refs.length > 0 && (
        <div className="row sch-tools">
          <button className="btn btn-small" onClick={() => void checkCitations()} title="Compare each sentence that cites a source with what the source says">
            <Icon name="check" size={13} /> Check citations
          </button>
          <button className="btn btn-small" onClick={exportBib}>
            <Icon name="download" size={13} /> Export .bib
          </button>
        </div>
      )}
      {removed && (
        <div className="sch-undo small">
          <span className="grow">
            Removed @{removed.ref.id}
            {removed.cites > 0 && ` and ${removed.cites === 1 ? "its citation" : `its ${counted(removed.cites, "citation")}`} (⌘Z in the text brings ${removed.cites === 1 ? "it" : "them"} back)`}.
            {removed.shared > 0 && ` It's still named in ${removed.shared === 1 ? "a citation" : counted(removed.shared, "citation")} with other sources.`}
          </span>
          <button className="btn btn-small" onClick={() => (restoreReference(removed.ref, removed.index), setRemoved(null))}>
            Undo
          </button>
          <button className="icon-btn subtle" aria-label="Dismiss" onClick={() => setRemoved(null)}>
            <Icon name="x" size={13} />
          </button>
        </div>
      )}
      {refs.length === 0 && <p className="muted pad">None yet. Paste a DOI, link or BibTeX entry above, or type a topic to find papers. References are saved in the document, and Pandoc can format them in any citation style.</p>}
      <div>
        {shown.map((r) => (
          <RefCard key={r.id} r={r} places={u.places.filter((p) => p.keys.includes(r.id))} cited={u.cited.has(r.id)} notice={known.docId === docId ? known.byKey[r.id] : undefined} onRemove={() => void remove(r)} />
        ))}
      </div>

      {unused.length > 0 && (
        <>
          <div className="small-head">Found while researching</div>
          {unused.map((s) => (
            <SourceRow key={s.url} source={s} onCite={() => cite(s)} />
          ))}
        </>
      )}
    </div>
  );
}

function RefCard({ r, places, cited, notice, onRemove }: { r: Reference; places: Place[]; cited: boolean; notice?: WorkNotice; onRemove: () => void }) {
  const csl = r.csl ?? referenceToCsl(r);
  const volume = plainText(csl.volume);
  const locus = [volume && `${volume}${csl.issue ? `(${plainText(csl.issue)})` : ""}`, plainText(csl.page)].filter(Boolean).join(": ");
  const where = plainText(csl["container-title"]) || plainText(csl.publisher);
  const line = [shortAuthors(csl.author), yearOf(csl), [where, locus].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  const title = r.title || r.URL || "Untitled";
  return (
    <div className="sch-ref">
      <div className="sch-ref-title">
        {/^https?:/i.test(r.URL) ? (
          <a href={r.URL} target="_blank" rel="noopener noreferrer">
            {title}
          </a>
        ) : (
          title
        )}
      </div>
      {line && <div className="small sch-ref-line">{line}</div>}
      <div className="sch-ref-meta small muted">
        <span className="mono">@{r.id}</span>
        {!cited && <span className="tag">Not cited</span>}
        <NoticeBadge notice={notice} />
      </div>
      {places.length > 0 && (
        <details className="sch-places">
          <summary className="small">Cited {times(places.length)}</summary>
          {places.map((p, i) => (
            <button key={i} className="link-btn small" onClick={() => goTo(p)} title="Go to it in the text">
              {p.statement || "(no text around it)"}
            </button>
          ))}
        </details>
      )}
      <div className="sch-ref-actions">
        <button className="btn btn-small" onClick={() => insertCitation(r.id)} title="Cite at the cursor">
          Cite
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => void editReference(r)}>
          Edit
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => navigator.clipboard.writeText(bibtexFor([r])).then(() => toast("BibTeX copied"), () => toast("Couldn't copy"))}>
          Copy BibTeX
        </button>
        {places.length > 0 && (
          <button className="btn btn-small btn-ghost" onClick={() => void checkCitations(r.id)} title="Compare the sentences that cite this with what it says">
            Check
          </button>
        )}
        <span className="grow" />
        <button className="icon-btn subtle" onClick={onRemove} aria-label={`Remove ${r.id}`} title="Remove">
          <Icon name="trash" size={14} />
        </button>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ editing

const TYPES: [string, string][] = [
  ["article-journal", "Journal article"],
  ["paper-conference", "Conference paper"],
  ["article", "Preprint"],
  ["book", "Book"],
  ["chapter", "Book chapter"],
  ["report", "Report"],
  ["thesis", "Thesis"],
  ["standard", "Standard"],
  ["dataset", "Dataset"],
  ["software", "Software"],
  ["webpage", "Web page"],
  ["article-magazine", "Magazine article"],
  ["article-newspaper", "Newspaper article"],
  ["patent", "Patent"],
  ["document", "Other"],
];

const editReference = (r: Reference) => openDialog({ title: "Edit reference", wide: true, body: (close) => <RefForm r={r} close={close} /> });

const FIELDS: { k: string; label: (type: string) => string; only?: string[] }[] = [
  { k: "container-title", label: (t) => (t === "chapter" ? "Book" : t === "paper-conference" ? "Proceedings" : t === "webpage" ? "Website" : "Journal or publication") },
  { k: "volume", label: () => "Volume" },
  { k: "issue", label: () => "Issue" },
  { k: "page", label: () => "Pages" },
  { k: "publisher", label: (t) => (t === "thesis" ? "University" : t === "report" ? "Institution" : "Publisher") },
  { k: "edition", label: () => "Edition", only: ["book", "chapter", "standard"] },
  { k: "ISBN", label: () => "ISBN", only: ["book", "chapter"] },
  { k: "DOI", label: () => "DOI" },
  { k: "URL", label: () => "Link" },
  { k: "note", label: () => "Note" },
];

function RefForm({ r, close }: { r: Reference; close: (v: unknown) => void }) {
  const start = useMemo(() => {
    const c = referenceToCsl(r);
    const f: Record<string, string> = { id: r.id, type: String(c.type ?? "webpage"), title: String(c.title ?? ""), author: namesOf(c.author).map(nameLine).join("\n"), issued: dateText(c.issued), accessed: dateText(c.accessed) };
    for (const { k } of FIELDS) f[k] = c[k] === undefined ? "" : k === "URL" || k === "DOI" ? plainText(c[k]) : String(c[k]);
    return f;
  }, [r]);
  const [f, setF] = useState(start);
  const [error, setError] = useState("");
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    if (!f.title.trim()) return setError("Give it a title.");
    const out: CslItem = { ...referenceToCsl(r), id: f.id.trim() };
    // Only what was changed, so nothing the form can't show is lost or reworded.
    for (const [k, v] of Object.entries(f)) {
      if (k === "id" || v === start[k]) continue;
      const t = v.trim();
      if (!t) delete out[k];
      else if (k === "author") out.author = t.split("\n").filter((l) => l.trim()).map(parseName);
      else if (k === "issued" || k === "accessed") out[k] = parseDate(t) ?? { literal: t };
      else out[k] = k === "URL" ? escapeUrl(t) : t;
    }
    const problem = updateReference(r.id, out);
    if (problem) setError(problem);
    else close(true);
  };
  const types = TYPES.some(([t]) => t === f.type) ? TYPES : [...TYPES, [f.type, f.type] as [string, string]];
  return (
    <div className="modal-body sch-form">
      <label className="wide">
        <span className="field-label">Title</span>
        <textarea className="input" rows={2} value={f.title} onChange={set("title")} autoFocus />
      </label>
      <label className="wide">
        <span className="field-label">Authors, one per line: Family, Given (or an organisation in {"{braces}"})</span>
        <textarea className="input" rows={Math.min(6, Math.max(2, f.author.split("\n").length))} value={f.author} onChange={set("author")} />
      </label>
      <label>
        <span className="field-label">Type</span>
        <select className="input" value={f.type} onChange={set("type")}>
          {types.map(([t, label]) => (
            <option key={t} value={t}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="field-label">Date</span>
        <input className="input" value={f.issued} placeholder="2020, 2020-05 or 2020-05-27" onChange={set("issued")} />
      </label>
      {FIELDS.filter((x) => !x.only || x.only.includes(f.type) || start[x.k]).map(({ k, label }) => (
        <label key={k} className={k === "container-title" || k === "note" ? "wide" : ""}>
          <span className="field-label">{label(f.type)}</span>
          <input className="input" value={f[k]} onChange={set(k)} />
        </label>
      ))}
      <label>
        <span className="field-label">Accessed</span>
        <input className="input" value={f.accessed} placeholder="2026-01-31" onChange={set("accessed")} />
      </label>
      <label>
        <span className="field-label">Citation key</span>
        <input className="input mono" value={f.id} onChange={set("id")} />
      </label>
      {error && <div className="error-box wide">{error}</div>}
      <div className="modal-actions wide">
        <span className="muted small">Changing the key changes it in the text too.</span>
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={save}>
          Save
        </button>
      </div>
    </div>
  );
}
