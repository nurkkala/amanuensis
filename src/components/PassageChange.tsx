// A passage from the chat that rewrites part of the document: replaces what it rewrites, wherever that is.
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Fragment, Node as PMNode } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { useEffect, useMemo, useRef, useState } from "react";
import { counted } from "../../shared/counts";
import { insertAfter, selectionMarkdown } from "../lib/amanuensis";
import { editorRef, toast } from "../lib/app";
import { withLibraryCitations } from "../lib/library";
import { describe, placePassage, type Change, type Placement } from "../lib/passage";
import { comparable, DETAIL_NAME, dropped } from "../lib/rewrite";
import { keepBefore } from "../lib/saving";
import { Markdown, openDialog } from "./common";
import { DiffView } from "./DiffView";

export function read(editor: Editor, text: string): PMNode | null {
  try {
    const json = editor.markdown?.parse(withLibraryCitations(text));
    return json ? PMNode.fromJSON(editor.schema, json) : null;
  } catch {
    return null; // it can still be inserted as it is
  }
}

/** Where the passage belongs, kept up to date as the author writes. */
function usePlacement(text: string, streaming: boolean): Placement | null {
  const editor = editorRef.current;
  const [doc, setDoc] = useState(editor?.state.doc);
  useEffect(() => {
    if (!editor) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setDoc(editor.state.doc), 300);
    };
    setDoc(editor.state.doc);
    editor.on("transaction", look);
    return () => {
      clearTimeout(timer);
      editor.off("transaction", look);
    };
  }, [editor]);
  const passage = useMemo(() => (editor && !streaming ? read(editor, text) : null), [editor, text, streaming]);
  return useMemo(() => (doc && passage ? placePassage(doc, passage) : null), [doc, passage]);
}

/** Make the changes as one step to undo. They were worked out from `doc`; if that has changed, nothing is done. */
export function applyChanges(editor: Editor, doc: PMNode, changes: Change[]) {
  if (editor.state.doc !== doc) return toast("The document has changed. Look at the changes again.");
  if (!changes.length) return;
  keepBefore("Before a change from the chat");
  const { tr } = editor.state;
  // Last to first, so that the positions still hold; an addition comes before a replacement at the same place.
  for (const c of [...changes].reverse()) tr.replaceWith(c.from, c.to, Fragment.fromArray(c.nodes));
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(changes[0].from + 1, tr.doc.content.size))));
  editor.view.dispatch(closeHistory(tr));
  editor.view.focus();
  const at = editor.view.nodeDOM(changes[0].from);
  if (at instanceof HTMLElement) at.scrollIntoView({ block: "center", behavior: "smooth" });
  toast(`Changed ${counted(changes.length, "part")}. ⌘Z undoes it.`);
}

export function PassageButtons({ text, streaming, previewOnly }: { text: string; streaming: boolean; previewOnly?:boolean }) {
  const placement = usePlacement(text, streaming);
  /** Worked out afresh, for the text as it is at the click. */
  const now = () => {
    const editor = editorRef.current;
    const passage = editor && read(editor, text);
    if (!editor || !passage) return null;
    const { doc } = editor.state;
    return { editor, doc, ...placePassage(doc, passage) };
  };
  if (streaming) return null;
  if (placement?.present) return <span className="muted small">Already in the document</span>;
  const insert = (
    <button className={`btn btn-small ${placement?.changes.length ? "" : "btn-primary"}`} onClick={() => {
      const current = now();
      if (!current || current.present || current.sectionPreview) return toast("Check the updated passage before inserting.");
      insertAfter(text, null);
    }}>
      Insert at cursor
    </button>
  );
  if (!placement?.changes.length) return previewOnly ?
    <button className="btn btn-small" onClick={()=>navigator.clipboard.writeText(text)}>Copy passage</button> : insert;
  const replace = () => {
    const p = now();
    if (!p) return;
    // What the button said is what it does; otherwise the author sees the changes first.
    if (!p.sectionPreview && describe(p) === describe(placement)) applyChanges(p.editor, p.doc, p.changes);
    else compare();
  };
  const compare = () => {
    const p = now();
    if (!p?.changes.length) return toast("That passage no longer matches the document.");
    void openDialog({ title: p.sectionPreview ? "Review section replacement" : describe(p), wide: true, body: (close) => <Changes {...p} close={() => close(null)} /> });
  };
  if (previewOnly || placement.sectionPreview) return (
    <button className="btn btn-small btn-primary" onClick={compare}>{placement.sectionPreview ? "Preview section replacement" : "Preview changes"}</button>
  );
  return (
    <>
      <button className="btn btn-small btn-primary" onClick={replace}>
        {describe(placement)}
      </button>
      <button className="btn btn-small" onClick={compare}>
        {placement.changes.length > 1 ? "One by one…" : "Compare"}
      </button>
      {insert}
    </>
  );
}

/** The first words of a part, to tell it from others in its section. */
function opening(c: Change): string {
  if (!c.nodes.length) return `Remove ${counted(c.replaces, "block")}`;
  if (c.nodes[0]?.type.name === "codeBlock") return "Figure or code";
  const words = c.nodes.map((n) => n.textContent).join(" ").trim().split(/\s+/);
  return words.length > 5 ? `${words.slice(0, 5).join(" ")}…` : words.join(" ");
}

