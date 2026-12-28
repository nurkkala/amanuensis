// Amanuensis reads the document and proposes figures, each with a reason and a place.
import { useEffect, useRef, useState } from "react";
import { LANGUAGE_OF, type DocBlock, type SuggestedFigure } from "../../shared/studio";
import { app, editorRef } from "../lib/app";
import { docBlocks } from "../lib/studio/basis";
import { suggestFigures, usableSuggestions } from "../lib/studio/make";
import { newFigure, studio } from "../lib/studio/open";
import { DialogBox, Icon, Spinner } from "./common";

type Found = { figures: SuggestedFigure[]; blocks: DocBlock[]; places: Map<number, { from: number; to: number }> };

/** What was suggested last, so that drawing one figure doesn't lose the others. */
let last: { docId: string | null; figures: { figure: SuggestedFigure; text: string }[] } | null = null;

/** The suggestions not taken yet, for the parts of the document that still read the same. */
function remaining(blocks: DocBlock[]): SuggestedFigure[] {
  if (last?.docId !== app.get().docId) return [];
  return last.figures.flatMap(({ figure, text }) => {
    const now = blocks.find((b) => b.text === text);
    return now ? [{ ...figure, block: now.n }] : [];
  });
}

function placeName({ kind, text }: DocBlock) {
  const words = text.replace(/\s+/g, " ").trim();
  if (kind === "table" || kind === "number-table") return `the table of ${text.split("\n")[0].replace(/,/g, ", ")}`;
  return `“${words.length > 90 ? `${words.slice(0, 90)}…` : words}”`;
}

export function SuggestFigures() {
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState("");
  const [turn, setTurn] = useState(0);
  const close = () => studio.set({ suggesting: false });
  const editor = editorRef.current;
  const doc = useRef(editor?.state.doc);
  useEffect(() => {
    if (!editor) return;
    const ctl = new AbortController();
    setFound(null);
    setError("");
    doc.current = editor.state.doc;
    const { blocks, places } = docBlocks(editor.state.doc);
    const kept = turn ? [] : remaining(blocks);
    if (kept.length) return setFound({ figures: kept, blocks, places });
    if (!blocks.some((b) => b.kind !== "heading")) return setError("There's nothing in the document to draw from yet.");
    suggestFigures(blocks, ctl.signal).then(
      (all) => {
        if (ctl.signal.aborted) return;
        const figures = usableSuggestions(all, blocks);
        last = { docId: app.get().docId, figures: figures.map((figure) => ({ figure, text: blocks.find((b) => b.n === figure.block)!.text })) };
        setFound({ figures, blocks, places });
      },
      (err: Error) => !ctl.signal.aborted && setError(err.message),
    );
    return () => ctl.abort();
  }, [editor, turn]);

  const draw = (f: SuggestedFigure) => {
    const range = found!.places.get(f.block);
    // The places are the document's as it was read.
    if (!editor || !range || !doc.current?.eq(editor.state.doc)) return setError("The document has changed since it was read. Look again.");
    if (last) last.figures = last.figures.filter((l) => l.figure.shows !== f.shows);
    const chart = f.kind === "chart" || found!.blocks.find((b) => b.n === f.block)?.kind === "number-table";
    newFigure(editor, { language: LANGUAGE_OF[f.kind], description: f.shows, auto: true, ...(chart ? { table: range.from } : { range }) });
  };
  const show = (f: SuggestedFigure) => {
    const range = found!.places.get(f.block);
    if (!editor || !range) return;
    close();
    editor.chain().setTextSelection(Math.min(range.to - 1, editor.state.doc.content.size)).focus().scrollIntoView().run();
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <DialogBox className="modal modal-wide" aria-label="Suggested figures" onKeyDown={(e) => e.key === "Escape" && close()}>
        <div className="modal-head">
          <h2>Suggested figures</h2>
          <button className="icon-btn" onClick={close} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        <div className="modal-body">
          {error && <p className="error-box">{error}</p>}
          {!error && !found && (
            <p className="muted" role="status">
              <Spinner /> Reading the document…
            </p>
          )}
          {found && !found.figures.length && !error && <p className="muted">Nothing here needs a figure, as far as Amanuensis can see. To draw one anyway, type /figure where it should go.</p>}
          {found?.figures.map((f) => (
            <div key={`${f.block}:${f.kind}`} className="figure-idea">
              <div className="row">
                <span className="figure-kind">{f.kind[0].toUpperCase() + f.kind.slice(1)}</span>
                <strong className="grow">{f.shows}</strong>
              </div>
              <p>{f.reason}</p>
              <p className="muted small">After {placeName(found.blocks.find((b) => b.n === f.block)!)}</p>
              <div className="row">
                <button className="btn btn-small btn-primary" onClick={() => draw(f)}>
                  Draw it
                </button>
                <button className="btn btn-small" onClick={() => show(f)}>
                  Show the place
                </button>
              </div>
            </div>
          ))}
          <div className="modal-actions">
            <button className="btn" disabled={!found && !error} onClick={() => setTurn(turn + 1)}>
              Look again
            </button>
            <span className="grow" />
            <button className="btn" onClick={close}>
              Close
            </button>
          </div>
        </div>
      </DialogBox>
    </div>
  );
}
