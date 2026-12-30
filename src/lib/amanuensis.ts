// Amanuensis itself: watches the document, reviews settled paragraphs, checks
// claims, researches, and turns the author's requests into proposals.
import type { Editor } from "@tiptap/core";
import { capital, counted, inWords } from "../../shared/counts";
import type { FactCheck, Source, WritingMode } from "../../shared/schemas";
import { annoState, dispatchAnno, textAt, type Annotation } from "../editor/annotations";
import { allBlocks, blockText, locate, reviewableBlocks, surroundings, textBefore, trimNext, trimOverlap, type BlockText } from "../editor/textmap";
import { api, stream } from "./api";
import { app, bumpActivity, docContext, editorRef, rememberSources, reportError, toast, type ResearchItem } from "./app";
import { isLibraryUrl } from "../../shared/library";
import { keepBefore } from "./saving";
import { citeLibrarySource, wantsLibrary, withLibraryCitations } from "./library";
import { citeSource } from "./references";
import { allowed, noteChoice } from "./checkup";
import { authorText } from "./models";
import { acceptedChange, changedSentences, dismissal, sentences, touches, unsettled } from "./settled";
import { hash, uid } from "./store";

const MIN_CHARS = 40;
const SETTLED = /[.!?:;)\]"'”’]\s*$/;