interface Part extends Change {
  was: PMNode[];
  before: string;
  after: string;
  lost: ReturnType<typeof dropped>;
  state: "open" | "made" | "ignored";
}

/** Each change with its own Apply, Edit and Ignore. They act at once; the window closes after the last one. */
export function Changes({ editor, doc, changes, close, sectionPreview }: { sectionPreview?: boolean; editor: Editor; doc: PMNode; changes: Change[]; close: () => void }) {
  const seen = useRef(doc);
  const kept = useRef(false);
  const [parts, setParts] = useState<Part[]>(() =>
    changes.map((c) => {
      const was: PMNode[] = [];
      doc.slice(c.from, c.to).content.forEach((n) => was.push(n));
      const before = was.length ? selectionMarkdown(editor, c.from, c.to) : "";
      const after = editor.markdown?.serialize({ type: "doc", content: c.nodes.map((n) => n.toJSON()) }).trim() ?? "";
      return { ...c, was, before, after, lost: dropped(before, after), state: "open" };
    }),
  );
  const [drafts, edit] = useState<Record<number,string>>({});
  const decide = (index: number, state: Part["state"]) => {
    let next = parts;
    const draft = drafts[index];
    if (draft !== undefined && state === "made") {
      const parsed = read(editor, draft);
      if (!parsed || !draft.trim()) return toast("Enter the proposed wording before applying.");
      next = parts.map((p,i)=> i === index ?
        {...p, after:draft, nodes:Array.from(parsed.content.content), lost:dropped(p.before,draft)} : p);
    }
    if (draft !== undefined) edit(without(drafts,index));
    if (state === "made" || parts[index].state === "made") {
      if (editor.state.doc !== seen.current) {
        close();
        return toast("The document has changed. Look at the changes again.");
      }
      if (!kept.current) keepBefore("Before a rewrite");
      kept.current = true;
      const { tr } = editor.state;
      const part = next[index];
      const nodes = Fragment.fromArray(state === "made" ? part.nodes : part.was);
      tr.replaceWith(part.from, part.to, nodes);
      const to = part.from + nodes.size;
      const grown = to - part.to;
      next = next.map((q,j)=>j < index ? q : j === index ? {...q,to} : {...q,from:q.from+grown,to:q.to+grown});
      editor.view.dispatch(closeHistory(tr));
      seen.current = editor.state.doc;
    }
    next = next.map((p, i) => (index === i ? { ...p, state } : p));
    setParts(next);
    if (next.some((p) => p.state === "open")) return;
    close();
    const made = next.filter((p) => p.state === "made").length;
    if (made) toast(`Changed ${counted(made, "part")}. ⌘Z undoes ${made === 1 ? "it" : "them one at a time"}.`);
  };
  function without(values:Record<number,string>,i:number) {
    const next={...values};
    delete next[i];
    return next;
  }
  return (
    <>
      <div className="modal-body">
        {sectionPreview && <p>The heading and any subsections stay in place. Check the struck-through text for anything you want to keep.</p>}
        {parts.map((p, i) => (
          <section key={i} className={`passage-change ${p.state}`}>
            <div className="row">
              <span className="grow">
                <b>{p.section || "Opening"}</b> <span className="muted">· {opening(p)}</span>
              </span>
              {p.state === "open" ? (
                <>
                  <button className="btn btn-small" onClick={() => decide(i, "ignored")}>
                    Ignore
                  </button>
                  <button className="btn btn-small" onClick={()=>edit(drafts[i] === undefined ? {...drafts,[i]:p.after} : without(drafts,i))}>
                    {drafts[i] === undefined ? "Edit" : "Cancel edit"}
                  </button>
                  <button className="btn btn-small btn-primary" disabled={drafts[i] !== undefined && !drafts[i].trim()} onClick={() => decide(i, "made")}>
                    Apply
                  </button>
                </>
              ) : (
                <>
                  <span className="muted small">{p.state === "ignored" ? "Ignored" : p.was.length ? "Replaced" : "Added"}</span>
                  <button className="btn btn-small btn-ghost" onClick={() => decide(i, "open")}>
                    Undo
                  </button>
                </>
              )}
            </div>
            {p.state === "open" && drafts[i] !== undefined ? <>
              <DiffView before={p.before} after={drafts[i]}/>
              <textarea aria-label="Edit proposed passage" rows={6} className="input" value={drafts[i]} onChange={e=>edit({...drafts,[i]:e.target.value})}/>
            </> : p.state === "open" && ((sectionPreview || (p.before && comparable(p.before, p.after))) ? <DiffView before={p.before} after={p.after} /> : <Markdown text={p.after} />)}
            {p.state === "open" && p.lost.length > 0 && (
              <p className="small passage-lost">
                <b>Missing from the new text:</b> {p.lost.map((d) => `${DETAIL_NAME[d.kind]} ${d.source.slice(0, 60)}`).join(", ")}
              </p>
            )}
          </section>
        ))}
      </div>
      <div className="modal-actions modal-foot">
        <button className="btn" onClick={close}>
          Close
        </button>
      </div>
    </>
  );
}
