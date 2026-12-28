import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { WRITING_MODES, type WritingMode } from "../../shared/schemas";
import { annoState, dispatchAnno } from "../editor/annotations";
import { numberCitations } from "../editor/citation";
import { buildExtensions, mathHandlers } from "../editor/extensions";
import { slashActions, slashState } from "../editor/slash";
import { acceptProposal, checkSelection, closeProposal, PRESETS, propose, researchSelection, watcher } from "../lib/amanuensis";
import { api } from "../lib/api";
import { app, editorRef, reportError, toast } from "../lib/app";
import { joinFrontMatter, referenceFromSource, splitFrontMatter, type Reference } from "../lib/doc";
import { useStore } from "../lib/store";
import { ClaimCard, SuggestionCard } from "./cards";
import { Icon, Markdown, MathPreview, openDialog, promptText, Spinner } from "./common";

const MODE_LABEL: Record<WritingMode, string> = {
  technical: "Technical",
  scientific: "Scientific",
  engineering: "Engineering",
  creative: "Creative",
  general: "General",
};

// ------------------------------------------------------------------ saving

let saveTimer: ReturnType<typeof setTimeout> | undefined;

export async function saveNow() {
  clearTimeout(saveTimer);
  const editor = editorRef.current;
  const { docId, meta } = app.get();
  if (!editor || !docId) return;
  app.set({ saveState: "saving" });
  try {
    await api.saveDoc(docId, joinFrontMatter(meta, editor.getMarkdown()));
    if (app.get().saveState === "saving") app.set({ saveState: "saved" });
  } catch (err) {
    app.set({ saveState: "error" });
    reportError(err);
  }
}

function scheduleSave() {
  app.set({ saveState: "dirty" });
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 1200);
}

// ------------------------------------------------------------------ editor