class Watcher {
  private editor: Editor | null = null;
  private reviewed = new Set<string>();
  /** Sentences that a review has read, so that a second look keeps to what has changed. */
  private read = new Set<string>();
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
    this.read.clear();
    for (const b of reviewableBlocks(editor.state.doc)) this.reviewed.add(hash(b.text));
  }

  detach() {
    this.abortAll();
    this.editor = null;
  }

  /** Run an edit of Amanuensis's own (a suggestion accepted, a spelling made consistent) without having the changed paragraphs reviewed again. */
  keepReviewed(edit: () => void) {
    const blocks = () => (this.editor ? reviewableBlocks(this.editor.state.doc).map((b) => b.text) : []);
    const before = blocks();
    edit();
    const after = blocks();
    if (after.length !== before.length) return;
    after.forEach((text, i) => {
      if (text === before[i] || !this.reviewed.has(hash(before[i]))) return;
      this.reviewed.add(hash(text));
      if (sentences(before[i]).some((s) => this.read.has(s.text))) this.markRead(text);
    });
  }

  private markRead(text: string) {
    for (const s of sentences(text)) this.read.add(s.text);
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
      // Asked for by the author, it's a full review; otherwise a second look keeps to what has changed.
      const changed = force ? null : changedSentences(b.text, this.read);
      const { accepted, dismissed } = app.get();
      const settled = { dismissed: dismissed.slice(-30), accepted: accepted.slice(-30).map(({ was, now }) => ({ was, now })), changed: changed?.map((s) => s.text) };
      const result = await api.review(docContext(), b.text, before, settled, ctl.signal);
      if (ctl.signal.aborted || this.editor !== editor) return;
      // Find the block again: it may have moved, or changed (then it'll be reviewed again).
      const current = reviewableBlocks(editor.state.doc).find((x) => hash(x.text) === h);
      this.reviewed.add(h);
      this.markRead(b.text);
      if (!current) return;
      const now = Date.now();
      const annos: Annotation[] = [];
      const fresh = (quote: string) => !changed || touches(current.text, quote, changed);
      // Read again: the author may have decided something while the review was under way.
      for (const s of unsettled(allowed(result.suggestions), current.text, app.get().accepted, app.get().dismissed)) {
        if (s.severity !== "important" && !fresh(s.quote)) continue;
        const r = locate(current, s.quote);
        if (r) annos.push({ id: uid(), ...r, text: textAt(editor, r.from, r.to), type: "suggestion", suggestion: s, author: result.author, createdAt: now });
      }
      const { mode, autoFactCheck } = this.settings;
      for (const c of result.claims) {
        const r = fresh(c.quote) && locate(current, c.quote);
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
        if (!cached && autoFactCheck && worth) this.queueFact(anno.id);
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

export function applySuggestion(a: Annotation) {
  const editor = ed();
  const s = a.suggestion;
  if (!s) return;
  if (textAt(editor, a.from, a.to) !== a.text) return toast("That text has changed since the suggestion was made.");
  const markup = /[$*`_[\]]/.test(s.replacement);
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

export async function propose(instruction: string, label: string, opts: { replace?: boolean; range?: { from: number; to: number }; insertAt?: number; finish?: (text: string) => string; backend?: string; /** Whole blocks to work on, together, in place of the selection. */ blocks?: { from: number; to: number }[] } = {}) {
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
  const around = surroundings(editor.state.doc, from, to);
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
      signal,
    );
    raw = raw.trim();
    // Only an in-place edit of part of a paragraph can collide with the words around it.
    const joined = replace && selection ? trimOverlap(raw, around.inBefore, around.inAfter) : raw;
    const text = replace && selection && !around.inAfter.trim() ? trimNext(joined, around.after) : joined;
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
function placeElsewhere(old: string, p: { from: number; to: number; also?: { from: number; to: number }[] }) {
  const found = allBlocks(ed().state.doc).flatMap((b) => {
    const r = locate(b, old);
    return r ? [{ ...r, again: b.text.indexOf(old, b.text.indexOf(old) + 1) >= 0 }] : [];
  });
  return found.length === 1 && !found[0].again && [p, ...(p.also ?? [])].every((r) => found[0].to <= r.from || found[0].from >= r.to) ? found[0] : null;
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
    if (now && mine()) patchProposal(id, { elsewhere: { status: "done", edits: edits.filter((e) => e.old.trim() && e.old !== e.new && placeElsewhere(e.old, now)).map((e) => ({ ...e, keep: true })) } });
  } catch (err) {
    if (mine()) patchProposal(id, { elsewhere: { status: "error", edits: [], error: (err as Error).message } });
  }
}

export function keepElsewhere(index: number, keep: boolean) {
  const p = app.get().proposal;
  if (p?.elsewhere) patchProposal(p.id, { elsewhere: { ...p.elsewhere, edits: p.elsewhere.edits.map((e, i) => (i === index ? { ...e, keep } : e)) } });
}

export function selectionMarkdown(editor: Editor, from: number, to: number) {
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
  const text = withLibraryCitations(p.text.trim());
  keepBefore(`Before: ${p.label}`, Math.max(text.length, p.to - p.from));
  const inline = !/\n\s*\n/.test(text) && !/^(#|[-*+] |\d+\. |>|```|\$\$|\|)/m.test(text);
  if (how === "insert" && p.insertAt !== undefined) {
    editor.chain().focus().insertContentAt(p.insertAt, text, { contentType: "markdown" }).run();
  } else if (how === "replace" && p.from !== p.to) {
    // The rewrite and its matching changes go in as one step, last first so that places stay right.
    const others = (p.elsewhere?.edits ?? []).filter((e) => e.keep).map((e) => ({ at: placeElsewhere(e.old, p), text: e.new }));
    const edits = [{ at: { from: p.from, to: p.to } as { from: number; to: number } | null, text }, ...(p.also ?? []).map((at) => ({ at, text: "" })), ...others].flatMap((e) => (e.at ? [{ from: e.at.from, to: e.at.to, text: e.text }] : [])).sort((a, b) => b.from - a.from);
    const changed = edits.length - 1 - (p.also?.length ?? 0);
    const chain = editor.chain().focus();
    for (const e of edits) {
      if (e.text) chain.insertContentAt({ from: e.from, to: e.to }, e.text, { contentType: "markdown" });
      else chain.deleteRange({ from: e.from, to: e.to });
    }
    chain.run();
    if (others.length) toast(`Changed here and in ${counted(changed, "other place")}.${changed < others.length ? ` ${capital(inWords(others.length - changed))} no longer matched and ${others.length - changed === 1 ? "was" : "were"} left alone.` : ""}`);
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

export interface Preset {
  id: string;
  label: string;
  instruction: string;
  needsSelection: boolean;
  /** Only offered for these kinds of writing. */
  modes?: WritingMode[];
  /** With no selection, work on the section around the cursor (or the whole document). */
  section?: boolean;
  /** Where the result goes: under the section heading, or after the material. */
  place?: "section-start" | "after";
}

export const PRESETS: Preset[] = [
  { id: "improve", label: "Improve", instruction: "Improve this text: clearer, tighter and more precise, keeping the meaning and the author's voice.", needsSelection: true },
  { id: "simplify", label: "Simplify", instruction: "Rewrite this so a newcomer to the field can follow it, without losing accuracy.", needsSelection: true },
  { id: "formalize", label: "Formalize", instruction: "Rewrite this in a more formal, rigorous register suitable for publication.", needsSelection: true },
  { id: "concise", label: "Shorten", instruction: "Make this substantially more concise without losing information.", needsSelection: true },
  { id: "expand", label: "Expand", instruction: "Expand this with more detail, reasoning and a concrete example where useful.", needsSelection: true },
  { id: "example", label: "Add example", instruction: "Write a short, concrete, accurate example that illustrates this point, to follow it.", needsSelection: true, place: "after" },
  { id: "math", label: "To LaTeX", instruction: "Express this as mathematical notation in LaTeX ($…$ inline or $$…$$ display), with a sentence of prose if needed.", needsSelection: true },
  { id: "table", label: "To table", instruction: "Restructure this information as a Markdown table, with a one-line lead-in sentence if needed.", needsSelection: true },
  { id: "outcomes", label: "Learning outcomes", modes: ["curriculum"], needsSelection: false, section: true, place: "section-start", instruction: "" }, // see curriculum.ts
  { id: "assessment", label: "Assessment…", modes: ["curriculum"], needsSelection: false, section: true, place: "after", instruction: "" },
  {
    id: "lab",
    label: "Make it a lab",
    modes: ["curriculum"],
    needsSelection: false,
    section: true,
    place: "after",
    instruction:
      "Turn this material into a hands-on lab exercise the learner can do right after reading it. Use this structure, with headings one level below the section's heading: a title starting \"Lab:\"; a one-line goal; estimated time; \"Before you begin\" (prerequisites, tools with versions, starting state); numbered steps in the imperative, one action each, showing the expected output or result after key steps (code blocks for commands and output); \"Check your work\" (how the learner knows they succeeded); and \"Troubleshooting\" (the two or three most likely mistakes and their fixes). Everything must be doable exactly as written; don't invent tools or commands that don't exist.",
  },
  { id: "continue", label: "Continue writing", instruction: "Continue the document from the cursor with the next paragraph, matching its voice, register and argument. Write only what comes next.", needsSelection: false },
];

/** Presets that apply to the current document's kind of writing. */
export function presetsFor(mode: WritingMode, filter: (p: Preset) => boolean = () => true) {
  return PRESETS.filter((p) => (!p.modes || p.modes.includes(mode)) && filter(p));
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
  editor.chain().focus().setTextSelection(r).run();
  const dom = editor.view.domAtPos(r.from).node;
  (dom.nodeType === 3 ? dom.parentElement : (dom as HTMLElement))?.scrollIntoView({ block: "center", behavior: "smooth" });
}

/** Replace an outcome's wording in the document with a measurable rewrite. */
export function rewriteOutcome(outcome: string, rewrite: string) {
  const r = findQuote(outcome);
  if (!r || r.from === r.to) return toast("Couldn't find that outcome in the text; copy the new wording instead.");
  ed().chain().focus().insertContentAt(r, rewrite).run();
  toast("Outcome reworded.");
}
