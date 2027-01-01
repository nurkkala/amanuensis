import { leavingPassage } from "./navigation";
import {access} from "./privacy";
import { EditorialQueue } from "./editorial";
import { closeHistory } from "@tiptap/pm/history";
import { PRESETS } from "./presets";
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { capital, counted, inWords } from "../../shared/counts";
import type { FactCheck, Source } from "../../shared/schemas";
import { annoState, dispatchAnno, textAt, type Annotation } from "../editor/annotations";
import { allBlocks, anchor, blockText, locate, reviewableBlocks, surroundings, textBefore, trimNext, trimOverlap, type BlockText } from "../editor/textmap";
import { api, stream } from "./api";
import { app, bumpActivity, documentSignal, docContext, editorRef, rememberSources, toast, type Proposal, type ResearchItem } from "./app";
import { isLibraryUrl } from "../../shared/library";
import { keepBefore } from "./saving";
import { citeLibrarySource, wantsLibrary, withLibraryCitations } from "./library";
import { citeSource } from "./references";
import { allowed, noteChoice } from "./checkup";
import { authorText } from "./models";
import { acceptedChange, changedSentences, dismissal, sentences, touches, unsettled } from "./settled";
import { dropped, listLost, type Detail } from "./rewrite";
import { uid } from "./store";
export { PRESETS,presetsFor,type Preset } from "./presets";
// Amanuensis itself: watches the document, reviews settled paragraphs, checks
// claims, researches, and turns the author's requests into proposals.

class Watcher {
  private editor: Editor | null = null;
  private read = new Set<string>();
  private facts = new Map<string, FactCheck>();
  private factQueue: string[] = [];
  private factsRunning = 0;
  readonly queue = new EditorialQueue(
    (block, locate, signal, force, edited) => this.review(block, locate, signal, force, edited),
    () => this.read.clear(),
  );

  attach(editor: Editor) {
    this.editor = editor;
    this.factQueue = [];
    this.facts.clear();
    this.read.clear();
    this.queue.attach(editor);
  }

  detach() {
    this.queue.detach();
    this.factQueue = [];
    this.editor = null;
  }

  onEdit() { this.queue.onEdit(); }
  onSelection() { this.queue.onSelection(); }

  keepReviewed(edit: () => void) {
    this.queue.keepReviewed(edit, (before, after) => {
      if (sentences(before).some((s) => this.read.has(s.text))) this.markRead(after);
    });
  }

  private markRead(text: string) {
    for (const s of sentences(text)) this.read.add(s.text);
  }