export function EditorPane() {
  const docId = useStore(app, (s) => s.docId);
  const pageRef = useRef<HTMLDivElement>(null);
  const loading = useRef(false);

  const editor = useEditor({
    extensions: buildExtensions(),
    content: "",
    editorProps: { attributes: { class: "prose", spellcheck: "true" } },
    onUpdate: ({ editor }) => {
      if (loading.current) return;
      scheduleSave();
      watcher.onEdit();
      afterChange(editor);
    },
    onSelectionUpdate: () => watcher.onSelection(),
  });

  useEffect(() => {
    editorRef.current = editor;
    wireActions(editor);
    return () => {
      editorRef.current = null;
    };
  }, [editor]);

  // Load the document when it changes.
  useEffect(() => {
    if (!editor || !docId) return;
    let cancelled = false;
    (async () => {
      try {
        const { markdown } = await api.doc(docId);
        if (cancelled) return;
        const { meta, body } = splitFrontMatter(markdown);
        loading.current = true;
        dispatchAnno(editor, { type: "clear" });
        app.set({ meta, research: [], chat: [], seen: [], dismissed: [], proposal: null });
        editor.commands.setContent(body, { contentType: "markdown", emitUpdate: false });
        editor.commands.focus("start");
        loading.current = false;
        app.set({ saveState: "saved" });
        watcher.attach(editor);
        afterChange(editor);
      } catch (err) {
        reportError(err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [editor, docId]);

  // Save when the document's metadata changes too.
  useEffect(() => {
    let prev = app.get().meta;
    return app.subscribe(() => {
      const { meta } = app.get();
      if (meta !== prev) {
        const refsChanged = meta.references !== prev.references;
        prev = meta;
        if (!loading.current && app.get().saveState !== "saving") scheduleSave();
        if (refsChanged && editorRef.current) numberCitations(editorRef.current.view.dom, meta.references);
      }
    });
  }, []);

  if (!editor) return null;
  if (!docId) return <EmptyState />;

  return (
    <div className="page-scroll">
      <div className="page" ref={pageRef}>
        <DocHeader editor={editor} />
        <EditorContent editor={editor} className="editor" />
        <SelectionBar editor={editor} />
        <SlashMenu />
        <AnnoPopover editor={editor} pageRef={pageRef} />
        <ProposalCard editor={editor} pageRef={pageRef} />
      </div>
    </div>
  );
}

function afterChange(editor: Editor) {
  numberCitations(editor.view.dom, app.get().meta.references);
  app.set({ words: editor.storage.characterCount?.words?.() ?? 0 });
}

function EmptyState() {
  return (
    <div className="empty">
      <Icon name="quill" size={40} />
      <h1>Amanuensis</h1>
      <p>A writing desk with a scholar at your elbow. Open a document on the left, or start a new one.</p>
    </div>
  );
}

// ------------------------------------------------------------------ title & document settings

function DocHeader({ editor }: { editor: Editor }) {
  const meta = useStore(app, (s) => s.meta);
  const [more, setMore] = useState(false);
  const set = (patch: Partial<typeof meta>) => app.set({ meta: { ...app.get().meta, ...patch } });
  return (
    <header className="doc-header">
      <textarea
        className="doc-title"
        rows={1}
        value={meta.title}
        placeholder="Untitled"
        onChange={(e) => set({ title: e.target.value.replace(/\n/g, "") })}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === "ArrowDown") {
            e.preventDefault();
            editor.commands.focus("start");
          }
        }}
        ref={(el) => {
          if (el) {
            el.style.height = "auto";
            el.style.height = `${el.scrollHeight}px`;
          }
        }}
      />
      <div className="doc-meta">
        <div className="segmented" role="radiogroup" aria-label="Kind of writing">
          {WRITING_MODES.map((m) => (
            <button key={m} role="radio" aria-checked={meta.mode === m} className={meta.mode === m ? "on" : ""} onClick={() => set({ mode: m })}>
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
        <button className="btn btn-ghost btn-small" onClick={() => setMore(!more)}>
          {more ? "Hide" : "Audience & style"}
        </button>
      </div>
      {more && (
        <div className="doc-more">
          <label>
            <span className="field-label">Audience</span>
            <input className="input" value={meta.audience} placeholder="e.g. firmware engineers new to the codebase" onChange={(e) => set({ audience: e.target.value })} />
          </label>
          <label>
            <span className="field-label">Style notes for the Amanuensis</span>
            <textarea
              className="input"
              rows={2}
              value={meta.styleNotes}
              placeholder="e.g. British spelling; SI units; use “shall” for requirements; numbered citations"
              onChange={(e) => set({ styleNotes: e.target.value })}
            />
          </label>
        </div>
      )}
    </header>
  );
}

// ------------------------------------------------------------------ selection toolbar

function SelectionBar({ editor }: { editor: Editor }) {
  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      code: editor.isActive("code"),
      link: editor.isActive("link"),
      highlight: editor.isActive("highlight"),
    }),
  });
  const [more, setMore] = useState(false);
  const run = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    propose(p.instruction, p.label);
  };
  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      shouldShow={({ editor, state }) => {
        const { empty } = state.selection;
        if (empty || !editor.isEditable) return false;
        if (editor.isActive("codeBlock") || editor.isActive("blockMath") || editor.isActive("inlineMath") || editor.isActive("image")) return false;
        return true;
      }}
      className="bubble"
    >
      <button className={state.bold ? "on" : ""} title="Bold (⌘B)" onClick={() => editor.chain().focus().toggleBold().run()}>
        <Icon name="bold" size={15} />
      </button>
      <button className={state.italic ? "on" : ""} title="Italic (⌘I)" onClick={() => editor.chain().focus().toggleItalic().run()}>
        <Icon name="italic" size={15} />
      </button>
      <button className={state.code ? "on" : ""} title="Code (⌘E)" onClick={() => editor.chain().focus().toggleCode().run()}>
        <Icon name="code" size={15} />
      </button>
      <button className={state.link ? "on" : ""} title="Link (⌘⇧K)" onClick={() => editLink(editor)}>
        <Icon name="link" size={15} />
      </button>
      <button
        title="Make inline math"
        onClick={() => {
          const { from, to } = editor.state.selection;
          const latex = editor.state.doc.textBetween(from, to);
          editor.chain().focus().insertContentAt({ from, to }, { type: "inlineMath", attrs: { latex } }).run();
        }}
      >
        <Icon name="sigma" size={15} />
      </button>
      <span className="sep" />
      <button className="ai" onClick={() => run("improve")}>
        <Icon name="sparkle" size={14} /> Improve
      </button>
      <button className="ai" onClick={() => checkSelection()} title="Fact-check the selection">
        Check
      </button>
      <button className="ai" onClick={() => researchSelection()} title="Find evidence and sources">
        Research
      </button>
      <button className="ai" onClick={() => askAmanuensis(editor)} title="Ask anything (⌘K)">
        Ask…
      </button>
      <div className="bubble-more">
        <button className="ai" onClick={() => setMore(!more)} aria-expanded={more}>
          More ▾
        </button>
        {more && (
          <div className="bubble-dropdown" onMouseLeave={() => setMore(false)}>
            {PRESETS.filter((p) => p.needsSelection && p.id !== "improve").map((p) => (
              <button key={p.id} onClick={() => (setMore(false), run(p.id))}>
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </BubbleMenu>
  );
}

async function editLink(editor: Editor) {
  const prev = editor.getAttributes("link").href as string | undefined;
  const url = await promptText(prev ? "Edit link" : "Add link", { initial: prev ?? "https://", placeholder: "https://…" });
  if (url === null) return;
  if (!url || url === "https://") editor.chain().focus().unsetLink().run();
  else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
}

export async function askAmanuensis(editor: Editor) {
  const hasSel = !editor.state.selection.empty;
  const instruction = await promptText(hasSel ? "Ask the Amanuensis about the selection" : "Ask the Amanuensis to write", {
    multiline: true,
    placeholder: hasSel ? "e.g. Rewrite as a numbered procedure" : "e.g. Draft an introduction that motivates the problem",
    chips: hasSel
      ? ["Rewrite as a numbered procedure", "Explain this more intuitively", "Make the argument more rigorous", "Turn this into requirements (SHALL)", "Give it more vivid imagery"]
      : ["Draft an introduction for this document", "Write a summary of the document so far", "Outline the next section", "Write a short worked example", "Write a limitations section"],
  });
  if (instruction) propose(instruction, "Ask");
}

// ------------------------------------------------------------------ slash menu

function SlashMenu() {
  const s = useStore(slashState, (x) => x);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector(".on")?.scrollIntoView({ block: "nearest" });
  }, [s.index]);
  if (!s.open || !s.rect) return null;
  const top = Math.min(s.rect.bottom + 6, window.innerHeight - 340);
  let lastGroup = "";
  return (
    <div className="slash" style={{ top, left: s.rect.left }} ref={listRef}>
      {s.items.map((item, i) => {
        const header = item.group !== lastGroup ? item.group : null;
        lastGroup = item.group;
        return (
          <div key={item.id}>
            {header && <div className="slash-group">{header}</div>}
            <button
              className={i === s.index ? "on" : ""}
              onMouseEnter={() => slashState.set({ index: i })}
              onMouseDown={(e) => {
                e.preventDefault();
                s.pick?.(item);
              }}
            >
              <span className="slash-title">{item.title}</span>
              <span className="slash-hint">{item.hint}</span>
            </button>
          </div>
        );
      })}
    </div>
  );
}

// ------------------------------------------------------------------ annotation popover

function AnnoPopover({ editor, pageRef }: { editor: Editor; pageRef: React.RefObject<HTMLDivElement | null> }) {
  const active = useEditorState({
    editor,
    selector: ({ editor }) => {
      const s = annoState(editor);
      return s.annos.find((a) => a.id === s.activeId) ?? null;
    },
  });
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!active || !pageRef.current) return setPos(null);
    const c = editor.view.coordsAtPos(Math.min(active.to, editor.state.doc.content.size));
    const r = pageRef.current.getBoundingClientRect();
    setPos({ top: c.bottom - r.top + 10, left: Math.max(0, Math.min(c.left - r.left - 40, r.width - 380)) });
  }, [active, editor, pageRef]);
  if (!active || !pos) return null;
  const close = () => dispatchAnno(editor, { type: "active", id: null });
  return (
    <div className="anno-pop" style={pos} onKeyDown={(e) => e.key === "Escape" && close()}>
      {active.type === "suggestion" ? <SuggestionCard anno={active} onDone={close} /> : <ClaimCard anno={active} />}
    </div>
  );
}

