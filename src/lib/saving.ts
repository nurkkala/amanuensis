// Ties the open document to its file: loading, saving, noticing outside changes, and
// remembering its notes. The rules themselves are in docsync.ts.
import { createDocument, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { EditorState, TextSelection, type Transaction } from "@tiptap/pm/state";
import type { VersionKind } from "../../shared/safety";
import { annoState, dispatchAnno } from "../editor/annotations";
import { watcher } from "./amanuensis";
import { app, editorRef, reportError, toast } from "./app";
import type { PandocManager } from "../editor/markdown/manager";
import { joinFrontMatter, splitFrontMatter } from "./doc";
import { capture, placeAnnos, restore, saveAnnos } from "./docstate";
import { DocSync, type Theirs } from "./docsync";
import { documentSignal, endVisit } from "./session";
import { draftsFor, dropDraft, landed, putDraft, type Draft } from "./drafts";
import { flatten, relocate } from "./reanchor";
import { safetyApi } from "./safety-api";
import { createStore, uid } from "./store";

/** How often to look for outside changes while the window is in view. */
const LOOK_EVERY = 2500;
/** Browsers let a closing page send at most 64 KB in all. */
const LAST_WORDS = 60_000;

export const safety = createStore<{ conflict: Theirs | null; recovery: Draft | null }>({ conflict: null, recovery: null });

/** True while a document is being put in the editor, so that isn't taken for an edit. */
let placing = false;
export const isPlacing = () => placing;

/**
 * The file's text while it's edited as Markdown, or null. It is what gets saved, exactly as typed;
 * the editor, out of sight, takes it over in one step when that ends or when it's needed.
 */
export const raw = createStore<{ text: string | null }>({ text: null });
/** The raw text that the editor has. */
let settled = "";

export const currentMarkdown = () => raw.get().text ?? editorText();
const editorText = (editor = editorRef.current) => (editor ? joinFrontMatter(app.get().meta, editor.getMarkdown()) : "");

/**
 * A document that is open, with everything that belongs to it alone: the editor it is in, its saving,
 * its notes, the watcher's attention and the signal that cancels its requests. It owns what is on
 * screen until `dispose`, which hands over in one step: there is no moment when typing has no owner.
 */
class OpenDocument {
  /** Marks this visit's saves and drafts. Unresolved drafts from an earlier visit must survive clean flushes in this one. */
  readonly key = uid() + uid();
  readonly sync: DocSync;
  draftKept = true;
  /** What is known of the stored notes; null if they couldn't be read, and then they aren't written. */
  notes: { rev: string; saved: string; pending: Promise<void> } | null = null;
  private notesTimer: ReturnType<typeof setTimeout> | undefined;
  private signal = documentSignal();

  constructor(
    readonly id: string,
    readonly editor: Editor,
  ) {
    this.sync = new DocSync({
      session: this.key,
      content: () => raw.get().text ?? editorText(editor),
      put: (docId, req) => safetyApi.save(docId, req),
      rev: safetyApi.rev,
      load: safetyApi.load,
      onState: (saveState) => {
        if (app.get().saveState !== saveState) app.set({ saveState });
      },
      onConflict: (conflict) => safety.set({ conflict }),
      onError: reportError,
      apply: (markdown) => {
        showInPlace(markdown, false);
        // The closing page's last save has turned up: nothing left to recover.
        const { recovery } = safety.get();
        if (recovery?.markdown === markdown) {
          dropDraft(recovery);
          safety.set({ recovery: null });
        }
      },
      draft: (docId, d) => {
        if (d) this.draftKept = putDraft({ docId, session: this.key, at: Date.now(), ...d });
        else {
          this.draftKept = true;
          dropDraft({ docId, session: this.key });
        }
      },
      keepOwn: (docId, markdown) => safetyApi.keep(docId, "outside", markdown),
    });
  }

  /** Watch the text, for as long as this visit lasts. */
  watch() {
    this.signal = documentSignal();
    watcher.attach(this.editor);
  }

  /** Its text couldn't be saved, or the file changed elsewhere. */
  get stuck() {
    return this.sync.state === "conflict" || this.sync.state === "error";
  }

  /** Save what can be saved. Throws if there is text that can be neither saved nor kept in the browser. */
  async save() {
    if (!(await this.sync.flush()) && this.sync.id && !this.draftKept)
      throw new Error("This document has unsaved changes that couldn't be kept anywhere. Save it before opening another.");
    await this.saveNotes();
  }

  /**
   * Keep what was typed since the last save as a draft, and send it without waiting for an answer.
   * False if the browser wouldn't take the draft: then the text is only safe here.
   */
  sendLast(): boolean {
    const { id, key, sync } = this;
    const send = sync.leaving();
    if (send)
      remember(
        id,
        safetyApi.save(id, send.req).then(
          (result) => {
            if (result.ok) dropDraft({ docId: id, session: key });
          },
          () => {}, // the draft stays, and is offered when the document is next opened
        ),
      );
    return this.draftKept || !sync.dirty();
  }

  scheduleNotes() {
    if (placing || !this.notes) return;
    clearTimeout(this.notesTimer);
    this.notesTimer = setTimeout(() => void this.saveNotes(), 1500);
  }

  async saveNotes(init?: RequestInit, room = Infinity): Promise<void> {
    clearTimeout(this.notesTimer);
    const { id, key, notes, editor } = this;
    if (!notes || editor.isDestroyed) return;
    const text = notesText(editor);
    if (text === notes.saved) return notes.pending;
    if (new Blob([text]).size > room) return;
    notes.saved = text;
    notes.pending = notes.pending.then(async () => {
      try {
        const result = await safetyApi.saveState(id, JSON.parse(text), notes.rev, key, init);
        if (result.conflict) {
          toast("Another tab changed the notes. Your copy is in " + result.copy + ". Reopen the document and use Trace → Notes to merge.");
        } else notes.rev = result.rev;
      } catch (error) {
        if (notes.saved === text) notes.saved = "";
        reportError(error);
      }
    });
    return notes.pending;
  }

  /** Let go of the document, sending on what isn't saved yet unless it is to be discarded. */
  dispose({ discard = false, keepVisit = false } = {}) {
    if (current !== this) return;
    if (!discard) {
      this.sendLast();
      remember(this.id, this.saveNotes());
    }
    clearTimeout(this.notesTimer);
    watcher.detach();
    this.sync.stop();
    current = null;
    sync = closed;
    raw.set({ text: null });
    safety.set({ conflict: null, recovery: null });
    if (!keepVisit) endVisit(this.signal);
  }
}

/** The document in the editor. */
let current: OpenDocument | null = null;
/** Stands in while no document is open: it has nothing to save. */
const closed = new DocSync({
  session: "",
  content: () => "",
  put: () => Promise.reject(new Error("No document is open")),
  rev: async () => null,
  load: () => Promise.reject(new Error("No document is open")),
  onState: () => {},
  onConflict: () => {},
  onError: () => {},
  apply: () => {},
  draft: () => {},
  keepOwn: async () => {},
});
/** The open document's saving. */
export let sync = closed;

/** Last saves still on their way, by document. Opening one again waits for them before it loads the file. */
const partings = new Map<string, Promise<unknown>>();
function remember(id: string, work: Promise<unknown>) {
  const all: Promise<unknown> = Promise.all([partings.get(id), work]).finally(() => {
    if (partings.get(id) === all) partings.delete(id);
  });
  partings.set(id, all);
}

export const saveNow = () => sync.flush();

// ------------------------------------------------------------------ putting text in the editor

/** Read a file's new text as the open document, remembering its source so blocks save as they're written there. */
const parseBody = (editor: Editor, body: string): PMNode => createDocument((editor.markdown as PandocManager).load(body), editor.schema) as PMNode;

function place(work: () => void) {
  placing = true;
  try {
    work();
  } finally {
    placing = false;
  }
}

/** Put a newly opened document in the editor, with nothing of the last one left to undo into. */
function showFresh(editor: Editor, markdown: string) {
  const { meta, body } = splitFrontMatter(markdown);
  place(() => {
    app.set({ meta, reviewCache: undefined, research: [], chat: [], chatBackend: "", seen: [], dismissed: [], accepted: [], proposal: null });
    editor.commands.setContent(body, { contentType: "markdown", emitUpdate: false });
    const { schema, doc, plugins } = editor.state;
    editor.view.updateState(EditorState.create({ schema, doc, plugins }));
    dispatchAnno(editor, { type: "clear" });
  });
  raw.set({ text: null });
}

// ------------------------------------------------------------------ editing the Markdown itself

export function openRaw() {
  if (!sync.id || raw.get().text !== null) return;
  settled = editorText();
  sync.reread(() => raw.set({ text: settled }));
}

/** Typed into the raw view, which knows nothing of byte order marks and Windows line endings. */
export function typeRaw(value: string) {
  const was = raw.get().text;
  if (was === null) return;
  const crlf = /\r\n/.test(was) && !/(^|[^\r])\n/.test(was);
  raw.set({ text: `${was.startsWith("\ufeff") ? "\ufeff" : ""}${crlf ? value.replace(/\n/g, "\r\n") : value}` });
  sync.edited();
}
export const shownRaw = (text: string) => text.replace(/^\ufeff/, "").replace(/\r\n/g, "\n");

/** Give the editor what has been typed as Markdown, for whatever reads the document from there. */
export function settleRaw() {
  const { text } = raw.get();
  if (text !== null && text !== settled) showInPlace(text, true);
}

export function closeRaw() {
  if (raw.get().text === null) return;
  sync.reread(() => {
    settleRaw();
    raw.set({ text: null });
  });
}

/** The document was changed in the editor or its settings, by the author or by something that was still under way. */
export function edited() {
  if (placing) return;
  const { text } = raw.get();
  if (text !== null) {
    // Both can't be kept in one text: what's typed as Markdown wins, and the other goes in the history.
    const now = editorText();
    if (now === settled) return;
    if (text === settled) raw.set({ text: now });
    else if (sync.id) {
      void safetyApi.keep(sync.id, "ai", now).catch(() => {});
      toast("Something changed the document while you edited its Markdown. Your text stays; the other version is in History.");
    }
    settled = now;
  }
  sync.edited();
}

/**
 * Change the open document into `markdown`, touching only what differs, so the cursor, the
 * scroll position and the margin notes stay where they were.
 */
function showInPlace(markdown: string, undoable: boolean) {
  const editor = editorRef.current;
  if (!editor) return;
  const { meta, body } = splitFrontMatter(markdown);
  const next = parseBody(editor, body);
  const { state } = editor;
  const old = state.doc;
  const was = flatten(old);
  const notes = saveAnnos(annoState(editor).annos, was);
  if (raw.get().text !== null) {
    settled = markdown;
    raw.set({ text: markdown });
  }
  place(() => {
    app.set({ meta });
    const tr = change(state, next);
    if (!tr) return;
    const now = flatten(tr.doc);
    const head = relocate(was, state.selection.head, now);
    if (head !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(head, tr.doc.content.size))));
    editor.view.dispatch(tr.setMeta("preventUpdate", true).setMeta("addToHistory", undoable));
    // Notes inside the changed stretch were dropped; put back those whose text is still there.
    const left = new Set(annoState(editor).annos.map((a) => a.id));
    const back = placeAnnos(notes.filter((n) => !left.has(n.id)), editor.state.doc);
    if (back.length) dispatchAnno(editor, { type: "add", annos: back });
  });
  watcher.attach(editor);
  shown?.(editor);
  current?.scheduleNotes();
}

