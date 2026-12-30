import { everyOne } from "../../shared/counts";
import { ProposalElsewhere, ProposalFollowUp, ProposalModel, ProposalText, ProposalWarnings } from "./ProposalParts";
import "../lib/curriculum";
import "./AssessmentDialog";
import { docLevel, levelName, levels, levelsAboveOutcomes, levelWord, outcomesLevel, partLevels, withArticle } from "../../shared/curriculum";
import type { Editor } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import { imageHandlers } from "../editor/imagePaste";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { WRITING_MODES, type WritingMode } from "../../shared/schemas";
import { SafetyBars } from "./SafetyBars";
import { annoState, dispatchAnno } from "../editor/annotations";
import { citationHandlers, numberCitations } from "../editor/citation";
import { buildExtensions, mathHandlers } from "../editor/extensions";
import { sectionNoteHandlers } from "../editor/sectionNote";
import { draftSection, expandSection, onDocLoaded, proposeOutline, sections, setIntent } from "../lib/outline";
import { slashActions, slashState } from "../editor/slash";
import { acceptProposal, checkAlignment, checkSelection, closeProposal, PRESETS, presetsFor, propose, researchSelection, runPreset, watcher } from "../lib/amanuensis";
import { app, editorRef, reportError, toast } from "../lib/app";
import { edited, isPlacing, onEditorTransaction, onShown, openDocument, raw, releaseDocument, sync, watchWindow } from "../lib/saving";
import { useStore } from "../lib/store";
import { ClaimCard, SuggestionCard } from "./cards";
import { pickReference } from "./ReferencePicker";
import { pickCrossRef } from "./CrossRefPicker";
import { Figure, insertImageDialog } from "./FigureDialogs";
import { insertDiagram, loadNumbering, updateEquation } from "../lib/authoring";
import { newFigure, studio } from "../lib/studio/open";
import { figureMemory } from "../lib/studio/memory";
import { figureIn } from "../lib/codeinfo";
import { crossRefIndex, idOf, isLabel, jumpToLabel } from "../editor/crossrefs";
import { cleanLabel, makeLabel } from "../lib/crossref";
import { parseCitation } from "../lib/pandoc";
import { picked, pickedSection, pickedRuns } from "../editor/picks";
import { refreshPills } from "../editor/pills";
import { ParagraphPicker, rewritePicked } from "./ParagraphPicker";
import { Icon, MathPreview, openDialog, promptText, Spinner } from "./common";

const MODE_LABEL: Record<WritingMode, string> = {
  technical: "Technical",
  scientific: "Scientific",
  engineering: "Engineering",
  curriculum: "Curriculum",
  creative: "Creative",
  general: "General",
};

export { saveNow } from "../lib/saving";

// ------------------------------------------------------------------ editor

export function EditorPane() {
  const docId = useStore(app, (s) => s.docId);
  const pageRef = useRef<HTMLDivElement>(null);

  const editor = useEditor({
    extensions: buildExtensions(),
    content: "",
    editorProps: { attributes: { class: "prose", spellcheck: "true" } },
    onUpdate: ({ editor }) => {
      if (isPlacing()) return;
      edited();
      watcher.onEdit();
      afterChange(editor);
    },
    onSelectionUpdate: () => watcher.onSelection(),
    onTransaction: ({ transaction }) => onEditorTransaction(transaction),
  });

  useEffect(() => {
    editorRef.current = editor;
    wireActions(editor);
    return () => {
      releaseDocument();
      editorRef.current = null;
    };
  }, [editor]);

  // Load the document when it changes.
  useEffect(() => {
    if (!editor || !docId || sync.id === docId) return;
    onShown(afterChange);
    openDocument(editor, docId)
      .then((opened) => {
        if (!opened) return;
        afterChange(editor);
        onDocLoaded(docId);
        void figureMemory.load(editor, docId);
        void loadNumbering(editor, docId).then(() => afterChange(editor));
      })
      .catch((err) => {
        reportError(err);
        // Never leave one document's text under another's name.
        if (app.get().docId === docId) app.set({ docId: sync.id });
      });
  }, [editor, docId]);

  // The numbers beside the headings follow the kind of writing and the curriculum's levels.
  const curriculum = useStore(app, (s) => s.meta.mode === "curriculum");
  const whole = useStore(app, (s) => s.meta.level);
  const chosenLevels = useStore(app, (s) => s.settings?.curriculum);
  useEffect(() => {
    if (editor) refreshPills(editor, partLevels(app.get().meta));
  }, [editor, curriculum, whole, chosenLevels]);

  useEffect(() => watchWindow(), []);

  // Save when the document's metadata changes too.
  useEffect(() => {
    let prev = app.get().meta;
    return app.subscribe(() => {
      const { meta } = app.get();
      if (meta !== prev) {
        const refsChanged = meta.references !== prev.references;
        prev = meta;
        edited();
        if (refsChanged && editorRef.current) numberCitations(editorRef.current.view.dom, meta.references, crossRefIndex(editorRef.current.state));
      }
    });
  }, []);

  if (!editor) return null;
  if (!docId) return <EmptyState />;

  return (
    <div className="page-scroll">
      <div className={`page ${curriculum ? "of-parts" : ""}`} ref={pageRef}>
        <SafetyBars />
        <DocHeader editor={editor} />
        <EditorContent editor={editor} className="editor" />
        <ParagraphPicker editor={editor} pageRef={pageRef} />
        <SelectionBar editor={editor} />
        <SlashMenu />
        <AnnoPopover editor={editor} pageRef={pageRef} />
        <ProposalCard editor={editor} pageRef={pageRef} />
      </div>
    </div>
  );
}