  private async review(b: BlockText, find: () => BlockText | undefined, signal: AbortSignal, force: boolean, edited: boolean) {
    const editor = this.editor;
    if (!editor) return;
    bumpActivity("reviewing", 1);
    try {
      const before = textBefore(editor.state.doc, b.pos);
      // Asked for by the author, it's a full review; otherwise a second look keeps to what has changed.
      const changed = force || !edited ? null : changedSentences(b.text, this.read);
      const { accepted, dismissed } = app.get();
      const settled = { dismissed: dismissed.filter(item=>!item.startsWith("desk:")).slice(-30), accepted: accepted.slice(-30).map(({ was, now }) => ({ was, now })), changed: changed?.map((s) => s.text) };
      const result = await api.review(docContext(), b.text, before, settled, signal);
      if (signal.aborted || this.editor !== editor) return;
      // Find the block again: it may have moved, or changed (then it'll be reviewed again).
      const current = find();
      if (!current) return;
      this.markRead(b.text);
      const now = Date.now();
      const annos: Annotation[] = [];
      const fresh = (quote: string) => !changed || touches(current.text, quote, changed);
      // Read again: the author may have decided something while the review was under way.
      for (const s of unsettled(allowed(result.suggestions), current.text, app.get().accepted, app.get().dismissed)) {
        if (s.severity !== "important" && !fresh(s.quote)) continue;
        const r = range(anchor(current, s.quote));
        if (r) annos.push({ id: uid(), ...r, text: textAt(editor, r.from, r.to), type: "suggestion", suggestion: s, author: result.author, createdAt: now });
      }
      const watch = app.get().settings?.watch;
      const mode = watch?.mode;
      // Neither opening a document nor requesting an editorial pass starts web research.
      const autoFactCheck = edited && watch?.autoFactCheck && access.get().ask;
      const checks: string[] = [];
      for (const c of result.claims) {
        const r = fresh(c.quote) && range(anchor(current, c.quote));
        if (!r) continue;
        const cached = this.facts.get(c.claim);
        const anno: Annotation = {
          id: uid(),
          ...r,
          text: textAt(editor, r.from, r.to),
          type: "claim",
          claim: c,
          fact: cached ? { status: "done", result: cached } : undefined,
          author: result.author,
          createdAt: now,
        };
        annos.push(anno);
        const worth = c.checkworthiness === "high" || (mode === "active" && c.checkworthiness === "medium");
        if (!cached && autoFactCheck && worth) checks.push(anno.id);
      }
      if (changed) {
        // Notes on the sentences that haven't changed still stand.
        const spans = changed.map((s) => ({ from: current.map[s.from], to: current.map[s.to - 1] + 1 }));
        const old = annoState(editor).annos.filter((a) => a.type === "suggestion" && a.from >= current.pos && a.to <= current.end);
        const gone = old.filter((a) => spans.some((s) => a.from < s.to && a.to > s.from));
        const standing = old.filter((a) => !gone.includes(a));
        dispatchAnno(editor, { type: "remove", ids: gone.map((a) => a.id) });
        dispatchAnno(editor, { type: "add", annos: annos.filter((n) => n.type !== "suggestion" || !standing.some((a) => a.from < n.to && a.to > n.from)) });
      } else dispatchAnno(editor, { type: "add", annos, replaceRange: { from: current.pos, to: current.end } });
      // Duplicate ranges retain their existing annotation and author decision.
      const added = annoState(editor).annos;
      for (const id of checks) if (added.some((a) => a.id === id)) this.queueFact(id);
      this.pumpFacts();
    } finally {
      bumpActivity("reviewing", -1);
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
      const signal = documentSignal();
      const result = await api.factCheck(docContext(), anno.claim.claim, anno.text, signal);
      if (signal.aborted || !annoState(editor).annos.some(a => a.id === id && a.text === anno.text)) return;
      this.facts.set(anno.claim.claim, result);
      rememberSources(result.sources);
      if (this.editor === editor) dispatchAnno(editor, { type: "update", id, patch: { previousFact: undefined, fact: { status: "done", result } } });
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

export function confirmClaim(id: string, confirmed: boolean) {
  const editor = editorRef.current;
  const a = editor && annoState(editor).annos.find((a) => a.id === id);
  if (!editor || !a?.claim || (confirmed && a.fact && a.fact.status !== "error")) return;
  dispatchAnno(editor, {
    type: "update",
    id,
    patch: { confirmedAt: confirmed ? Date.now() : undefined, ...(confirmed && { fact: undefined }) },
  });
}

const range = (a: { from: number; to: number } | null) => a && { from: a.from, to: a.to };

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
  watcher.queue.now("Paragraph", [{from:b.pos,to:b.end}]);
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
  watcher.checkNow(annoState(editor).annos.find(a => a.type === "claim" && a.from === from && a.to === to)?.id ?? anno.id);
  app.set({ tab: "margin" });
}

/**
 * Make a change that Amanuensis suggested. It counts as settled: the paragraph isn't reviewed again for it,
 * and later reviews may not undo it.
 */
function settle(editor: Editor, a: Annotation, edit: () => void) {
  const around = () => {
    const $at = editor.state.doc.resolve(a.from);
    return $at.depth ? blockText($at.node(1), $at.before(1)) : null;
  };
  const old = around();
  const size = editor.state.doc.content.size;
  // A claim goes when its text changes. One that only has its wording changed inside it still stands.
  const claims = annoState(editor).annos.filter((c) => c.type === "claim" && c.id !== a.id && c.from <= a.from && c.to >= a.to);
  watcher.keepReviewed(edit);
  const now = around();
  const at = old ? old.map.indexOf(a.from) : -1;
  const change = old && now && acceptedChange(old.text, now.text, at, old.text.slice(at, old.map.findLastIndex((p) => p < a.to) + 1));
  if (!change) return;
  app.set((s) => ({ accepted: [...s.accepted, change] }));
  const grown = editor.state.doc.content.size - size;
  const digits = (s: string) => s.match(/\d/g)?.join("") ?? "";
  const kept = claims.flatMap((c): Annotation[] => {
    const to = c.to + grown;
    const text = to > c.from ? textAt(editor, c.from, to) : "";
    // With other numbers in it, what was found about the claim no longer holds.
    return text.trim() && digits(text) === digits(c.text) ? [{ ...c, to, text }] : [];
  });
  if (kept.length) dispatchAnno(editor, { type: "add", annos: kept });
}

/** Why the words a note quotes can't be replaced where the note is, or null if they can. */
export function unplaced(editor: Editor, a: Annotation): "changed" | "ambiguous" | "splits" | null {
  const quote = (a.suggestion ?? a.claim)?.quote ?? "";
  if (a.to > editor.state.doc.content.size || textAt(editor, a.from, a.to) !== a.text) return "changed";
  // Selected by the author: the range is what they chose.
  if (a.claim && quote === a.text) return null;
  const $at = editor.state.doc.resolve(a.from);
  const block = $at.depth ? blockText($at.node(1), $at.before(1)) : null;
  if (!block) return "changed";
  const inside = [...block.map.keys()].filter((i) => block.map[i] >= a.from && block.map[i] < a.to);
  const source = inside.map((i) => block.text[i]).join("");
  if (source === quote) return null;
  const at = anchor({ ...block, text: source, map: inside.map((i) => block.map[i]) }, quote);
  return at ? (at.kind === "found" ? "splits" : at.kind) : "changed";
}

export const UNPLACED = {
  ambiguous: "These words occur here more than once. Change the right ones yourself.",
  splits: "These words are part of a formula, citation or other item. Open it to change them.",
};

const isMarkup = (text: string) => /[$*`_[\]]/.test(text);

/** What a replacement for a note's words would take out of the text: links, citations, formulas. */
export function lostBy(editor: Editor, a: Annotation, replacement: string): Detail[] {
  const { state } = editor;
  const { tr } = state;
  const markup = isMarkup(replacement);
  // Plain text keeps a link that it is typed inside; Markdown takes the place of what was there.
  if (markup) tr.replaceWith(a.from, a.to, state.schema.text("x"));
  else if (replacement) tr.insertText(replacement, a.from, a.to);
  else tr.delete(a.from, a.to);
  const before = selectionMarkdown(editor, a.from, a.to);
  const after = tr.mapping.map(a.to) > a.from ? sliceMarkdown(editor, tr.doc, a.from, tr.mapping.map(a.to)) : "";
  return dropped(before, markup ? `${after}\n\n${replacement}` : after);
}

export function applySuggestion(a: Annotation) {
  const editor = ed();
  const s = a.suggestion;
  if (!s) return;
  const why = unplaced(editor, a);
  if (why === "changed") return toast("That text has changed since the suggestion was made.");
  if (why) return toast(UNPLACED[why]);
  const markup = isMarkup(s.replacement);
  settle(editor, a, () => {
    if (markup) {
      editor.chain().focus().insertContentAt({ from: a.from, to: a.to }, s.replacement, { contentType: "markdown" }).run();
    } else {
      editor.chain().focus().command(({ tr }) => {
        if (s.replacement) tr.insertText(s.replacement, a.from, a.to);
        else tr.delete(a.from, a.to);
        return true;
      }).run();
    }
  });
  dispatchAnno(editor, { type: "remove", ids: [a.id] });
  noteChoice(s, "accepted");
}

/** Answer the author's reply to a margin note, changing or withdrawing the note if they're right. */
export async function replyToNote(a: Annotation, message: string) {
  const editor = ed();
  const s = a.suggestion;
  if (!s || !message.trim() || a.replying) return;
  const thread = [...(a.thread ?? []), { role: "user" as const, content: message.trim() }];
  const update = (patch: Partial<Annotation>) => dispatchAnno(editor, { type: "update", id: a.id, patch });
  update({ thread, replying: true, replyError: undefined });
  const { doc } = editor.state;
  const $at = doc.resolve(a.from);
  const passage = $at.depth ? textAt(editor, $at.start(1), $at.end(1)) : a.text;
  try {
    const r = await api.noteReply({ context: docContext(), passage, quote: s.quote, replacement: s.replacement, explanation: s.explanation, thread });
    if (editor.isDestroyed) return;
    const changed = r.outcome === "change" && r.replacement.trim() && r.replacement !== s.quote;
    update({ thread: [...thread, { role: "assistant", content: r.reply }], replying: false, withdrawn: r.outcome === "withdraw", ...(changed ? { suggestion: { ...s, replacement: r.replacement } } : {}) });
  } catch (err) {
    if (!editor.isDestroyed) update({ thread: a.thread, replying: false, replyError: (err as Error).message });
  }
}

export function dismiss(a: Annotation) {
  if (a.suggestion) app.set((s) => ({ dismissed: [...s.dismissed, dismissal(a.suggestion!)] }));
  dispatchAnno(ed(), { type: "remove", ids: [a.id] });
  if (a.suggestion) noteChoice(a.suggestion, "dismissed");
}

export function focusAnno(a: Annotation) {
  const editor = ed();
  const note = annoState(editor).annos.find(n => n.id === a.id);
  if (!note || textAt(editor, note.from, note.to) !== note.text) return;
  const { from, to } = note;
  if (editor.state.selection.from !== from || editor.state.selection.to !== to) leavingPassage();
  // The card is already open. Keep its controls available without a second popover.
  dispatchAnno(editor, { type: "active", id: null });
  editor.commands.setTextSelection({ from, to });
  const mark = editor.view.dom.querySelector(`[data-anno="${CSS.escape(note.id)}"]`);
  const node = mark ?? editor.view.domAtPos(from).node;
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  (node instanceof Element ? node : node.parentElement)?.scrollIntoView({
    block: "center", behavior: reduced ? "instant" : "smooth",
  });
}

export function applyCorrection(a: Annotation) {
  const correction = a.fact?.result?.correction;
  if (!correction) return;
  const editor = ed();
  const why = unplaced(editor, a);
  if (why) return toast(why === "changed" ? "That text has changed since the claim was checked." : UNPLACED[why]);
  // The correction rewrites the claim's sentence; replace the claim's span.
  settle(editor, a, () => editor.chain().focus().insertContentAt({ from: a.from, to: a.to }, withLibraryCitations(correction), { contentType: "markdown" }).run());
}

/** Add a source to the bibliography and cite it at `pos` (default: cursor). */
export function cite(src: Source, pos?: number) {
  return isLibraryUrl(src.url) ? citeLibrarySource(src, pos) : citeSource(src, pos);
}

export function citeAfterAnno(src: Source, a: Annotation) {
  return cite(src, a.to);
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
    const signal = documentSignal();
    const research = await api.research(docContext(), passage, question, signal);
    if (signal.aborted) return;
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
    patchResearch(item.id, { status: "done", review: await api.docReview(docContext(), markdown, documentSignal()) });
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
  editor.chain().focus().insertContentAt(end, withLibraryCitations(markdown), { contentType: "markdown" }).run();
}

/** Append a sentence to the end of the anchor's paragraph. */
export function appendToParagraph(text: string, anchor: { from: number; to: number } | null) {
  const editor = ed();
  const pos = anchor ? anchor.to : editor.state.selection.to;
  const $pos = editor.state.doc.resolve(Math.min(pos, editor.state.doc.content.size));
  const end = $pos.parent.isTextblock ? $pos.end() : pos;
  editor.chain().focus().insertContentAt(end, ` ${withLibraryCitations(text.trim())}`, { contentType: "markdown" }).run();
}

// ------------------------------------------------------------------ proposals (transforms)

let proposalCtl: AbortController | null = null;

/** The top-level block that a position is in, or else the one before it (the first, at the very start). */
function blockBeside(doc: PMNode, pos: number): PMNode | null {
  const $pos = doc.resolve(Math.min(pos, doc.content.size));
  return $pos.depth ? $pos.node(1) : ($pos.nodeBefore ?? $pos.nodeAfter);
}

export async function propose(instruction: string, label: string, opts: { onApplied?: Proposal["onApplied"]; replace?: boolean; range?: { from: number; to: number }; insertAt?: number; finish?: (text: string) => string; backend?: string; /** Whole blocks to work on, together, in place of the selection. */ blocks?: { from: number; to: number }[] } = {}) {
  const editor = ed();
  const runs = opts.blocks;
  if (opts.range) editor.chain().setTextSelection(opts.range).run();
  const { from, to, empty } = runs?.length ? { ...runs[0], empty: false } : editor.state.selection;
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
      insertAt: opts.insertAt,
      beside: replace ? undefined : blockBeside(editor.state.doc, opts.insertAt ?? to),
      onApplied: opts.onApplied,
      blocks: !!runs?.length,
      also: runs && runs.length > 1 ? runs.slice(1) : undefined,
      finish: opts.finish,
      backend: opts.backend,
      top: coords.bottom + window.scrollY + 8,
      left: coords.left,
    },
  });
  const update = (patch: Partial<NonNullable<ReturnType<typeof app.get>["proposal"]>>) => {
    const p = app.get().proposal;
    if (p?.id === id) app.set({ proposal: { ...p, ...patch } });
  };
  const around = surroundings(editor.state.doc, from, runs?.at(-1)?.to ?? to);
  const source = runs?.length ? runs.map((r) => selectionMarkdown(editor, r.from, r.to)).join("\n\n") : selection ? selectionMarkdown(editor, from, to) : "";
  const context = docContext();
  const run = async (signal: AbortSignal, previous?: { text: string; asks: string[] }) => {
    let raw = "";
    let made: { by?: string; at?: number } = {};
    await stream(
      "/api/transform",
      { context, instruction, selection: source, before: around.before, after: around.after, placement: replace ? "replace" : "insert", library: wantsLibrary(label), previous, backend: app.get().proposal?.backend },
      (e) => {
        if (e.type === "author") made = { by: authorText(e.author), at: e.author.at };
        if (e.type !== "text" || signal.aborted) return;
        raw += e.text;
        update({ text: raw });
      },
      AbortSignal.any([signal, documentSignal()]),
    );
    raw = raw.trim();
    // Only an in-place edit of part of a paragraph can collide with the words around it.
    const joined = replace && selection && !runs?.length ? trimOverlap(raw, around.inBefore, around.inAfter) : raw;
    const text = replace && selection && !runs?.length && !around.inAfter.trim() ? trimNext(joined, around.after) : joined;
    return { text: opts.finish && text ? opts.finish(text) : text, made };
  };
  const refine = async (ask: string) => {
    const p = app.get().proposal;
    if (p?.id !== id || !ask.trim() || p.status !== "done") return;
    const versions = (p.versions ?? []).slice(0, (p.at ?? 0) + 1);
    const kept = { text: p.text, versions: p.versions, at: p.at };
    const next = (proposalCtl = new AbortController());
    update({ status: "streaming", text: "", refineError: undefined, elsewhere: undefined });
    try {
      const { text, made } = await run(next.signal, { text: kept.text, asks: [...versions.slice(1).map((v) => v.ask), ask.trim()] });
      if (!text.trim()) throw new Error("Nothing came back. Try asking another way.");
      update({ status: "done", text, versions: [...versions, { text, ask: ask.trim(), ...made }], at: versions.length });
    } catch (err) {
      if (!next.signal.aborted) update({ ...kept, status: "done", refineError: (err as Error).message });
    }
  };
  try {
    const { text, made } = await run(ctl.signal);
    update({ status: "done", text, original: replace && source ? source : undefined, versions: [{ text, ask: "", ...made }], at: 0, refine: (ask) => void refine(ask) });
  } catch (err) {
    if (!ctl.signal.aborted) update({ status: "error", error: (err as Error).message });
  }
}

/** Make one section of several. */
export const combineSections = (blocks: { from: number; to: number }[]) =>
  propose("Combine these sections into one, under a single heading at the level of the first. Keep everything that is distinct, and say each thing once.", "Combine", { blocks });

const patchProposal = (id: string, patch: Partial<NonNullable<ReturnType<typeof app.get>["proposal"]>>) => {
  const p = app.get().proposal;
  if (p?.id === id) app.set({ proposal: { ...p, ...patch } });
};

/** Use another model for this card's next requests. */
export function pickForProposal(backend: string) {
  const p = app.get().proposal;
  if (p) patchProposal(p.id, { backend });
}

/** The author's own change to the proposed text. */
export function editProposal(text: string) {
  const p = app.get().proposal;
  if (!p?.versions) return;
  patchProposal(p.id, { text, elsewhere: undefined, versions: p.versions.map((v, i) => (i === p.at ? { ...v, text } : v)) });
}

export function showVersion(at: number) {
  const p = app.get().proposal;
  const v = p?.versions?.[at];
  if (p && v) patchProposal(p.id, { at, text: v.text, elsewhere: undefined, refineError: undefined });
}

/** Where the words of a matching change are now: once in the document, and outside the passage being rewritten. */
export function placeElsewhere(old: string, p: { from: number; to: number; also?: { from: number; to: number }[] }) {
  const found = allBlocks(ed().state.doc).flatMap((b) => {
    const r = anchor(b, old);
    return r ? [r] : [];
  });
  return found.length === 1 && found[0].kind === "found" && [p, ...(p.also ?? [])].every((r) => found[0].to <= r.from || found[0].from >= r.to) ? range(found[0]) : null;
}

/** Look for places that should change along with the rewrite. */
export async function findElsewhere() {
  const p = app.get().proposal;
  if (!p?.original || p.status !== "done") return;
  const { id, text } = p;
  const mine = () => app.get().proposal?.id === id && app.get().proposal?.text === text;
  patchProposal(id, { elsewhere: { status: "running", edits: [] } });
  try {
    // Without the passage itself, or small models find their "matches" in it.
    const document = allBlocks(ed().state.doc)
      .map((b) => {
        const kept = (test: (at: number) => boolean) => [...b.map.keys()].filter((i) => test(b.map[i])).map((i) => b.text[i]).join("");
        const [head, tail] = [kept((at) => at < p.from), kept((at) => at >= p.to)];
        return head.length + tail.length === b.text.length ? b.text : `${head}[…]${tail}`;
      })
      .join("\n\n");
    const { edits } = await api.elsewhere(docContext(), document, p.original, text, proposalCtl?.signal, p.backend);
    // The model's quotes are only trusted where the document really has them, once.
    const now = app.get().proposal;
    if (now && mine()) patchProposal(id, { elsewhere: { status: "done", edits: edits.filter((e) => e.old.trim() && e.old !== e.new && placeElsewhere(e.old, now)).map((e) => ({ ...e, keep: false })) } });
  } catch (err) {
    if (mine()) patchProposal(id, { elsewhere: { status: "error", edits: [], error: (err as Error).message } });
  }
}

export function keepElsewhere(index: number, keep: boolean, text?: string) {
  const p = app.get().proposal;
  if (p?.elsewhere) patchProposal(p.id, { elsewhere: { ...p.elsewhere, edits: p.elsewhere.edits.map((e, i) => (i === index ? { ...e, keep, new: text ?? e.new } : e)) } });
}

export const selectionMarkdown = (editor: Editor, from: number, to: number) => sliceMarkdown(editor, editor.state.doc, from, to);

function sliceMarkdown(editor: Editor, doc: PMNode, from: number, to: number): string {
  const plain = () => doc.textBetween(from, to, "\n", "\uFFFC");
  try {
    const json = { type: "doc", content: doc.slice(from, to).content.toJSON() ?? [] };
    return editor.markdown?.serialize(json)?.trim() || plain();
  } catch {
    return plain();
  }
}

export function acceptProposal(how: "replace" | "insert") {
  const p = app.get().proposal;
  if (!p || !p.text.trim() || !applyProposal(p, how)) return;
  closeProposal();
  p.onApplied?.(p);
}

/** Commit exactly this change. The caller advances or closes the review. */
export function applyProposal(p: Proposal, how: "replace" | "insert") {
  const editor = ed();
  if (how === "insert" && p.beside !== undefined) {
    // The place follows edits elsewhere. An edit right here may have made the new text unfit.
    const now = blockBeside(editor.state.doc, p.insertAt ?? p.to);
    if (p.beside ? !now?.eq(p.beside) : now) return toast("The text at the insertion point changed. Choose a new insertion point and try again.");
  }
  if (how === "replace" && p.original !== undefined) {
    if ([p,...(p.also??[])].some(r=>r.to>editor.state.doc.content.size)) return toast("The passage moved. Select it again.");
    const current = [p, ...(p.also ?? [])].map(r => selectionMarkdown(editor, r.from, r.to)).join("\n\n");
    if (current !== p.original) return toast("This passage changed. Review the new text and try again.");
  }
  const text = withLibraryCitations(p.text.trim());
  keepBefore(`Before: ${p.label}`, Math.max(text.length, p.to - p.from));
  const inline = !/\n\s*\n/.test(text) && !/^(#|[-*+] |\d+\. |>|```|\$\$|\|)/m.test(text);
  if (how === "insert" && p.insertAt !== undefined) {
    editor.chain().focus().insertContentAt(p.insertAt, text, { contentType: "markdown" }).run();
  } else if (how === "replace" && (p.from !== p.to || p.blocks)) {
    // The rewrite and its matching changes go in as one step, last first so that places stay right.
    const others = (p.elsewhere?.edits ?? []).filter((e) => e.keep).map((e) => ({ at: placeElsewhere(e.old, p), text: e.new }));
    const edits = [{ at: { from: p.from, to: p.to } as { from: number; to: number } | null, text }, ...(p.also ?? []).map((at) => ({ at, text: "" })), ...others].flatMap((e) => (e.at ? [{ from: e.at.from, to: e.at.to, text: e.text }] : [])).sort((a, b) => b.from - a.from);
    const changed = edits.length - 1 - (p.also?.length ?? 0);
    const chain = editor.chain().focus().command(({ tr }) => {
      closeHistory(tr);
      return true;
    });
    for (const e of edits) {
      if (e.text) chain.insertContentAt({ from: e.from, to: e.to }, e.text, { contentType: "markdown" });
      else chain.deleteRange({ from: e.from, to: e.to });
    }
    if (!chain.run()) return toast("Could not apply this change. Check the passage and try again.");
    if (others.length) toast(`Changed here and in ${counted(changed, "other place")}.${changed < others.length ? ` ${capital(inWords(others.length - changed))} no longer matched and ${others.length - changed === 1 ? "was" : "were"} left alone.` : ""}`);
  } else if (inline && p.from === p.to) {
    editor.chain().focus().insertContentAt(p.to, text, { contentType: "markdown" }).run();
  } else {
    insertAfter(text, { from: p.from, to: p.to });
  }
  return true;
}

export function closeProposal() {
  proposalCtl?.abort();
  app.set({ proposal: null });
}

/**
 * The section around a position: from its heading to the next heading of the same or
 * higher level. With no heading above, the whole document up to the first heading
 * (or all of it).
 */
export function sectionAt(editor: Editor, pos: number): { from: number; to: number; headingEnd: number | null } {
  const doc = editor.state.doc;
  const blocks: { pos: number; end: number; level: number }[] = [];
  doc.forEach((node, offset) => blocks.push({ pos: offset, end: offset + node.nodeSize, level: node.type.name === "heading" ? (node.attrs.level as number) : 0 }));
  let i = blocks.findIndex((b) => pos >= b.pos && pos <= b.end);
  if (i < 0) i = blocks.length - 1;
  let h = i;
  while (h >= 0 && blocks[h].level === 0) h--;
  if (h < 0) {
    // No heading above: everything before the first heading, or the whole document.
    const next = blocks.findIndex((b) => b.level > 0);
    const end = next > 0 ? blocks[next - 1].end : doc.content.size;
    return { from: 0, to: end, headingEnd: null };
  }
  const level = blocks[h].level;
  let j = h + 1;
  while (j < blocks.length && !(blocks[j].level > 0 && blocks[j].level <= level)) j++;
  return { from: blocks[h].pos, to: blocks[j - 1].end, headingEnd: blocks[h].end };
}

/** Presets that need more than a fixed instruction. */
export const presetHandlers: Record<string, () => unknown> = {};

/** Run a preset on the selection, or (for section presets) on the section around the cursor. */
export function runPreset(id: string) {
  const p = PRESETS.find((x) => x.id === id);
  if (!p) return;
  if (presetHandlers[id]) return presetHandlers[id]();
  const editor = ed();
  const sel = editor.state.selection;
  if (!p.section) return propose(p.instruction, p.label, p.needsSelection && p.place !== "after" ? {} : { replace: false });
  const sec = sel.empty ? sectionAt(editor, sel.from) : null;
  const range = sec ? { from: Math.max(1, sec.from + 1), to: Math.max(1, sec.to - 1) } : { from: sel.from, to: sel.to };
  if (range.to - range.from < 2) return toast("There's nothing here to work from yet.");
  let insertAt: number | undefined;
  if (p.place === "section-start") {
    if (sec) insertAt = sec.headingEnd ?? 0;
    else insertAt = editor.state.doc.resolve(range.from).before(1);
  }
  if(id==="lab"){
    const level=Math.min(6,1+(sec?.headingEnd?editor.state.doc.nodeAt(sec.from)?.attrs.level??1:1));
    return propose(p.instruction,p.label,{replace:false,range,insertAt:sec?.to,finish:text=>{
      const match=/^#+[ \t]+(.+)/.exec(text.trim());
      const title=match?.[1].replace(/^Lab(?: \d+)?[:. –—-]+/i,"").replace(/\s*\{[^{}]*\}\s*$/,"").trim()||"Hands-on activity";
      const body=match?text.trim().slice(match[0].length).trim():text.trim();
      return "#".repeat(level)+" "+title+" {.lab}\n\n"+body;
    }});
  }
  return propose(p.instruction, p.label, { replace: false, range, insertAt });
}

// ------------------------------------------------------------------ curriculum alignment

export async function checkAlignment() {
  const editor = ed();
  const markdown = editor.getMarkdown();
  if (markdown.trim().length < 200) return toast("Write a little more first: there's not much to check yet.");
  const item: ResearchItem = { id: uid(), kind: "alignment", title: "Alignment check", passage: "", anchor: null, status: "running" };
  addResearch(item);
  bumpActivity("researching", 1);
  try {
    patchResearch(item.id, { status: "done", alignment: await api.alignment(docContext(), markdown) });
  } catch (err) {
    patchResearch(item.id, { status: "error", error: (err as Error).message });
  } finally {
    bumpActivity("researching", -1);
  }
}

/** Find a verbatim quote in the document (falling back to a looser match). */
export function findQuote(quote: string): { from: number; to: number } | null {
  const q = quote.trim().replace(/^["“]|["”]$/g, "");
  if (!q) return null;
  const blocks = allBlocks(ed().state.doc);
  const plain = q.replace(/[`*_]/g, "");
  for (const b of blocks) {
    const r = locate(b, q) ?? locate(b, plain);
    if (r) return r;
  }
  const norm = (s: string) => s.toLowerCase().replace(/[*_`]/g, "").replace(/\s+/g, " ");
  const nq = norm(q);
  for (const b of blocks) {
    const idx = norm(b.text).indexOf(nq.slice(0, 40));
    if (idx >= 0) return { from: b.pos + 1, to: b.pos + 1 };
  }
  return null;
}

export function jumpTo(quote: string) {
  const editor = ed();
  const r = findQuote(quote);
  if (!r) return toast("Couldn't find that passage; it may have changed.");
  leavingPassage();
  editor.chain().focus().setTextSelection(r).run();
  const dom = editor.view.domAtPos(r.from).node;
  (dom.nodeType === 3 ? dom.parentElement : (dom as HTMLElement))?.scrollIntoView({ block: "center", behavior: "smooth" });
}

/** Replace an outcome's wording in the document with a measurable rewrite. */
export function rewriteOutcome(outcome: string, rewrite: string) {
  const editor = ed();
  const blocks = allBlocks(editor.state.doc);
  const q = outcome.trim().replace(/^["“]|["”]$/g, "");
  const places = (quote: string) => blocks.flatMap((b) => anchor(b, quote) ?? []);
  const exact = places(q);
  const found = exact.length ? exact : places(q.replace(/[`*_]/g, ""));
  if (!found.length) return toast("Couldn't find that outcome in the text; copy the new wording instead.");
  if (found.length > 1 || found[0].kind !== "found") return toast("Those words are in the text more than once, or inside a formula or citation. Copy the new wording instead.");
  const { from, to } = found[0];
  const was = selectionMarkdown(editor, from, to);
  editor.chain().focus().insertContentAt({ from, to }, rewrite).run();
  const lost = dropped(was, rewrite);
  toast(lost.length ? `Outcome reworded without its ${listLost(lost)}. ⌘Z undoes it.` : "Outcome reworded.");
}