function change(state: EditorState, next: PMNode): Transaction | null {
  const old = state.doc;
  const start = old.content.findDiffStart(next.content);
  const end = old.content.findDiffEnd(next.content);
  if (start === null || !end) return null;
  const overlap = start - Math.min(end.a, end.b);
  const pad = Math.max(0, overlap);
  try {
    const tr = state.tr.replace(start, end.a + pad, next.slice(start, end.b + pad));
    if (tr.doc.eq(next)) return tr;
  } catch {
    /* differs in a way a single replacement can't express */
  }
  return state.tr.replaceWith(0, old.content.size, next.content);
}

/** Called after the document in the editor has been replaced (word count, citation numbers). */
let shown: ((editor: Editor) => void) | undefined;
export const onShown = (f: (editor: Editor) => void) => (shown = f);

// ------------------------------------------------------------------ opening and closing

let opening = 0;
/** The document being opened, until it is. */
let wanted: string | null = null;

/** The editor is going away with a document open: keep its text while it can still be read. */
export function releaseDocument() {
  opening++;
  wanted = null;
  if (current) current.dispose();
  else endVisit(documentSignal());
}

/** Close the open document without saving it. */
export const abandonDocument = () => current?.dispose({ discard: true });

/** Have `id` in the editor: load it, or if it's still there, drop whatever was to take its place. */
export async function showDocument(editor: Editor, id: string): Promise<boolean> {
  if (current?.id !== id || current.editor !== editor) return openDocument(editor, id);
  opening++;
  wanted = null;
  current.watch();
  return true;
}

