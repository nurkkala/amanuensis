import { capital, counted } from "../../shared/counts";
import { levelName, outcomesLevel } from "../../shared/curriculum";
import { useEffect, useRef, useState } from "react";
import type { ExportFormat, ExportInfo, ExportLook, ExportOptions, ExportResult } from "../../shared/export";
import { app } from "../lib/app";
import { downloadExport, exportApi, exportDocument, saveBeforeExport } from "../lib/export";
import { Icon, openDialog, Spinner } from "./common";

const FORMATS: { id: ExportFormat; name: string; blurb: string }[] = [
  { id: "docx", name: "Word", blurb: "To edit or submit" },
  { id: "pdf", name: "PDF", blurb: "To print or send" },
  { id: "html", name: "Web page", blurb: "One HTML file" },
  { id: "latex", name: "LaTeX", blurb: "Source, with images" },
  { id: "text", name: "Plain text", blurb: "Words only" },
  { id: "markdown", name: "Markdown", blurb: "The document itself" },
];

export const LOOKS: { id: ExportLook; name: string; blurb: string }[] = [
  { id: "clean", name: "Clean report", blurb: "Clear headings and ruled tables." },
  { id: "manuscript", name: "Academic manuscript", blurb: "Times, 12 pt, widely spaced, for review or submission." },
  { id: "handout", name: "Training handout", blurb: "Friendly sans serif, with colored headings and tables." },
];

export function openExport(docId: string) {
  return openDialog<void>({ title: "Export", wide: true, body: (close) => <ExportBody docId={docId} close={() => close(null)} /> });
}

const size = (bytes: number) => (bytes < 1e6 ? `${Math.max(1, Math.round(bytes / 1000))} KB` : `${(bytes / 1e6).toFixed(1)} MB`);

