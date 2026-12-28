// The Amanuensis itself: watches the document, reviews settled paragraphs, checks
// claims, researches, and turns the author's requests into proposals.
import type { Editor } from "@tiptap/core";
import type { FactCheck, Source } from "../../shared/schemas";
import { annoState, dispatchAnno, textAt, type Annotation } from "../editor/annotations";
import { locate, reviewableBlocks, surroundings, textBefore, trimOverlap, type BlockText } from "../editor/textmap";
import { api, stream } from "./api";
import { app, bumpActivity, docContext, editorRef, rememberSources, reportError, toast, type ResearchItem } from "./app";
import { referenceFromSource } from "./doc";
import { hash, uid } from "./store";

const MIN_CHARS = 40;
const SETTLED = /[.!?:;)\]"'”’]\s*$/;

class Watcher {
  private editor: Editor | null = null;
  private reviewed = new Set<string>();
  private inflight = new Map<string, AbortController>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastEdit = 0;
  private facts = new Map<string, FactCheck>();
  private factQueue: string[] = [];
  private factsRunning = 0;

  /** Call when a document is loaded: what's already there counts as reviewed. */
  attach(editor: Editor) {
    this.editor = editor;
    this.abortAll();
    this.reviewed.clear();
    for (const b of reviewableBlocks(editor.state.doc)) this.reviewed.add(hash(b.text));
  }

  detach() {
    this.abortAll();
    this.editor = null;
  }

  private abortAll() {
    this.inflight.forEach((c) => c.abort());
    this.inflight.clear();
    clearTimeout(this.timer);
  }

  private get settings() {
    return app.get().settings?.watch ?? { mode: "pauses" as const, delayMs: 2500, autoFactCheck: true };
  }

  onEdit() {
    this.lastEdit = Date.now();
    this.schedule();
  }

  onSelection() {
    this.schedule(400);
  }

  private schedule(delay = this.settings.delayMs) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), delay);
  }

  private tick() {
    const editor = this.editor;
    const { mode, delayMs } = this.settings;
    if (!editor || mode === "off") return;
    if (Date.now() - this.lastEdit < delayMs * 0.8) return this.schedule(delayMs);

    const blocks = reviewableBlocks(editor.state.doc);
    const present = new Set(blocks.map((b) => hash(b.text)));
    // Stop paying for reviews of text that has since changed.
    for (const [h, ctl] of this.inflight) {
      if (!present.has(h)) {
        ctl.abort();
        this.inflight.delete(h);
      }
    }
    const { from } = editor.state.selection;
    for (const b of blocks) {
      if (this.inflight.size >= 2) break;
      const h = hash(b.text);
      if (this.reviewed.has(h) || this.inflight.has(h) || b.text.trim().length < MIN_CHARS) continue;
      const inside = from > b.pos && from < b.end;
      const settled = !inside || SETTLED.test(b.text) || mode === "active";
      if (settled) void this.review(b, h);
    }
  }

  /** Review one block now. */
  async review(b: BlockText, h = hash(b.text), force = false) {
    const editor = this.editor;
    if (!editor) return;
    if (force) this.inflight.get(h)?.abort();
    const ctl = new AbortController();
    this.inflight.set(h, ctl);
    bumpActivity("reviewing", 1);
    try {
      const before = textBefore(editor.state.doc, b.pos);
      const result = await api.review(docContext(), b.text, before, app.get().dismissed.slice(-30), ctl.signal);
      if (ctl.signal.aborted || this.editor !== editor) return;
      // Find the block again: it may have moved, or changed (then it'll be reviewed again).
      const current = reviewableBlocks(editor.state.doc).find((x) => hash(x.text) === h);
      this.reviewed.add(h);
      if (!current) return;
      const now = Date.now();
      const annos: Annotation[] = [];
      for (const s of result.suggestions) {
        const r = locate(current, s.quote);
        if (r) annos.push({ id: uid(), ...r, text: textAt(editor, r.from, r.to), type: "suggestion", suggestion: s, createdAt: now });
      }
      const { mode, autoFactCheck } = this.settings;
      for (const c of result.claims) {
        const r = locate(current, c.quote);
        if (!r) continue;
        const cached = this.facts.get(c.claim);
        const anno: Annotation = {
          id: uid(),
          ...r,
          text: textAt(editor, r.from, r.to),
          type: "claim",
          claim: c,
          fact: cached ? { status: "done", result: cached } : undefined,
          createdAt: now,
        };
        annos.push(anno);
        const worth = c.checkworthiness === "high" || (mode === "active" && c.checkworthiness === "medium");
        if (!cached && autoFactCheck && worth) this.queueFact(anno.id);
      }
      dispatchAnno(editor, { type: "add", annos, replaceRange: { from: current.pos, to: current.end } });
      this.pumpFacts();
    } catch (err) {
      if (!ctl.signal.aborted) reportError(err);
    } finally {
      if (this.inflight.get(h) === ctl) this.inflight.delete(h);
      bumpActivity("reviewing", -1);
      this.schedule(800);
    }
  }

  // -------------------------------------------------------------- fact checks

  queueFact(id: string) {
    const editor = this.editor;
    if (!editor) return;
    dispatchAnno(editor, { type: "update", id, patch: { fact: { status: "queued" } } });
    this.factQueue.push(id);
  }

  checkNow(id: string) {
    this.queueFact(id);
    this.pumpFacts();
  }

  private pumpFacts() {
    while (this.factsRunning < 2 && this.factQueue.length) {
      const id = this.factQueue.shift()!;
      void this.runFact(id);
    }
  }

  private async runFact(id: string) {
    const editor = this.editor;
    const anno = editor && annoState(editor).annos.find((a) => a.id === id);
    if (!editor || !anno?.claim) return;
    this.factsRunning++;
    bumpActivity("checking", 1);
    dispatchAnno(editor, { type: "update", id, patch: { fact: { status: "checking" } } });
    try {
      const result = await api.factCheck(docContext(), anno.claim.claim, anno.text);
      this.facts.set(anno.claim.claim, result);
      rememberSources(result.sources);
      if (this.editor === editor) dispatchAnno(editor, { type: "update", id, patch: { fact: { status: "done", result } } });
    } catch (err) {
      if (this.editor === editor)
        dispatchAnno(editor, { type: "update", id, patch: { fact: { status: "error", error: (err as Error).message } } });
    } finally {
      this.factsRunning--;
      bumpActivity("checking", -1);
      this.pumpFacts();
    }
  }
}