/**
 * Load a document into the editor. False if another was asked for meanwhile. Until the new text is
 * there to be shown, the last document stays open and takes what is typed.
 */
export async function openDocument(editor: Editor, id: string): Promise<boolean> {
  const turn = ++opening;
  wanted = id;
  const stale = () => turn !== opening || editor.isDestroyed;
  try {
    await partings.get(id);
    if (stale()) return false;
    for (;;) {
      await current?.save();
      if (stale()) return false;
      const loaded = await read(id, stale);
      if (stale()) return false;
      // Typed while this one loaded. The same document must be read again with it in the file;
      // another needs only its last words on their way, or saved if there's nowhere to keep them.
      if (current?.id === id && current.sync.dirty() && !current.stuck) continue;
      if (current && !current.sendLast()) continue;
      show(editor, id, turn, loaded);
      return true;
    }
  } finally {
    if (turn === opening) wanted = null;
  }
}

async function read(id: string, stale: () => boolean) {
  // Notes are a bonus: failing to read them must not stop the document from opening.
  const [first, notes] = await Promise.all([safetyApi.load(id), safetyApi.state(id).catch(() => null)]);
  let doc = first;
  // Just reloaded: the last save, sent as the page closed, may still be on its way.
  for (let i = 0; i < 12 && !stale() && draftsFor(id).some((d) => d.sent && Date.now() - d.at < 10_000 && !landed(d, doc)); i++) {
    await new Promise((r) => setTimeout(r, 120));
    doc = await safetyApi.load(id);
  }
  return { doc, notes };
}