function afterChange(editor: Editor) {
  numberCitations(editor.view.dom, app.get().meta.references, crossRefIndex(editor.state));
  app.set({ words: editor.storage.characterCount?.words?.() ?? 0 });
}

function EmptyState() {
  return (
    <div className="empty">
      <Icon name="nib" size={40} />
      <h1>Amanuensis</h1>
      <p>A writing desk with a scholar at your elbow.</p>
    </div>
  );
}

// ------------------------------------------------------------------ title & document settings

function DocHeader({ editor }: { editor: Editor }) {
  const meta = useStore(app, (s) => s.meta);
  useStore(app, (s) => s.settings?.curriculum); // the levels may be renamed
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
        {meta.mode === "curriculum" && (
          <label className="level-pick" title="What this whole document is. Its parts are the levels below.">
            <span className="muted small">This is {withArticle(levelWord(docLevel(meta.level))).split(" ")[0]}</span>
            <select className="input input-small" aria-label="Level of this document" value={docLevel(meta.level)} onChange={(e) => set({ level: e.target.value })}>
              {levels().map((l) => (
                <option key={l} value={l}>
                  {levelName(l)}
                </option>
              ))}
            </select>
          </label>
        )}
        <button className="btn btn-ghost btn-small" onClick={() => setMore(!more)}>
          {more ? "Hide" : "Purpose & audience"}
        </button>
      </div>
      {meta.source?.error && (
        <p className="front-matter-error" role="status">
          This file's front matter isn't valid YAML ({meta.source.error}). Amanuensis keeps it as it is, so changes to the title, purpose, audience, style notes and references won't be saved until it is corrected. You can do that in the Markdown view (⌘/).
        </p>
      )}
      {more && (
        <div className="doc-more">
          <label>
            <span className="field-label">Purpose</span>
            <textarea
              className="input"
              rows={2}
              value={meta.purpose}
              placeholder="What is this for? e.g. a 2-day hands-on course that gets support engineers debugging Kubernetes networking on their own"
              onChange={(e) => set({ purpose: e.target.value })}
            />
          </label>
          <label>
            <span className="field-label">Audience</span>
            <input className="input" value={meta.audience} placeholder="e.g. firmware engineers new to the codebase" onChange={(e) => set({ audience: e.target.value })} />
          </label>
          <label>
            <span className="field-label">Style notes for Amanuensis</span>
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
      section: pickedSection(editor.state)?.from ?? null,
    }),
  });
  const [more, setMore] = useState(false);
  const mode = useStore(app, (s) => s.meta.mode);
  const run = (id: string) => void runPreset(id);
  useEffect(() => setMore(false), [state.section]);
  return (
    <BubbleMenu
      editor={editor}
      options={{ placement: "top", offset: 8 }}
      // A section can be longer than the window: stay by its heading.
      getReferencedVirtualElement={() => {
        const section = pickedSection(editor.state);
        const heading = section && editor.view.nodeDOM(section.from);
        return heading instanceof HTMLElement ? { getBoundingClientRect: () => heading.getBoundingClientRect() } : null;
      }}
      shouldShow={({ editor, state }) => {
        const { empty } = state.selection;
        if (empty || !editor.isEditable) return false;
        if (pickedSection(state)) return true;
        if (editor.isActive("codeBlock") || editor.isActive("rawBlock") || editor.isActive("blockMath") || editor.isActive("inlineMath") || editor.isActive("image")) return false;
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
            {state.section !== null && (
              <>
                <button onClick={() => (setMore(false), void draftSection(state.section!))}>Draft from its purpose</button>
                <button onClick={() => (setMore(false), void expandSection(state.section!))}>Break into subsections</button>
                <div className="dropdown-sep" />
              </>
            )}
            {presetsFor(mode, (p) => p.needsSelection && p.id !== "improve").map((p) => (
              <button key={p.id} onClick={() => (setMore(false), run(p.id))}>
                {p.label}
              </button>
            ))}
            <button onClick={() => (setMore(false), newFigure(editor))}>Draw a figure…</button>
            {presetsFor(mode, (p) => !!p.section).length > 0 && <div className="dropdown-sep" />}
            {presetsFor(mode, (p) => !!p.section).map((p) => (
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
  const { apart } = picked(editor.state);
  const blocks = pickedRuns(editor.state);
  const hasSel = apart.length > 0 || !editor.state.selection.empty;
  const curriculum = app.get().meta.mode === "curriculum";
  const instruction = await promptText(blocks.length ? "Ask Amanuensis about the selected sections" : apart.length ? `Ask Amanuensis to rewrite ${everyOne(apart.length, "paragraph")}` : hasSel ? "Ask Amanuensis about the selection" : "Ask Amanuensis to write", {
    multiline: true,
    placeholder: hasSel ? "e.g. Rewrite as a numbered procedure" : "e.g. Draft an introduction that motivates the problem",
    chips: curriculum
      ? hasSel
        ? ["Add a worked example before the practice", "Rewrite for a beginner, defining every term", "Turn this into a step-by-step demo", "Write a scenario-based question on this", "List common misconceptions and how to address them"]
        : [`Outline ${withArticle(levelWord(outcomesLevel()))}: outcomes, content, demo, practice, formative assessment`, `Write an overview of the ${levelWord(levelsAboveOutcomes()[0])} with prerequisites and timing`, "Draft a recap and key takeaways", `Write a facilitator note for this ${levelWord(outcomesLevel())}`, "Write a capstone exercise that combines the outcomes"]
      : hasSel
        ? ["Rewrite as a numbered procedure", "Explain this more intuitively", "Make the argument more rigorous", "Turn this into requirements (SHALL)", "Give it more vivid imagery"]
        : ["Draft an introduction for this document", "Write a summary of the document so far", "Outline the next section", "Write a short worked example", "Write a limitations section"],
  });
  if (instruction && blocks.length) propose(instruction, "Ask", { blocks });
  else if (instruction && apart.length) rewritePicked(editor, instruction);
  else if (instruction) propose(instruction, "Ask");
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
      if (app.get().preview || raw.get().text !== null) return;
      if (e.key === "Escape") closeProposal();
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && p.status === "done") {
        e.preventDefault();
        acceptProposal(p.replace ? "replace" : "insert");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [p]);
  // The card opens at the end of the selection, which can be screens away: go to it, and point to it whenever it's out of sight.
  const card = useRef<HTMLDivElement>(null);
  const [away, setAway] = useState<"up" | "down" | null>(null);
  const show = () => card.current?.scrollIntoView({ block: card.current.offsetHeight < window.innerHeight * 0.7 ? "center" : "start", behavior: "smooth" });
  const opened = !!pos;
  useEffect(() => {
    const el = card.current;
    if (!el) return setAway(null);
    const scroller = el.closest(".page-scroll");
    if (scroller && el.getBoundingClientRect().top > scroller.getBoundingClientRect().bottom - 120) show();
    const seen = new IntersectionObserver(([e]) => setAway(e.isIntersecting ? null : e.boundingClientRect.top < (e.rootBounds?.top ?? 0) ? "up" : "down"), { root: scroller, rootMargin: "-40px 0px" });
    seen.observe(el);
    return () => seen.disconnect();
  }, [p?.id, opened]);
  const theme = useStore(app, (s) => s.theme);
  if (!p || !pos) return null;
  const figure = p.status === "done" ? figureIn(p.text) : null;
  return (
    <>
    {away && createPortal(
      <button className="proposal-away" onClick={show}>
        {p.status === "streaming" ? <Spinner /> : <Icon name="nib" size={14} />}
        {p.status === "streaming" ? "Writing…" : p.status === "error" ? "That didn't work" : "The new text is ready"} <span>{away === "up" ? "↑" : "↓"} Show</span>
      </button>,
      pageRef.current!.closest(".page-scroll")!.parentElement!,
    )}
    <div className="proposal" style={pos} ref={card}>
      <div className="proposal-head">
        <Icon name="nib" size={15} />
        <span className="proposal-label">{p.label}</span>
        <span className="muted small proposal-instr">{p.label === "Ask" || p.again ? p.instruction : ""}</span>
        <span className="grow" />
        {p.status === "streaming" && <Spinner />}
        <button className="icon-btn subtle" onClick={closeProposal} aria-label="Discard">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="proposal-body">
        {p.status === "error" ? <div className="error-box">{p.error}</div> : figure ? <Figure {...figure} theme={theme} /> : p.again && !p.text ? <div className="muted">Drawing…</div> : <ProposalText key={p.id} p={p} />}
      </div>
      <ProposalWarnings p={p} />
      <ProposalFollowUp key={p.id} p={p} />
      <ProposalElsewhere p={p} />
      <ProposalModel p={p} />
      <div className="proposal-actions">
        {p.replace && (
          <button className="btn btn-small btn-primary" disabled={p.status !== "done"} onClick={() => acceptProposal("replace")}>
            Replace selection
          </button>
        )}
        <button className={`btn btn-small ${p.replace ? "" : "btn-primary"}`} disabled={p.status !== "done"} onClick={() => acceptProposal("insert")}>
          {p.replace ? "Insert below" : p.insertAt !== undefined ? "Insert under heading" : "Insert"}
        </button>
        <button className="btn btn-small" disabled={p.status === "streaming"} onClick={() => p.again ? p.again() : propose(p.instruction, p.label, { replace: p.replace, ...(p.blocks ? { blocks: [{ from: p.from, to: p.to }, ...(p.also ?? [])] } : { range: { from: p.from, to: p.to } }), insertAt: p.insertAt, finish: p.finish, backend: p.backend })}>
          Try again
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => navigator.clipboard.writeText(p.text).then(() => toast("Copied"))}>
          Copy
        </button>
        <span className="grow" />
        <span className="muted small">⌘↵ accept · esc discard</span>
      </div>
    </div>
    </>
  );
}

// ------------------------------------------------------------------ dialogs wired to slash commands and math clicks

function wireActions(editor: Editor) {
  imageHandlers.refused = toast;
  mathHandlers.edit = async (kind, latex, pos) => {
    if (kind === "block") {
      const node = editor.state.doc.nodeAt(pos);
      const result = await editEquation(editor, latex, node ? idOf(node) : "");
      if (!result) return;
      if (result.latex) updateEquation(editor, pos, result.latex, result.label);
      else editor.chain().focus().deleteBlockMath({ pos }).run();
      return;
    }
    const result = await editMath(latex);
    if (result === null) return;
    if (result === "") editor.chain().focus().deleteInlineMath({ pos }).run();
    else editor.chain().focus().updateInlineMath({ pos, latex: result }).run();
  };
  citationHandlers.edit = async (pos, source) => {
    const text = await promptText("Edit citation", { initial: source, placeholder: "[see @key, p. 4; @other]" });
    if (text === null || text.trim() === source) return;
    if (text.trim()) editor.chain().focus().insertContentAt({ from: pos, to: pos + 1 }, text.trim(), { contentType: "markdown" }).run();
    else editor.chain().focus().deleteRange({ from: pos, to: pos + 1 }).run();
  };
  slashActions.equation = async (e) => {
    const made = await editEquation(e, "", "");
    if (made?.latex) e.chain().focus().insertContentAt(e.state.selection.to, { type: "blockMath", attrs: { latex: made.latex, pandocAttrs: made.label ? `{#${made.label}}` : null } }).run();
  };
  citationHandlers.jump = (source) => {
    const refs = (parseCitation(source)?.items ?? []).filter((i) => isLabel(i.key, crossRefIndex(editor.state), app.get().meta.references));
    return refs.length > 0 && jumpToLabel(editor, refs[0].key);
  };
  slashActions.image = (e) => void insertImageDialog(e);
  slashActions.diagram = (e) => insertDiagram(e);
  slashActions.figure = (e, language) => newFigure(e, { language });
  slashActions.suggestFigures = () => studio.set({ suggesting: true });
  slashActions.crossRef = (e) => void pickCrossRef(e);
  slashActions.citation = async (e) => {
    const ref = await pickReference();
    if (ref === "crossref") await pickCrossRef(e);
    else if (ref) e.chain().focus().insertCitation(ref.id).run();
  };
  slashActions.ask = (e) => askAmanuensis(e);
  slashActions.continueWriting = () => {
    const p = PRESETS.find((x) => x.id === "continue")!;
    propose(p.instruction, p.label, { replace: false });
  };
  slashActions.research = () => researchSelection();
  slashActions.preset = (_e, id) => void runPreset(id);
  slashActions.alignment = () => void checkAlignment();
  slashActions.mode = () => app.get().meta.mode;
  slashActions.outline = (e) => {
    const pos = e.state.selection.from;
    const here = [...sections(e.state.doc)].reverse().find((s) => s.pos <= pos);
    if (here) void expandSection(here.pos);
    else {
      app.set({ tab: "outline" });
      if (e.state.doc.textContent.trim()) void proposeOutline();
    }
  };
  slashActions.sectionNote = async (e) => {
    const pos = e.state.selection.from;
    const here = [...sections(e.state.doc)].reverse().find((s) => s.pos <= pos);
    if (!here) return toast("Put the cursor in a section (under a heading) first.");
    const text = await promptText(`What is “${here.title}” for?`, { initial: here.intent, multiline: true, placeholder: "What must this section achieve for the reader?" });
    if (text !== null) setIntent(here.pos, text);
  };
  sectionNoteHandlers.edit = async (notePos, current) => {
    const text = await promptText("What is this section for?", { initial: current, multiline: true, placeholder: "A hidden note: it isn't part of the text, but Amanuensis judges the section against it." });
    if (text === null) return;
    const { tr } = editor.state;
    if (text.trim()) tr.setNodeMarkup(notePos, undefined, { text: text.trim() });
    else tr.delete(notePos, notePos + 1);
    editor.view.dispatch(tr);
  };
}

function editMath(initial: string) {
  return openDialog<string>({ title: "Inline math", wide: true, body: (close) => <MathEditor display={false} initial={initial} close={close} /> });
}

/** An equation and its label. An empty label means it isn't numbered. */
function editEquation(editor: Editor, latex: string, label: string) {
  const index = crossRefIndex(editor.state);
  const { from } = editor.state.selection;
  const section = [...index.targets].reverse().find((t) => t.kind === "sec" && t.pos < from)?.title ?? "";
  const suggested = makeLabel("eq", section, (id) => index.labels.has(id));
  return openDialog<{ latex: string; label: string }>({
    title: "Equation",
    wide: true,
    body: (close) => <MathEditor display initial={latex} label={label} suggested={suggested} taken={(id) => id !== label && index.labels.has(id)} close={(v) => close(typeof v === "string" ? { latex: v, label: "" } : v)} />,
  });
}

interface MathEditorProps {
  display: boolean;
  initial: string;
  label?: string;
  suggested?: string;
  taken?: (id: string) => boolean;
  close: (v: unknown) => void;
}

function MathEditor({ display, initial, label: was = "", suggested = "", taken, close }: MathEditorProps) {
  const [latex, setLatex] = useState(initial);
  const [label, setLabel] = useState(was);
  const id = label.trim() ? cleanLabel("eq", label) : "";
  const clash = !!id && !!taken?.(id);
  const save = () => {
    if (latex.trim() && !clash && id !== null) close(display ? { latex: latex.trim(), label: id } : latex.trim());
  };
  return (
    <div className="modal-body">
      <textarea
        className="input mono"
        rows={display ? 5 : 2}
        autoFocus
        value={latex}
        placeholder={display ? "E = mc^2" : "x^2"}
        onChange={(e) => setLatex(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && save()}
      />
      <MathPreview latex={latex} display={display} />
      {display && (
        <div className="eq-label">
          <label>
            <input type="checkbox" checked={!!label} onChange={(e) => setLabel(e.target.checked ? was || suggested : "")} /> Number this equation
          </label>
          {label && <input className="input input-small mono" value={label} aria-label="Label" onChange={(e) => setLabel(e.target.value || "eq:")} />}
          {clash && <span className="eq-clash">Something else has this label.</span>}
        </div>
      )}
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
        <button className="btn btn-primary" onClick={save} disabled={!latex.trim() || clash || id === null}>
          Save
        </button>
      </div>
    </div>
  );
}
