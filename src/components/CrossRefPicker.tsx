import type { Editor } from "@tiptap/core";
import { useEffect, useRef, useState } from "react";
import { crossRefIndex, insertReference } from "../editor/crossrefs";
import { toast } from "../lib/app";
import { captionHtml } from "../lib/caption";
import { KIND_NAME, targetName, type Target } from "../lib/crossref";
import { MathPreview, openDialog } from "./common";

/** Choose a figure, table, equation, listing or section, and refer to it at the cursor. */
export async function pickCrossRef(editor: Editor, at = editor.state.selection.to) {
  const { targets } = crossRefIndex(editor.state);
  const chosen = await openDialog<Target>({ title: "Refer to a figure, table, equation or section", wide: true, body: (close) => <CrossRefPicker targets={targets.filter(offered)} close={close} /> });
  if (!chosen) return;
  // The document may have changed under the dialog (another tab, a background edit).
  const now = crossRefIndex(editor.state).targets.find((t) => t.pos === chosen.pos && t.kind === chosen.kind);
  if (!now || !insertReference(editor, now, Math.min(at, editor.state.doc.content.size))) toast("A reference can't go there. Put the cursor in some text first.");
  editor.commands.focus();
}

/** Things inside raw Markdown can be referred to only once they have a label. */
const offered = (t: Target) => t.id !== null || !["rawBlock", "inlineMath", "inlineImage"].includes(t.node);

const ORDER = ["fig", "tbl", "eq", "lst", "sec"];

function CrossRefPicker({ targets, close }: { targets: Target[]; close: (v: unknown) => void }) {
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = targets
    .filter((t) => words.every((w) => `${targetName(t)} ${t.title} ${t.id ?? ""}`.toLowerCase().replace(/\u00a0/g, " ").includes(w)))
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const at = Math.min(index, shown.length - 1);
  useEffect(() => {
    list.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }, [at]);
  return (
    <div className="modal-body">
      <input
        className="input"
        autoFocus
        value={q}
        placeholder="Search by number, words or label"
        aria-label="Search"
        onChange={(e) => (setQ(e.target.value), setIndex(0))}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") setIndex(Math.min(at + 1, shown.length - 1));
          else if (e.key === "ArrowUp") setIndex(Math.max(at - 1, 0));
          else if (e.key === "Enter" && shown[at]) close(shown[at]);
          else return;
          e.preventDefault();
        }}
      />
      <div className="ref-list xref-list" ref={list}>
        {shown.map((t, i) => (
          <div key={`${t.kind}:${t.pos}`}>
            {t.kind !== shown[i - 1]?.kind && <div className="xref-group">{KIND_NAME[t.kind][1]}</div>}
            <button className={`ref-item ${i === at ? "on" : ""}`} onClick={() => close(t)}>
              <span className="xref-name">{t.kind === "sec" && t.number === null ? "Section" : targetName(t)}</span>
              <span className="xref-title">
                {t.kind === "eq" ? <MathPreview latex={t.title} display={false} /> : t.title ? <span dangerouslySetInnerHTML={{ __html: captionHtml(t.title) }} /> : <span className="muted">No caption yet</span>}
              </span>
              <span className="muted small">{t.id ?? (t.kind === "sec" ? "" : "gets a label")}</span>
            </button>
          </div>
        ))}
        {!targets.length && <p className="muted">There's nothing to refer to yet. Add a figure, table, equation or heading first.</p>}
        {targets.length > 0 && !shown.length && <p className="muted">Nothing matches.</p>}
      </div>
    </div>
  );
}