/** Put a loaded document in the place of the open one, in one step. */
function show(editor: Editor, id: string, turn: number, { doc, notes }: Awaited<ReturnType<typeof read>>) {
  if (current?.stuck && current.sync.dirty()) toast("That document has unsaved changes. They'll be offered when you open it again.");
  current?.dispose({ keepVisit: current.id === id });
  const drafts = draftsFor(id).filter((d) => {
    if (!landed(d, doc)) return true;
    dropDraft(d);
    return false;
  });
  const opened = (current = new OpenDocument(id, editor));
  sync = opened.sync;
  showFresh(editor, doc.markdown);
  sync.begin(id, doc.rev);
  if (notes) {
    place(() => {
      const { annos, ...rest } = restore(notes.state, editor.state.doc);
      app.set(rest);
      if (annos.length) dispatchAnno(editor, { type: "add", annos });
    });
    opened.notes = { rev: notes.rev, saved: notesText(editor), pending: Promise.resolve() };
  }
  safety.set({ recovery: drafts[0] ?? null });
  // showFresh already positioned the cursor. A deferred Tiptap focus can steal
  // the first keystrokes from a question typed while the document opens.
  const target = document.activeElement;
  requestAnimationFrame(() => {
    if (turn !== opening || editor.isDestroyed || sync.id !== id) return;
    const active = document.activeElement;
    if (active !== document.body && (active !== target || active?.matches("textarea,input,select,[contenteditable]"))) return;
    editor.view.focus();
    editor.commands.scrollIntoView();
  });
  opened.watch();
}

/** May the author leave this document? Says why not. */
export async function readyToLeave(): Promise<boolean> {
  if (!sync.id || (await sync.flush()) || !current || current.draftKept) return true;
  toast("This document isn't saved yet, so it's staying open.");
  return false;
}

