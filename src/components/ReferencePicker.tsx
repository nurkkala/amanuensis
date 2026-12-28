import { useState } from "react";
import { identifyAll, shortAuthors } from "../../shared/csl";
import { app } from "../lib/app";
import type { Reference } from "../lib/doc";
import { useStore } from "../lib/store";
import { AddReference } from "./AddReference";
import { openDialog } from "./common";

/** Choose a reference to cite, or add one. Resolves with the reference, null, or "crossref" to refer to a figure instead. */
export function pickReference() {
  return openDialog<Reference | "crossref">({ title: "Cite a reference", wide: true, body: (close) => <ReferencePicker close={close} /> });
}

function ReferencePicker({ close }: { close: (v: unknown) => void }) {
  const refs = useStore(app, (s) => s.meta.references);
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = refs.filter((r) => {
    const all = `${r.title} ${r.id} ${r.URL} ${r.author} ${r.issued}`.toLowerCase();
    return words.every((w) => all.includes(w));
  });
  return (
    <div className="modal-body">
      <AddReference autoFocus onQuery={setQ} onCite={close}>
        <div className="ref-list">
          {shown.map((r) => (
            <button key={r.id} className="ref-item" onClick={() => close(r)}>
              <span className="ref-key">@{r.id}</span>
              <span>
                {r.title}
                <span className="muted small sch-block">{[shortAuthors(r.csl?.author ?? r.author), r.issued.slice(0, 4)].filter(Boolean).join(", ")}</span>
              </span>
            </button>
          ))}
          {refs.length === 0 && <p className="muted">No references yet. Paste a DOI, link or BibTeX entry above, or type a topic to find papers.</p>}
          {refs.length > 0 && shown.length === 0 && <p className="muted">None of your references match. Press Enter to {identifyAll(q) ? "add it" : "look for papers"}.</p>}
        </div>
      </AddReference>
      <button className="btn btn-ghost btn-small xref-instead" onClick={() => close("crossref")}>
        Refer to a figure, table, equation or section instead…
      </button>
    </div>
  );
}
