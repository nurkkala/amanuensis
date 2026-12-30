// The document's library in the browser: its files, and quoting and citing them.
import { onKeyChanged } from "./references";
import type { Editor, JSONContent } from "@tiptap/core";
import { locatorOf, parseLibraryUrl, type LibraryFile, type LibraryPage, type LibraryPassage, type LibraryPlace } from "../../shared/library";
import type { Source } from "../../shared/schemas";
import { app, editorRef, reportError, toast } from "./app";
import { referenceFromSource } from "./doc";
import { isCitedAt } from "./cited";
import { createStore } from "./store";

export const library = createStore<{ docId: string | null; files: LibraryFile[]; /** The file chat is about, if any. */ asking: string | null }>({ docId: null, files: [], asking: null });

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const raw = body instanceof Blob;
  const res = await fetch(`/api/library/${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": raw ? "application/octet-stream" : "application/json" },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? `${res.status} ${res.statusText}`);
  return data as T;
}

const here = () => app.get().docId ?? "";

export const libraryApi = {
  search: (q: string) => call<LibraryPassage[]>("GET", `${here()}/search?q=${encodeURIComponent(q)}`),
  pages: (fileId: string) => call<{ file: LibraryFile; pages: LibraryPage[] }>("GET", `${here()}/${fileId}/pages`),
  originalUrl: (fileId: string) => `/api/library/${here()}/${fileId}/original`,
};

// ------------------------------------------------------------------ the list

let poll: ReturnType<typeof setTimeout> | undefined;

export async function refreshLibrary() {
  clearTimeout(poll);
  const docId = app.get().docId;
  if (!docId) return;
  try {
    const files = await call<LibraryFile[]>("GET", docId);
    if (app.get().docId !== docId) return;
    library.set({ files });
    if (files.some((f) => f.status === "processing")) poll = setTimeout(refreshLibrary, 500);
  } catch (err) {
    reportError(err);
  }
}

// Follow the open document, so citations can be resolved whichever tab is showing.
function followDocument() {
  const docId = app.get().docId;
  if (docId === library.get().docId) return;
  library.set({ docId, files: [], asking: null });
  void refreshLibrary();
}
app.subscribe(followDocument);
followDocument();

// A linked file follows its reference when the citation key is changed.
onKeyChanged.push((from, to) => {
  for (const f of library.get().files) if (f.referenceId === from) void updateFile(f.id, { referenceId: to });
});

/** Add files one by one; returns a message for each that was refused. */
export async function addFiles(files: { name: string; data: Blob; title?: string }[]): Promise<string[]> {
  const docId = here();
  const problems: string[] = [];
  for (const f of files) {
    try {
      await call("POST", `${docId}?name=${encodeURIComponent(f.name)}&title=${encodeURIComponent(f.title ?? "")}`, f.data);
      await refreshLibrary();
    } catch (err) {
      problems.push(`${f.name}: ${(err as Error).message}`);
    }
  }
  return problems;
}

export async function updateFile(fileId: string, patch: { title?: string; referenceId?: string }) {
  try {
    await call("PATCH", `${here()}/${fileId}`, patch);
  } catch (err) {
    toast((err as Error).message);
  }
  await refreshLibrary();
}

export async function removeFile(fileId: string) {
  await call("DELETE", `${here()}/${fileId}`).catch((err) => toast((err as Error).message));
  if (library.get().asking === fileId) library.set({ asking: null });
  await refreshLibrary();
}

export function askAbout(fileId: string) {
  library.set({ asking: fileId });
  app.set({ tab: "chat" });
}

/** Extra fields for a chat request. */
export const chatLibrary = () => ({ librarySource: library.get().asking ?? "" });

/** Presets that only reword the selection gain nothing from sources, and could be led astray by them. */
const REWORDING = new Set(["Improve", "Simplify", "Formalize", "Shorten", "To LaTeX", "To table"]);
export const wantsLibrary = (label: string) => !REWORDING.has(label);

// ------------------------------------------------------------------ citing

/**
 * The Markdown for a citation, with its page if the editor's citations can carry one.
 * This is the only place that decides: once they can, page numbers appear by themselves.
 */
function citationMarkdown(editor: Editor, key: string, locator: string): string {
  const full = locator ? `[@${key}, ${locator}]` : "";
  return full && citationNodes(editor, full) ? full : `[@${key}]`;
}

function citationNodes(editor: Editor, markdown: string): JSONContent[] | null {
  const nodes = editor.markdown?.parse(markdown).content?.[0]?.content;
  return nodes?.length === 1 && nodes[0].type === "citation" ? nodes : null;
}

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The document reference for a library file: the linked one, one that matches, or a new one. */
function referenceFor(file: LibraryFile): string {
  const { meta } = app.get();
  const refs = meta.references;
  const linked = refs.find((r) => r.id === file.referenceId);
  if (linked) return linked.id;
  const doi = file.doi.toLowerCase();
  const match = refs.find((r) => (doi && r.URL.toLowerCase().endsWith(`doi.org/${doi}`)) || plain(r.title) === plain(file.title));
  let id = match?.id ?? "";
  if (!id) {
    const base = file.referenceId || file.citeKey;
    id = base;
    for (let n = 2; refs.some((r) => r.id === id); n++) id = `${base}-${n}`;
    const url = file.doi ? `https://doi.org/${file.doi}` : "";
    const ref = { ...referenceFromSource({ title: file.title, url, quote: "", stance: "context" }, []), id, URL: url, accessed: "", csl: { id, type: "document" } };
    app.set({ meta: { ...meta, references: [...refs, ref] }, saveState: "dirty" });
  }
  library.set((s) => ({ files: s.files.map((f) => (f.id === file.id ? { ...f, referenceId: id } : f.referenceId === id ? { ...f, referenceId: "" } : f)) }));
  void updateFile(file.id, { referenceId: id });
  return id;
}