/** Move a document to the trash, the open one with its latest edits and no save left to revive it. */
export async function deleteDocument(id: string, trash: (id: string) => Promise<unknown>) {
  const doc = current?.id === id ? current : null;
  // Unsaved text left in the browser goes along, rather than turning up in a new document of the same name.
  for (const d of draftsFor(id)) {
    if (d.session === doc?.key) continue;
    await safetyApi.keep(id, "draft", d.markdown);
    dropDraft(d);
  }
  if (doc) {
    if (!(await doc.sync.flush())) await safetyApi.keep(id, "mine", currentMarkdown());
    await doc.saveNotes();
    doc.sync.pause(true);
  }
  try {
    await trash(id);
  } catch (err) {
    doc?.sync.pause(false);
    throw err;
  }
  // It isn't to be opened after all. Another that is being opened still is.
  if (wanted === id) opening++;
  if (!doc) return;
  doc.dispose({ discard: true });
  dropDraft({ docId: id, session: doc.key });
}

// ------------------------------------------------------------------ edits

/** After every change to the editor's document, by the author or by Amanuensis. */
export function onEditorTransaction(tr: Transaction) {
  if (tr.docChanged) followEdits(tr);
  current?.scheduleNotes();
}

/** Research cards and an open proposal point at places in the text: move them with it. */
function followEdits(tr: Transaction) {
  const { research, proposal } = app.get();
  const move = <T extends { from: number; to: number }>(r: T): T => {
    const empty = r.from === r.to;
    const from = tr.mapping.map(r.from, empty ? -1 : 1);
    const to = Math.max(from, tr.mapping.map(r.to, -1));
    return from === r.from && to === r.to ? r : { ...r, from, to };
  };
  let changed = false;
  const moved = research.map((r) => {
    const anchor = r.anchor && move(r.anchor);
    if (anchor === r.anchor) return r;
    changed = true;
    return { ...r, anchor };
  });
  if (changed) app.set({ research: moved });
  if (proposal) {
    let p = move(proposal);
    if (p.also) {
      const also = p.also.map(move);
      if (also.some((r, i) => r !== p.also![i])) p = { ...p, also };
    }
    if (p.insertAt !== undefined) {
      const insertAt = tr.mapping.map(p.insertAt, -1);
      if (insertAt !== p.insertAt) p = { ...p, insertAt };
    }
    if (p !== proposal) app.set({ proposal: p });
  }
}

/** Keep the text as it is now in the history, before Amanuensis changes a good deal of it. */
export function keepBefore(what: string, size = Infinity) {
  if (sync.id && size >= 200) void safetyApi.keep(sync.id, "ai", currentMarkdown(), what.slice(0, 120)).catch(() => {});
}

// ------------------------------------------------------------------ versions, conflicts and drafts

/** Go back to an earlier version. What's there now goes into the history first. */
export async function restoreVersion(version: string) {
  const { id } = sync;
  if (!id) return;
  if (!(await sync.flush())) throw new Error("Save the document or settle the conflict first.");
  const { markdown, rev } = await safetyApi.restoreVersion(id, version, sync.ticket());
  if (sync.id !== id) return;
  showInPlace(markdown, true);
  sync.adopt(markdown, rev);
}

export const useTheirs = () => {
  const { id } = sync;
  return sync.useTheirs((mine) => safetyApi.keep(id!, "mine", mine));
};

/** Put a recovered draft in the document. The file's own text, and anything typed since, stay in the history. */
export async function useDraft(d: Draft) {
  if (sync.id !== d.docId) return;
  await safetyApi.keep(d.docId, "restore");
  for (let kept = ""; sync.id === d.docId && sync.dirty() && kept !== currentMarkdown(); ) {
    kept = currentMarkdown();
    await safetyApi.keep(d.docId, "restore", kept);
  }
  if (sync.id !== d.docId) return;
  showInPlace(d.markdown, true);
  safety.set({ recovery: null });
  if (await sync.flush()) dropDraft(d);
}

export async function discardDraft(d: Draft) {
  await safetyApi.keep(d.docId, "draft" satisfies VersionKind, d.markdown);
  dropDraft(d);
  safety.set({ recovery: null });
}

// ------------------------------------------------------------------ notes, chat and research

function notesText(editor: Editor) {
  const { research, chat, seen, dismissed, accepted, reviewCache } = app.get();
  return JSON.stringify(capture(editor.state.doc, { annos: annoState(editor).annos, research, chat, seen, dismissed, accepted, reviewCache }));
}

// ------------------------------------------------------------------ watching the window and the file