// ------------------------------------------------------------------ proposals

function ProposalCard({ editor, pageRef }: { editor: Editor; pageRef: React.RefObject<HTMLDivElement | null> }) {
  const p = useStore(app, (s) => s.proposal);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    if (!p || !pageRef.current) return setPos(null);
    const c = editor.view.coordsAtPos(Math.min(p.to, editor.state.doc.content.size));
    const r = pageRef.current.getBoundingClientRect();
    setPos({ top: c.bottom - r.top + 12, left: 0 });
    // Only on open: the card stays put while text streams in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id]);
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeProposal();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && p.status === "done") {
        e.preventDefault();
        acceptProposal(p.replace ? "replace" : "insert");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);
  if (!p || !pos) return null;
  return (
    <div className="proposal" style={pos}>
      <div className="proposal-head">
        <Icon name="quill" size={15} />
        <span className="proposal-label">{p.label}</span>
        <span className="muted small proposal-instr">{p.label === "Ask" ? p.instruction : ""}</span>
        <span className="grow" />
        {p.status === "streaming" && <Spinner />}
        <button className="icon-btn subtle" onClick={closeProposal} aria-label="Discard">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="proposal-body">
        {p.status === "error" ? <div className="error-box">{p.error}</div> : p.text ? <Markdown text={p.text} /> : <div className="muted">Writing…</div>}
      </div>
      <div className="proposal-actions">
        {p.replace && (
          <button className="btn btn-small btn-primary" disabled={p.status !== "done"} onClick={() => acceptProposal("replace")}>
            Replace selection
          </button>
        )}
        <button className={`btn btn-small ${p.replace ? "" : "btn-primary"}`} disabled={p.status !== "done"} onClick={() => acceptProposal("insert")}>
          {p.replace ? "Insert below" : "Insert"}
        </button>
        <button className="btn btn-small" disabled={p.status === "streaming"} onClick={() => propose(p.instruction, p.label, { replace: p.replace })}>
          Try again
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => navigator.clipboard.writeText(p.text).then(() => toast("Copied"))}>
          Copy
        </button>
        <span className="grow" />
        <span className="muted small">⌘↵ accept · esc discard</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ dialogs wired to slash commands and math clicks