/** Cite a place in a library file, or quote it, at `pos` (default: the cursor). */
export function citeLibrary(place: Pick<LibraryPlace, "fileId" | "where">, opts: { quote?: string; pos?: number } = {}) {
  const editor = editorRef.current;
  const file = library.get().files.find((f) => f.id === place.fileId);
  if (!editor) return;
  if (!file) return toast("That file is no longer in the library.");
  const key = referenceFor(file);
  const cite = citationNodes(editor, citationMarkdown(editor, key, locatorOf(place.where))) ?? [];
  const quote = opts.quote?.replace(/\s+/g, " ").trim();
  if (!quote && isCitedAt(editor.state.doc, opts.pos ?? editor.state.selection.to, { key, locator: locatorOf(place.where) })) return toast("That page is already cited here.");
  // A text node, not Markdown: characters like * and $ in a source must stay as they are.
  const content: JSONContent[] = quote ? [{ type: "text", text: quote.length > 300 ? `${quote} ` : `“${quote}” ` }, ...cite] : cite;
  const at = opts.pos ?? editor.state.selection.to;
  const block = quote && quote.length > 300;
  const $at = editor.state.doc.resolve(at);
  if (!block && /[^\s(\[]$/.test($at.parent.textBetween(0, $at.parentOffset, "", "\ufffc"))) content.unshift({ type: "text", text: " " });
  if (block) editor.chain().focus().insertContentAt($at.depth ? $at.after(1) : at, { type: "blockquote", content: [{ type: "paragraph", content }] }).run();
  else editor.chain().focus().insertContentAt(at, content).run();
  toast(`${quote ? "Quoted" : "Cited"} “${file.title.slice(0, 60)}”`);
}

export function citeLibrarySource(src: Source, pos?: number) {
  const place = parseLibraryUrl(src.url);
  if (place) citeLibrary(place, { pos });
}

const CITES = /\[([^[\]]*@[^[\]]*)\](?!\()/g;
const ONE = /^\s*((?:[\w.]+ )*)@([\w:./-]*\w)(?:,\s*(.*?))?\s*$/;

/**
 * Text a model wrote may cite library files by their keys. Give each a reference in the
 * document, and write the citation in the form the editor understands.
 */
export function withLibraryCitations(markdown: string): string {
  const editor = editorRef.current;
  const { files } = library.get();
  if (!editor || !files.length) return markdown;
  return markdown.replace(CITES, (all, inside: string) => {
    const cites = inside.split(";").map((p) => p.match(ONE));
    const known = cites.map((m) => m && files.find((f) => (f.referenceId || f.citeKey) === m[2]));
    if (!known.some(Boolean)) return all;
    return cites
      .map((m, i) => {
        const file = known[i];
        if (!m) return "";
        if (!file) return `[@${m[2]}${m[3] ? `, ${m[3]}` : ""}]`;
        return citationMarkdown(editor, referenceFor(file), locatorOf(m[3] ?? ""));
      })
      .filter(Boolean)
      .join(" ");
  });
}

/** For reading in the panel: library citations become links that open the page. */
export function linkLibraryCitations(markdown: string): string {
  const { files } = library.get();
  if (!files.length) return markdown;
  return markdown.replace(CITES, (all, inside: string) => {
    const links = inside.split(";").map((p) => {
      const m = p.match(ONE);
      const file = m && files.find((f) => (f.referenceId || f.citeKey) === m[2]);
      if (!file) return null;
      const where = m[3] ?? "";
      const name = file.title.replace(/[[\]\\*_`<>]/g, " ");
      return `[${name}${where ? `, ${where}` : ""}](#library/${file.id}/${encodeURIComponent(where).replace(/[()]/g, "")})`;
    });
    return links.every(Boolean) ? `(${links.join("; ")})` : all;
  });
}

