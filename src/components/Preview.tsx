// The finished document, in place of the editor: the web page that Export would make.
import { useEffect, useRef, useState } from "react";
import { capital, counted } from "../../shared/counts";
import { PANDOC_MINIMUM, type ExportInfo, type ExportLook, type ExportOptions, type ExportWarning } from "../../shared/export";
import { app, editorRef } from "../lib/app";
import { exportApi, previewDocument, saveBeforeExport } from "../lib/export";
import { useStore } from "../lib/store";
import { Spinner } from "./common";
import { LOOKS, openExport } from "./ExportDialog";

const frame: { current: HTMLIFrameElement | null } = { current: null };

/** A heading's own words, without the buttons the editor puts beside them. */
const wordsIn = (h: Element) => {
  const copy = h.cloneNode(true) as Element;
  copy.querySelectorAll("button").forEach((b) => b.remove());
  return said(copy.textContent);
};

const said = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

/** The heading being read in the editor, and which of those with the same words it is. */
function headingInView(): { text: string; nth: number } | null {
  const dom = editorRef.current?.view.dom;
  const scroller = dom?.closest(".page-scroll");
  if (!dom || !scroller || scroller.scrollTop < 40) return null;
  const line = scroller.getBoundingClientRect().top + 120;
  const above = [...dom.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter((h) => h.getBoundingClientRect().top <= line).map(wordsIn);
  const text = above.at(-1);
  return text ? { text, nth: above.filter((t) => t === text).length - 1 } : null;
}

export function Preview({ docId }: { docId: string }) {
  const [info, setInfo] = useState<ExportInfo | null>(null);
  const [opts, setOpts] = useState<ExportOptions | null>(null);
  const [page, setPage] = useState<{ html: string; warnings: ExportWarning[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [turn, setTurn] = useState(0);
  const save = useStore(app, (s) => s.saveState);
  const start = useRef(headingInView());
  const scroll = useRef<number | null>(null);
  const chosen = useRef(false);
  const before = useRef(save);

  useEffect(() => {
    let gone = false;
    saveBeforeExport()
      .then(() => exportApi.info(docId))
      .then((i) => {
        if (gone) return;
        setInfo(i);
        if (!i.pandoc || i.pandoc.tooOld) throw new Error(`Preview needs Pandoc ${PANDOC_MINIMUM} or newer, a free converter. Get it from pandoc.org (on a Mac with Homebrew: brew install pandoc), then try again.`);
        setOpts(i.options);
      })
      .catch((err: Error) => !gone && (setError(err.message), setBusy(false)));
    return () => void (gone = true);
  }, [docId]);

  // The title or the file may change while this is open.
  useEffect(() => {
    if (save === "saved" && before.current !== "saved" && page) setTurn((t) => t + 1);
    before.current = save;
  }, [save, page]);

  useEffect(() => {
    if (!opts) return;
    let gone = false;
    setBusy(true);
    setError("");
    previewDocument(docId, opts, chosen.current)
      .then((p) => {
        if (gone) return;
        scroll.current = frame.current?.contentWindow?.scrollY ?? null;
        setPage(p);
      })
      .catch((err: Error) => !gone && setError(err.message))
      .finally(() => !gone && setBusy(false));
    return () => void (gone = true);
  }, [docId, opts, turn]);

  const set = (patch: Partial<ExportOptions>) => {
    chosen.current = true;
    setOpts({ ...opts!, ...patch });
  };

  /** The page has no scripts, so what needs one is done from here. */
  const loaded = () => {
    const doc = frame.current?.contentDocument;
    if (!doc) return;
    if (scroll.current !== null) frame.current!.contentWindow!.scrollTo(0, scroll.current);
    else if (start.current) {
      const { text, nth } = start.current;
      // Numbered sections have their number in front.
      const same = [...doc.querySelectorAll("main h1:not(.title), main h2:not(#toc-title), main h3, main h4, main h5, main h6")].filter((h) => said(h.textContent).endsWith(text));
      (same[nth] ?? same[0])?.scrollIntoView();
    }
    doc.addEventListener("click", (e) => {
      const href = (e.target as Element | null)?.closest?.("a[href]")?.getAttribute("href") ?? "";
      if (!href) return;
      e.preventDefault();
      if (href.startsWith("#")) doc.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView({ behavior: "smooth" });
      else if (/^(https?|mailto):/i.test(href)) window.open(href, "_blank", "noopener,noreferrer");
    });
    doc.addEventListener("keydown", (e) => {
      // Shortcuts still work after a click in the page.
      if (e.metaKey || e.ctrlKey) {
        const again = new KeyboardEvent("keydown", { key: e.key, code: e.code, metaKey: e.metaKey, ctrlKey: e.ctrlKey, altKey: e.altKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true });
        if (!window.dispatchEvent(again)) e.preventDefault();
      }
    });
  };

  const n = page?.warnings.length ?? 0;
  return (
    <div className="preview" role="tabpanel" aria-label="Preview" aria-busy={busy}>
      <div className="preview-bar">
        {opts && info && (
          <>
            <label>
              Look
              <select className="input input-small" value={opts.look} onChange={(e) => set({ look: e.target.value as ExportLook })}>
                {LOOKS.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            {info.document.citations && (
              <label>
                Citation style
                <select className="input input-small" value={info.styles.some((s) => s.id === opts.style) ? opts.style : "apa"} onChange={(e) => set({ style: e.target.value })}>
                  {info.styles.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        )}
        {busy && <Spinner />}
        <span className="grow" />
        <button className="btn btn-small" onClick={() => frame.current?.contentWindow?.print()} disabled={!page}>
          Print…
        </button>
        <button className="btn btn-small" onClick={() => void openExport(docId)}>
          Export…
        </button>
      </div>
      {n > 0 && (
        <details className="preview-notes">
          <summary>{capital(counted(n, "thing"))} to check</summary>
          <ul>
            {page!.warnings.map((w, i) => (
              <li key={i}>{w.message}</li>
            ))}
          </ul>
        </details>
      )}
      {error && <div className="error-box">{error}</div>}
      {page && !error && (
        // No allow-scripts: nothing in a document can run here.
        <iframe ref={(el) => void (frame.current = el)} title="The finished document" sandbox="allow-same-origin allow-modals" srcDoc={page.html} onLoad={loaded} />
      )}
    </div>
  );
}