export const watcher = new Watcher();

// ------------------------------------------------------------------ actions

function ed(): Editor {
  if (!editorRef.current) throw new Error("No editor");
  return editorRef.current;
}

function blockAt(pos: number): BlockText | undefined {
  return reviewableBlocks(ed().state.doc).find((b) => pos >= b.pos && pos <= b.end);
}

export function reviewParagraphAtCursor() {
  const b = blockAt(ed().state.selection.from);
  if (!b) return toast("Put the cursor in a paragraph first.");
  void watcher.review(b, hash(b.text), true);
  app.set({ tab: "margin" });
}

/** Fact-check the selected text (or claim annotation). */
export function checkSelection() {
  const editor = ed();
  const { from, to, empty } = editor.state.selection;
  if (empty) return toast("Select the claim you want checked.");
  const text = textAt(editor, from, to);
  const anno: Annotation = {
    id: uid(),
    from,
    to,
    text,
    type: "claim",
    claim: { quote: text, claim: text, checkworthiness: "high" },
    createdAt: Date.now(),
  };
  dispatchAnno(editor, { type: "add", annos: [anno] });
  watcher.checkNow(anno.id);
  app.set({ tab: "margin" });
}

export function applySuggestion(a: Annotation) {
  const editor = ed();
  const s = a.suggestion;
  if (!s) return;
  if (textAt(editor, a.from, a.to) !== a.text) return toast("That text has changed since the suggestion was made.");
  const markup = /[$*`_[\]]/.test(s.replacement);
  if (markup) {
    editor.chain().focus().insertContentAt({ from: a.from, to: a.to }, s.replacement, { contentType: "markdown" }).run();
  } else {
    editor.chain().focus().command(({ tr }) => {
      if (s.replacement) tr.insertText(s.replacement, a.from, a.to);
      else tr.delete(a.from, a.to);
      return true;
    }).run();
  }
  dispatchAnno(editor, { type: "remove", ids: [a.id] });
}

export function dismiss(a: Annotation) {
  if (a.suggestion) app.set((s) => ({ dismissed: [...s.dismissed, `${a.suggestion!.quote} → ${a.suggestion!.replacement || a.suggestion!.explanation}`] }));
  dispatchAnno(ed(), { type: "remove", ids: [a.id] });
}

export function focusAnno(a: Annotation) {
  const editor = ed();
  dispatchAnno(editor, { type: "active", id: a.id });
  editor.commands.setTextSelection(a.to);
  const dom = editor.view.domAtPos(a.from).node as HTMLElement;
  (dom.nodeType === 3 ? dom.parentElement : dom)?.scrollIntoView({ block: "center", behavior: "smooth" });
}

export function applyCorrection(a: Annotation) {
  const correction = a.fact?.result?.correction;
  if (!correction) return;
  const editor = ed();
  // The correction rewrites the claim's sentence; replace the claim's span.
  editor.chain().focus().insertContentAt({ from: a.from, to: a.to }, correction, { contentType: "markdown" }).run();
}

/** Add a source to the bibliography and cite it at `pos` (default: cursor). */
export function cite(src: Source, pos?: number) {
  const editor = ed();
  const { meta } = app.get();
  const ref = referenceFromSource(src, meta.references);
  if (!meta.references.some((r) => r.id === ref.id)) app.set({ meta: { ...meta, references: [...meta.references, ref] }, saveState: "dirty" });
  const at = pos ?? editor.state.selection.to;
  editor.chain().focus().insertCitation(ref.id, at).run();
  toast(`Cited “${ref.title.slice(0, 60)}”`);
}

export function citeAfterAnno(src: Source, a: Annotation) {
  cite(src, a.to);
}

// ------------------------------------------------------------------ research

function addResearch(item: ResearchItem) {
  app.set((s) => ({ research: [item, ...s.research], tab: "research" }));
}

function patchResearch(id: string, patch: Partial<ResearchItem>) {
  app.set((s) => ({ research: s.research.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
}

export async function researchSelection(question = "") {
  const editor = ed();
  const { from, to, empty } = editor.state.selection;
  let passage: string;
  let anchor: { from: number; to: number };
  if (!empty) {
    passage = textAt(editor, from, to);
    anchor = { from, to };
  } else {
    const b = blockAt(from);
    if (!b && !question) return toast("Select a passage, or put the cursor in a paragraph.");
    passage = b?.text ?? "";
    anchor = b ? { from: b.pos + 1, to: b.end - 1 } : { from, to };
  }
  const item: ResearchItem = {
    id: uid(),
    kind: "research",
    title: question || passage.slice(0, 80),
    passage,
    anchor,
    status: "running",
  };
  addResearch(item);
  bumpActivity("researching", 1);
  try {
    const research = await api.research(docContext(), passage, question);
    research.findings.forEach((f) => rememberSources(f.sources));
    patchResearch(item.id, { status: "done", research });
  } catch (err) {
    patchResearch(item.id, { status: "error", error: (err as Error).message });
  } finally {
    bumpActivity("researching", -1);
  }
}

export async function reviewDocument() {
  const editor = ed();
  const markdown = editor.getMarkdown();
  if (markdown.trim().length < 200) return toast("Write a little more first: there's not much to review yet.");
  const item: ResearchItem = { id: uid(), kind: "docreview", title: "Review of the whole document", passage: "", anchor: null, status: "running" };
  addResearch(item);
  bumpActivity("researching", 1);
  try {
    patchResearch(item.id, { status: "done", review: await api.docReview(docContext(), markdown) });
  } catch (err) {
    patchResearch(item.id, { status: "error", error: (err as Error).message });
  } finally {
    bumpActivity("researching", -1);
  }
}

/** Insert text (Markdown) after a range, as its own paragraph when it is block-ish. */
export function insertAfter(markdown: string, anchor: { from: number; to: number } | null) {
  const editor = ed();
  const pos = anchor ? anchor.to : editor.state.selection.to;
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  const end = $pos.depth > 0 ? $pos.after(1) : pos;
  editor.chain().focus().insertContentAt(end, markdown, { contentType: "markdown" }).run();
}

/** Append a sentence to the end of the anchor's paragraph. */
export function appendToParagraph(text: string, anchor: { from: number; to: number } | null) {
  const editor = ed();
  const pos = anchor ? anchor.to : editor.state.selection.to;
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  const end = $pos.parent.isTextblock ? $pos.end() : pos;
  editor.chain().focus().insertContentAt(end, ` ${text.trim()}`, { contentType: "markdown" }).run();
}

// ------------------------------------------------------------------ proposals (transforms)

let proposalCtl: AbortController | null = null;

export async function propose(instruction: string, label: string, opts: { replace?: boolean } = {}) {
  const editor = ed();
  const { from, to, empty } = editor.state.selection;
  const replace = opts.replace ?? !empty;
  const selection = empty ? "" : textAt(editor, from, to);
  const coords = editor.view.coordsAtPos(to);
  proposalCtl?.abort();
  const ctl = (proposalCtl = new AbortController());
  const id = uid();
  app.set({
    proposal: {
      id,
      label,
      instruction,
      text: "",
      status: "streaming",
      from,
      to,
      replace,
      top: coords.bottom + window.scrollY + 8,
      left: coords.left,
    },
  });
  const update = (patch: Partial<NonNullable<ReturnType<typeof app.get>["proposal"]>>) => {
    const p = app.get().proposal;
    if (p?.id === id) app.set({ proposal: { ...p, ...patch } });
  };
  const around = surroundings(editor.state.doc, from, to);
  try {
    await stream(
      "/api/transform",
      {
        context: docContext(),
        instruction,
        selection: selection ? selectionMarkdown(editor, from, to) : "",
        before: around.before,
        after: around.after,
      },
      (e) => {
        if (e.type === "text") update({ text: (app.get().proposal?.text ?? "") + e.text });
      },
      ctl.signal,
    );
    const raw = (app.get().proposal?.text ?? "").trim();
    // Only an in-place edit of part of a paragraph can collide with the words around it.
    const text = replace && selection ? trimOverlap(raw, around.inBefore, around.inAfter) : raw;
    update({ status: "done", text });
  } catch (err) {
    if (!ctl.signal.aborted) update({ status: "error", error: (err as Error).message });
  }
}

function selectionMarkdown(editor: Editor, from: number, to: number) {
  try {
    const slice = editor.state.doc.slice(from, to);
    const json = { type: "doc", content: slice.content.toJSON() ?? [] };
    const md = editor.markdown?.serialize(json);
    return md?.trim() || textAt(editor, from, to);
  } catch {
    return textAt(editor, from, to);
  }
}

export function acceptProposal(how: "replace" | "insert") {
  const p = app.get().proposal;
  if (!p || !p.text.trim()) return;
  const editor = ed();
  const text = p.text.trim();
  const inline = !/\n\s*\n/.test(text) && !/^(#|[-*+] |\d+\. |>|```|\$\$|\|)/m.test(text);
  if (how === "replace" && p.from !== p.to) {
    editor.chain().focus().insertContentAt({ from: p.from, to: p.to }, text, { contentType: "markdown" }).run();
  } else if (inline && p.from === p.to) {
    editor.chain().focus().insertContentAt(p.to, text, { contentType: "markdown" }).run();
  } else {
    insertAfter(text, { from: p.from, to: p.to });
  }
  closeProposal();
}