function wireActions(editor: Editor) {
  mathHandlers.edit = async (kind, latex, pos) => {
    const result = await editMath(kind === "block", latex);
    if (result === null) return;
    if (result === "") {
      if (kind === "block") editor.chain().focus().deleteBlockMath({ pos }).run();
      else editor.chain().focus().deleteInlineMath({ pos }).run();
    } else if (kind === "block") editor.chain().focus().updateBlockMath({ pos, latex: result }).run();
    else editor.chain().focus().updateInlineMath({ pos, latex: result }).run();
  };
  slashActions.equation = async (e) => {
    const latex = await editMath(true, "");
    if (latex) e.chain().focus().insertBlockMath({ latex }).run();
  };
  slashActions.image = async (e) => {
    const src = await promptText("Insert image", { placeholder: "https://… (image URL)" });
    if (src) e.chain().focus().setImage({ src }).run();
  };
  slashActions.citation = async (e) => {
    const ref = await pickReference();
    if (ref) e.chain().focus().insertCitation(ref.id).run();
  };
  slashActions.ask = (e) => askAmanuensis(e);
  slashActions.continueWriting = () => {
    const p = PRESETS.find((x) => x.id === "continue")!;
    propose(p.instruction, p.label, { replace: false });
  };
  slashActions.research = () => researchSelection();
}

function editMath(display: boolean, initial: string) {
  return openDialog<string>({
    title: display ? "Equation" : "Inline math",
    wide: true,
    body: (close) => <MathEditor display={display} initial={initial} close={close} />,
  });
}

function MathEditor({ display, initial, close }: { display: boolean; initial: string; close: (v: unknown) => void }) {
  const [latex, setLatex] = useState(initial);
  return (
    <div className="modal-body">
      <textarea
        className="input mono"
        rows={display ? 5 : 2}
        autoFocus
        value={latex}
        placeholder={display ? "E = mc^2" : "x^2"}
        onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && close(latex.trim())}
      />
      <MathPreview latex={latex} display={display} />
      <div className="modal-actions">
        {initial && (
          <button className="btn btn-danger" onClick={() => close("")}>
            Delete
          </button>
        )}
        <span className="grow" />
        <span className="muted small">LaTeX via KaTeX · ⌘↵ to save</span>
        <button className="btn" onClick={() => close(null)}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => close(latex.trim())} disabled={!latex.trim()}>
          Save
        </button>
      </div>
    </div>
  );
}

function pickReference() {
  return openDialog<Reference>({
    title: "Cite a reference",
    body: (close) => <ReferencePicker close={close} />,
  });
}

function ReferencePicker({ close }: { close: (v: unknown) => void }) {
  const refs = useStore(app, (s) => s.meta.references);
  const [q, setQ] = useState("");
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const shown = refs.filter((r) => `${r.title} ${r.id} ${r.URL}`.toLowerCase().includes(q.toLowerCase()));
  const add = () => {
    if (!url.trim() && !title.trim()) return;
    const { meta } = app.get();
    const ref = referenceFromSource({ title: title.trim() || url.trim(), url: url.trim(), quote: "", stance: "context" }, meta.references);
    app.set({ meta: { ...meta, references: [...meta.references, ref] } });
    close(ref);
  };
  return (
    <div className="modal-body">
      {refs.length > 0 && <input className="input" autoFocus placeholder="Search references…" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="ref-list">
        {shown.map((r) => (
          <button key={r.id} className="ref-item" onClick={() => close(r)}>
            <span className="ref-key">@{r.id}</span>
            <span>{r.title}</span>
          </button>
        ))}
        {refs.length === 0 && <p className="muted">No references yet. Add one below, or cite a source from a fact-check or research result.</p>}
      </div>
      <div className="field-label">New reference</div>
      <div className="row">
        <input className="input" placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input className="input" placeholder="URL or DOI link" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="btn" onClick={add}>
          Add & cite
        </button>
      </div>
    </div>
  );
}