function ExportBody({ docId, close }: { docId: string; close: () => void }) {
  const [info, setInfo] = useState<ExportInfo | null>(null);
  const [opts, setOpts] = useState<ExportOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ExportResult | null>(null);
  const outcome = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // Save first, so that what the dialog says about the document is current.
    saveBeforeExport()
      .then(() => exportApi.info(docId))
      .then((i) => {
        setInfo(i);
        setOpts(i.options);
      })
      .catch((err: Error) => setError(err.message));
  }, [docId]);

  useEffect(() => {
    if (result || error) outcome.current?.scrollIntoView({ block: "nearest" });
  }, [result, error]);

  if (!info || !opts) return <div className="modal-body export-body">{error ? <p className="export-error">{error}</p> : <Spinner />}</div>;

  const set = (patch: Partial<ExportOptions>) => {
    setOpts({ ...opts, ...patch });
    setResult(null);
    setError("");
  };
  const { format } = opts;
  const styled = format === "docx" || format === "pdf" || format === "html" || format === "latex";
  const converted = format !== "markdown";
  const noPandoc = converted && (!info.pandoc || info.pandoc.tooOld);
  const noEngine = format === "pdf" && info.engines.length === 0;
  const engine = info.engines.find((e) => e.id === opts.engine) ?? info.engines[0];
  const ownTemplate = format === "docx" && info.templates.some((t) => t.id === opts.template);
  const ownStyle = info.styles.find((s) => s.id === opts.style)?.own;

  const run = async (options = opts) => {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      setResult(await exportDocument(docId, options, options === opts));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const add = async (kind: "styles" | "templates", file: File) => {
    try {
      const item = await exportApi.add(kind, file);
      setInfo({ ...info, [kind]: [...info[kind].filter((x) => x.id !== item.id), item] });
      set(kind === "styles" ? { style: item.id } : { template: item.id });
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const remove = async (kind: "styles" | "templates", id: string) => {
    try {
      await exportApi.remove(kind, id);
      setInfo({ ...info, [kind]: info[kind].filter((x) => x.id !== id) });
      set(kind === "styles" ? { style: "apa" } : { template: "" });
    } catch (err) {
      setError((err as Error).message);
    }
  };

  return (
    <form
      className="export-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!noPandoc && !noEngine) void run();
      }}
    >
      <div className="modal-body export-body">
        <div className="export-formats" role="radiogroup" aria-label="Format">
          {FORMATS.map((f) => (
            <button key={f.id} type="button" role="radio" aria-checked={format === f.id} className={`mode-card ${format === f.id ? "on" : ""}`} onClick={() => set({ format: f.id })}>
              <span className="mode-name">{f.name}</span>
              <span className="muted small">{f.blurb}</span>
            </button>
          ))}
        </div>

        {noPandoc && (
          <p className="export-notice">
            {info.pandoc ? `This needs Pandoc 3 or newer, and version ${info.pandoc.version} is installed.` : "This needs Pandoc, a free converter that isn't installed yet."} Get it from{" "}
            <a href="https://pandoc.org/installing.html" target="_blank" rel="noopener noreferrer">
              pandoc.org
            </a>{" "}
            (on a Mac with Homebrew: <code>brew install pandoc</code>), then open this dialog again. Markdown works without it.
          </p>
        )}
        {noEngine && !noPandoc && (
          <p className="export-notice">Making a PDF needs one of these installed: Google Chrome, Microsoft Edge, Typst, or a LaTeX system such as Tectonic. Or export to Word, and save as PDF from there.</p>
        )}

        {styled && (
          <section>
            <span className="field-label">Look</span>
            {!ownTemplate && (
              <>
                <div className="segmented" role="radiogroup" aria-label="Look">
                  {LOOKS.map((l) => (
                    <button key={l.id} type="button" role="radio" aria-checked={opts.look === l.id} className={opts.look === l.id ? "on" : ""} onClick={() => set({ look: l.id })}>
                      {l.name}
                    </button>
                  ))}
                </div>
                <p className="muted small export-hint">{LOOKS.find((l) => l.id === opts.look)?.blurb}</p>
              </>
            )}
            {format === "docx" && (
              <div className="export-line">
                {info.templates.length > 0 && (
                  <select className="input" aria-label="Word template" value={ownTemplate ? opts.template : ""} onChange={(e) => set({ template: e.target.value })}>
                    <option value="">Use the look above</option>
                    {info.templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        Your template: {t.name}
                      </option>
                    ))}
                  </select>
                )}
                <FileButton label="Use your own Word template…" accept=".docx" onFile={(f) => void add("templates", f)} />
                {ownTemplate && (
                  <button type="button" className="btn btn-ghost btn-small" onClick={() => void remove("templates", opts.template)}>
                    Remove
                  </button>
                )}
              </div>
            )}
          </section>
        )}

        {converted && info.document.citations && (
          <section>
            <label className="field-label" htmlFor="export-style">
              Citation style
            </label>
            <div className="export-line">
              <select id="export-style" className="input" value={info.styles.some((s) => s.id === opts.style) ? opts.style : "apa"} onChange={(e) => set({ style: e.target.value })}>
                {info.styles.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.own ? " (yours)" : ""}
                  </option>
                ))}
              </select>
              <FileButton label="Add a style…" accept=".csl" onFile={(f) => void add("styles", f)} title="A .csl file, such as one from zotero.org/styles" />
              {ownStyle && (
                <button type="button" className="btn btn-ghost btn-small" onClick={() => void remove("styles", opts.style)}>
                  Remove
                </button>
              )}
            </div>
          </section>
        )}

        {converted && (
          <section>
            <label className="toggle">
              <input type="checkbox" checked={opts.titleBlock} onChange={(e) => set({ titleBlock: e.target.checked })} />
              Title at the top
            </label>
            {opts.titleBlock && (
              <div className="export-pair">
                <label>
                  <span className="field-label">Author</span>
                  <input className="input" value={opts.author} placeholder="None. Separate several with ;" onChange={(e) => set({ author: e.target.value })} />
                </label>
                <label>
                  <span className="field-label">Date</span>
                  <span className="export-date">
                    <input className="input" value={opts.date} placeholder="None" onChange={(e) => set({ date: e.target.value })} />
                    <button type="button" className="btn btn-small" onClick={() => set({ date: new Date().toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" }) })}>
                      Today
                    </button>
                  </span>
                </label>
              </div>
            )}
          </section>
        )}

        <section className="export-toggles">
          {converted && (
            <>
              <label className="toggle">
                <input type="checkbox" checked={opts.toc} onChange={(e) => set({ toc: e.target.checked })} />
                Table of contents
              </label>
              {!info.document.curriculum && (
                <label className="toggle">
                  <input type="checkbox" checked={opts.numbered} onChange={(e) => set({ numbered: e.target.checked })} />
                  Numbered sections
                </label>
              )}
            </>
          )}
          {info.document.curriculum && (
            <label className="toggle" title={`Such as “${levelName(outcomesLevel())} 1.2: ” in front of each heading`}>
              <input type="checkbox" checked={opts.partNames} onChange={(e) => set({ partNames: e.target.checked })} />
              Names and numbers of parts
            </label>
          )}
          <label className="toggle" title="The hidden notes on what each section is for">
            <input type="checkbox" checked={opts.notes} onChange={(e) => set({ notes: e.target.checked })} />
            Include purpose notes{info.document.sectionNotes > 0 ? ` (${info.document.sectionNotes})` : ""}
          </label>
          {styled && info.document.remoteImageHosts.length > 0 && (
            <label className="toggle" title={`From ${info.document.remoteImageHosts.join(", ")}. Otherwise they're shown as links.`}>
              <input type="checkbox" checked={opts.remoteImages} onChange={(e) => set({ remoteImages: e.target.checked })} />
              Download images from the web ({info.document.remoteImageHosts.slice(0, 2).join(", ")}
              {info.document.remoteImageHosts.length > 2 ? "…" : ""})
            </label>
          )}
        </section>

        {(format === "pdf" || format === "latex" || (format === "docx" && !ownTemplate)) && (
          <section className="export-pair">
            <label>
              <span className="field-label">Paper</span>
              <select className="input" value={opts.paper} onChange={(e) => set({ paper: e.target.value as ExportOptions["paper"] })}>
                <option value="letter">US Letter</option>
                <option value="a4">A4</option>
              </select>
            </label>
            {format === "pdf" && engine && (
              <label>
                <span className="field-label">PDF made by</span>
                {info.engines.length > 1 ? (
                  <select className="input" value={engine.id} onChange={(e) => set({ engine: e.target.value as ExportOptions["engine"] })}>
                    {info.engines.map((e) => (
                      <option key={e.id} value={e.id}>
                        {e.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="export-engine">{engine.label}, on this computer</span>
                )}
              </label>
            )}
          </section>
        )}
        {format === "docx" && opts.toc && <p className="muted small export-hint">Word fills in the table of contents when you open the file: choose Yes when it offers to update the fields.</p>}

        <div ref={outcome} aria-live="polite">
          {error && <p className="export-error">{error}</p>}
          {result && <Outcome result={result} />}
        </div>
      </div>
      <div className="modal-actions modal-foot">
        <button type="button" className="btn btn-ghost export-md" disabled={busy} onClick={() => void run({ ...opts, format: "markdown" })} hidden={format === "markdown"}>
          Download Markdown
        </button>
        <button type="button" className="btn" onClick={close}>
          {result ? "Done" : "Cancel"}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy || noPandoc || noEngine}>
          {busy ? <Spinner /> : <Icon name="download" size={14} />} {busy ? "Exporting…" : result ? "Export again" : `Export ${FORMATS.find((f) => f.id === format)!.name}`}
        </button>
      </div>
    </form>
  );
}

function Outcome({ result }: { result: ExportResult }) {
  const n = result.warnings.length;
  return (
    <div className="export-result">
      <p>
        <Icon name="check" size={14} />
        <span>
          <strong>{result.name}</strong> <span className="muted">({size(result.size)})</span> is in your downloads.
        </span>
        <button type="button" className="btn btn-ghost btn-small" onClick={() => downloadExport(result)}>
          Download again
        </button>
      </p>
      {n > 0 && (
        <>
          <p className="export-check">
            {capital(counted(n, "thing"))} to check:
          </p>
          <ul className="export-warnings">
            {result.warnings.map((w, i) => (
              <li key={i}>
                {w.message}
                {w.detail && <code>{w.detail}</code>}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function FileButton({ label, accept, title, onFile }: { label: string; accept: string; title?: string; onFile: (f: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className="btn btn-small" title={title} onClick={() => input.current?.click()}>
        {label}
      </button>
      <input
        ref={input}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) onFile(file);
        }}
      />
    </>
  );
}

/** The top bar's button. */
export function ExportButton() {
  return (
    <button
      className="icon-btn"
      title="Export to Word, PDF and more"
      onClick={() => {
        const { docId } = app.get();
        if (docId) void openExport(docId);
      }}
    >
      <Icon name="export" />
    </button>
  );
}