export function closeProposal() {
  proposalCtl?.abort();
  app.set({ proposal: null });
}

export const PRESETS: { id: string; label: string; instruction: string; needsSelection: boolean }[] = [
  { id: "improve", label: "Improve", instruction: "Improve this text: clearer, tighter and more precise, keeping the meaning and the author's voice.", needsSelection: true },
  { id: "simplify", label: "Simplify", instruction: "Rewrite this so a newcomer to the field can follow it, without losing accuracy.", needsSelection: true },
  { id: "formalize", label: "Formalize", instruction: "Rewrite this in a more formal, rigorous register suitable for publication.", needsSelection: true },
  { id: "concise", label: "Shorten", instruction: "Make this substantially more concise without losing information.", needsSelection: true },
  { id: "expand", label: "Expand", instruction: "Expand this with more detail, reasoning and a concrete example where useful.", needsSelection: true },
  { id: "example", label: "Add example", instruction: "Write a short, concrete, accurate example that illustrates this point, to follow it.", needsSelection: true },
  { id: "math", label: "To LaTeX", instruction: "Express this as mathematical notation in LaTeX ($…$ inline or $$…$$ display), with a sentence of prose if needed.", needsSelection: true },
  { id: "table", label: "To table", instruction: "Restructure this information as a Markdown table, with a one-line lead-in sentence if needed.", needsSelection: true },
  { id: "continue", label: "Continue writing", instruction: "Continue the document from the cursor with the next paragraph, matching its voice, register and argument. Write only what comes next.", needsSelection: false },
];
