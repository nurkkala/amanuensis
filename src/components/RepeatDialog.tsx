import type { CheckFinding, Place } from "../../shared/checks";
import { figureLanguage } from "../../shared/figures";
import { selectionMarkdown } from "../lib/amanuensis";
import { app, editorRef } from "../lib/app";
import { applyFix } from "../lib/checkup";
import { Markdown, openDialog } from "./common";
import { Figure } from "./FigureDialogs";

type Piece = { text: string } | { language: string; source: string; caption: string };

/** A copy as runs of text with its figures between them. */
function piecesOf(p: Place): Piece[] {
  const editor = editorRef.current!;
  const pieces: Piece[] = [];
  let start = p.from;
  const text = (to: number) => to > start && pieces.push({ text: selectionMarkdown(editor, start, to).replace(/<!--[\s\S]*?-->/g, "") });
  editor.state.doc.nodesBetween(p.from, p.to, (node, pos, parent) => {
    if (parent !== editor.state.doc) return false;
    const language = node.type.name === "codeBlock" ? figureLanguage([String(node.attrs.language ?? "")]) : null;
    if (language) {
      text(pos);
      pieces.push({ language, source: node.textContent, caption: String(node.attrs.caption ?? "") });
      start = pos + node.nodeSize;
    }
    return false;
  });
  text(p.to);
  return pieces;
}

/** The copies of a repeated passage side by side, to choose the one to keep. */
export function compareCopies(f: CheckFinding) {
  if (!editorRef.current) return;
  const copies = f.places.map(piecesOf);
  void openDialog({
    title: f.title,
    wide: true,
    body: (close) => (
      <div className="modal-body">
        <p className="muted small">{f.fixes.length ? "Keeping one removes the others. ⌘Z brings them back." : "One of these has sections of its own under it, so remove what you don't want by hand."}</p>
        <div className="copies">
          {copies.map((pieces, i) => (
            <div key={i} className="copy">
              <div className="row">
                <strong className="grow">Copy {i + 1}</strong>
                {f.fixes[i] && (
                  <button className="btn btn-small btn-primary" onClick={() => (close(null), applyFix(f.key, f.fixes[i].label))}>
                    Keep this one
                  </button>
                )}
              </div>
              {pieces.map((x, n) => ("text" in x ? <Markdown own key={n} text={x.text} /> : <Figure key={n} {...x} theme={app.get().theme} />))}
            </div>
          ))}
        </div>
      </div>
    ),
  });
}
