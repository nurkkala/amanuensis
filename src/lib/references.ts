// Managing the document's reference list.
import { escapeMarkdown, escapeUrl, identify, plainText, sameWork, sanitizeKey, type CslItem, type WorkNotice } from "../../shared/csl";
import { parseBibliography, toBibtex } from "../../shared/bibtex";
import type { Source } from "../../shared/schemas";
import { app, editorRef, toast } from "./app";
import { closeHistory } from "@tiptap/pm/history";
import { afterCitations, isCitedAt } from "./cited";
import { renameCitations } from "./citations";
import type { Reference } from "./doc";
import { mergeReference, referenceFromCsl, referenceToCsl, type Added } from "./reference";
import { scholarApi } from "./scholarApi";
import { createStore } from "./store";

export type { Added };

/** Retractions and concerns learned this session, by reference key, per document. */
export const notices = createStore<{ docId: string | null; byKey: Record<string, WorkNotice> }>({ docId: null, byKey: {} });

export function noteNotice(key: string, notice: WorkNotice | undefined) {
  if (!notice) return;
  const { docId } = app.get();
  notices.set((s) => ({ docId, byKey: { ...(s.docId === docId ? s.byKey : {}), [key]: notice } }));
}

const setReferences = (fn: (refs: Reference[]) => Reference[]) => {
  const { meta } = app.get();
  app.set({ meta: { ...meta, references: fn(meta.references) } });
};

export function addReference(item: CslItem, notice?: WorkNotice): Added {
  const { refs, added } = mergeReference(app.get().meta.references, item);
  if (added.how !== "existing") setReferences(() => refs);
  noteNotice(added.ref.id, notice);
  return added;
}

/** Add everything in a pasted or uploaded bibliography. */
export function importBibliography(text: string): Added[] {
  const items = parseBibliography(text);
  let refs = app.get().meta.references;
  const out: Added[] = [];
  for (const item of items) {
    const r = mergeReference(refs, item);
    refs = r.refs;
    out.push(r.added);
  }
  if (out.some((a) => a.how !== "existing")) setReferences(() => refs);
  return out;
}

/** Cite a reference at a position (default: the cursor). Returns false if it's cited there already. */
export function insertCitation(key: string, pos?: number): boolean {
  const editor = editorRef.current;
  if (!editor) return false;
  const at = afterCitations(editor.state.doc, pos ?? editor.state.selection.to);
  if (isCitedAt(editor.state.doc, at, { key })) {
    toast("That source is already cited here.");
    return false;
  }
  // Each citation is undone on its own, however quickly they were added.
  editor.view.dispatch(closeHistory(editor.state.tr));
  const before = editor.state.doc.resolve(at).nodeBefore;
  // Pandoc needs a space between a word and the citation after it.
  const chain = editor.chain().focus();
  if (before?.isText && /[^\s([{“‘"'—–-]$/.test(before.text!)) chain.insertContentAt(at, " ").insertCitation(key, at + 1).run();
  else chain.insertCitation(key, at).run();
  return true;
}

/** Told when a reference's key changes, for anything else that remembers keys (such as the library). */
export const onKeyChanged: ((from: string, to: string) => void)[] = [];

/** Change a reference; a new key is changed in the text too. Returns why it couldn't, or null. */
export function updateReference(id: string, item: CslItem): string | null {
  const key = String(item.id ?? "");
  if (!key || key !== sanitizeKey(key)) return `A citation key can use letters, digits and : . / _ -${key ? `. Try “${sanitizeKey(key) || "smith2020"}”.` : "."}`;
  if (key !== id && app.get().meta.references.some((r) => r.id === key)) return `Another reference already uses the key ${key}.`;
  // The reference first, so its citations never point at nothing.
  setReferences((refs) => refs.map((r) => (r.id === id ? referenceFromCsl(item) : r)));
  if (key !== id) {
    const known = notices.get().byKey[id];
    if (known) noteNotice(key, known);
    if (editorRef.current) renameCitations(editorRef.current, id, key);
    onKeyChanged.forEach((fn) => fn(id, key));
  }
  return null;
}

export const deleteReference = (id: string) => setReferences((refs) => refs.filter((r) => r.id !== id));

/** Put a deleted reference back where it was. */
export const restoreReference = (ref: Reference, index: number) => setReferences((refs) => (refs.some((r) => r.id === ref.id) ? refs : [...refs.slice(0, index), ref, ...refs.slice(index)]));

export const bibtexFor = (refs: Reference[]) => refs.map((r) => toBibtex(referenceToCsl(r), r.id)).join("\n\n");

// ------------------------------------------------------------------ citing something found by research

const fromSource = (src: Source): CslItem => {
  const now = new Date();
  const id = identify(src.url);
  return { ...(id?.kind === "doi" ? { DOI: id.value } : id?.kind === "pmid" ? { PMID: id.value } : {}), type: "webpage", title: escapeMarkdown(src.title || src.url), URL: escapeUrl(src.url), accessed: { "date-parts": [[now.getFullYear(), now.getMonth() + 1, now.getDate()]] } };
};

/** The reference for something found by research, if the document has it. */
export const referenceOf = (src: Source, refs: Reference[]) => {
  const item = fromSource(src);
  return refs.find((r) => sameWork(referenceToCsl(r), item));
};

/** Cite a source at a position (default: the cursor), looking up its full details first. */
export async function citeSource(src: Source, pos?: number) {
  const editor = editorRef.current;
  // A file in the document's library isn't a web address; the library cites those itself.
  if (!editor || src.url.startsWith("library:")) return;
  const { docId, meta } = app.get();
  let at = pos ?? editor.state.selection.to;
  const simple = fromSource(src);
  const id = identify(src.url);
  const known = referenceOf(src, meta.references);
  let item = simple;
  let notice: WorkNotice | undefined;
  if (!known && id) {
    // The author may go on typing meanwhile, so keep the place.
    const track = ({ transaction }: { transaction: { mapping: { map: (p: number) => number } } }) => {
      at = transaction.mapping.map(at);
    };
    editor.on("transaction", track);
    toast("Looking up the source…");
    try {
      const [r] = await scholarApi.resolve(src.url, AbortSignal.timeout(12_000));
      if (r?.item && !r.warning) {
        item = r.item;
        notice = r.notice;
      }
    } catch {
      /* cite it with what we have */
    } finally {
      editor.off("transaction", track);
    }
    // Another document may have been opened while we waited.
    if (editorRef.current !== editor || app.get().docId !== docId) return;
  }
  const ref = known ?? addReference(item, notice).ref;
  if (!insertCitation(ref.id, Math.min(at, editor.state.doc.content.size))) return;
  toast(notice?.kind === "retracted" ? `Cited, but note: this paper has been retracted.` : `Cited “${plainText(ref.title).slice(0, 60)}”`);
}