function lastWords(e?: Event) {
  const doc = current;
  if (!doc) return;
  const { sync } = doc;
  const send = sync.leaving();
  let room = LAST_WORDS;
  if (send) {
    const size = new Blob([JSON.stringify(send.req)]).size;
    if (size <= room) {
      room -= size;
      if (doc.draftKept) doc.draftKept = putDraft({ docId: send.id, session: doc.key, markdown: send.req.markdown, base: send.req.base ?? null, seq: send.req.seq!, at: Date.now(), sent: true });
      void safetyApi.save(send.id, send.req, { keepalive: true }).then(
        () => sync.check(),
        () => {},
      );
    } else if (!doc.draftKept) e?.preventDefault(); // too long to send, nowhere to keep it: let the browser ask
  }
  if (sync.conflict && !doc.draftKept) e?.preventDefault();
  void doc.saveNotes({ keepalive: true }, room - 500);
}

/** Start listening; returns a function that stops. */
export function watchWindow() {
  const look = () => {
    if (document.visibilityState === "visible") void sync.check();
  };
  const back = () => {
    sync.retry();
    look();
  };
  const visibility = () => {
    if (document.visibilityState === "visible") back();
    else {
      void sync.flush();
      void current?.saveNotes();
    }
  };
  let prev = app.get();
  const unsubscribe = app.subscribe(() => {
    const now = app.get();
    if (now.research !== prev.research || now.chat !== prev.chat || now.seen !== prev.seen || now.dismissed !== prev.dismissed || now.accepted !== prev.accepted || now.reviewCache !== prev.reviewCache) current?.scheduleNotes();
    prev = now;
  });
  const timer = setInterval(look, LOOK_EVERY);
  const hide = () => lastWords();
  window.addEventListener("beforeunload", lastWords);
  window.addEventListener("pagehide", hide);
  window.addEventListener("focus", back);
  window.addEventListener("online", back);
  document.addEventListener("visibilitychange", visibility);
  return () => {
    unsubscribe();
    clearInterval(timer);
    window.removeEventListener("beforeunload", lastWords);
    window.removeEventListener("pagehide", hide);
    window.removeEventListener("focus", back);
    window.removeEventListener("online", back);
    document.removeEventListener("visibilitychange", visibility);
  };
}

export async function applyManuscript(id:string,expected:string,next:string){
 const unchanged=()=>sync.id===id&&currentMarkdown()===expected;
 if(!unchanged()||!await sync.flush())throw Error("Save and reopen Trace to use the latest text.");
 await safetyApi.keep(id,"restore");
 if(!unchanged())throw Error("The document changed. Reopen Trace.");
 showInPlace(next,true);
 sync.edited();
 if(!await sync.flush())throw Error("Check the editor for a save conflict.");
}

export async function combineNotes(id:string,incoming:unknown){
 const doc=current;
 const version=doc?.notes;
 if(!doc||!version||id!==doc.id)throw Error("Reopen the document to load its notes.");
 const {editor}=doc;
 await doc.saveNotes();
 const latest=await safetyApi.state(id);
 if(current!==doc||latest.rev!==version.rev)throw Error("Another tab changed the notes. Reopen the document first.");
 const other=restore(incoming,editor.state.doc);
 function union<T>(a:T[],b:T[],key:(item:T)=>string){
  const known=new Set(a.map(key));
  return [...a,...b.filter(item=>{const k=key(item);if(known.has(k))return false;known.add(k);return true;})];
 }
 const existing=annoState(editor).annos;
 const byId=(x:{id:string})=>x.id;
 const annos=union(existing,other.annos,byId).slice(existing.length);
 if(annos.length)dispatchAnno(editor,{type:"add",annos});
 app.set(s=>({research:union(s.research,other.research,byId),chat:union(s.chat,other.chat,byId),seen:union(s.seen,other.seen,x=>x.url),dismissed:union(s.dismissed,other.dismissed,x=>x),accepted:union(s.accepted,other.accepted,x=>JSON.stringify(x))}));
 await doc.saveNotes();
 const saved=await safetyApi.state(id);
 if(current!==doc||JSON.stringify(saved.state)!==notesText(editor))throw Error("Could not confirm merged notes. The copy is still available.");
}
