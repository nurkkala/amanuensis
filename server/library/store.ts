// The library on disk: <DOCS_DIR>/.amanuensis/<docId>/library/<fileId>/ holds
// meta.json, pages.json (the text, by page or section) and the original file.
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LibraryFile, LibraryPage } from "../../shared/library.js";
import { onDocumentMove } from "../document-events.js";
import { DOCS_DIR, docExists } from "../docs.js";
import { extract, kindOf, LibraryError, MAX_FILE } from "./extract.js";
import { buildIndex, type Index } from "./search.js";

const MAX_FILES = 100;

export function libraryDir(docId: string): string {
  if (!/^[\w-]{1,120}$/.test(docId)) throw new LibraryError("Invalid document id");
  return path.join(DOCS_DIR, ".amanuensis", docId, "library");
}

function fileDir(docId: string, fileId: string): string {
  if (!/^[a-f0-9]{12}$/.test(fileId)) throw new LibraryError("Invalid library file id");
  return path.join(libraryDir(docId), fileId);
}

/** A file name fit to show and to send back; never used as a path. */
export function safeName(name: string): string {
  const base = (name.normalize("NFC").split(/[\\/]/).pop() ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim();
  if (base.length <= 180) return base || "untitled.txt";
  const ext = path.extname(base).slice(0, 12);
  return base.slice(0, 180 - ext.length) + ext;
}

function writeJson(file: string, data: unknown) {
  const tmp = `${file}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmp, JSON.stringify(data));
  renameSync(tmp, file);
}

function readMeta(docId: string, fileId: string): LibraryFile | null {
  try {
    return JSON.parse(readFileSync(path.join(fileDir(docId, fileId), "meta.json"), "utf8")) as LibraryFile;
  } catch {
    return null;
  }
}

function saveMeta(docId: string, file: LibraryFile) {
  const { progress: _live, ...rest } = file;
  writeJson(path.join(fileDir(docId, file.id), "meta.json"), rest);
  indexes.delete(docId);
}

// ---------------------------------------------------------------- reading

const jobs = new Map<string, { ctl: AbortController; progress?: { done: number; total: number } }>();
const jobKey = (docId: string, fileId: string) => `${docId}/${fileId}`;

export function listLibrary(docId: string): LibraryFile[] {
  const dir = libraryDir(docId);
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir)
    .filter((f) => /^[a-f0-9]{12}$/.test(f))
    .map((id) => readMeta(docId, id))
    .filter((f): f is LibraryFile => !!f);
  for (const f of files) {
    if (f.status !== "processing") continue;
    if (!jobs.has(jobKey(docId, f.id))) void readFile(docId, f.id); // the server stopped half-way
    f.progress = jobs.get(jobKey(docId, f.id))?.progress;
  }
  return files.sort((a, b) => a.addedAt - b.addedAt);
}

export function libraryFile(docId: string, fileId: string): LibraryFile {
  const f = readMeta(docId, fileId);
  if (!f) throw new LibraryError("That file is no longer in the library.");
  return f;
}

export function libraryPages(docId: string, fileId: string): LibraryPage[] {
  try {
    return JSON.parse(readFileSync(path.join(fileDir(docId, fileId), "pages.json"), "utf8")) as LibraryPage[];
  } catch {
    return [];
  }
}

export function originalPath(docId: string, fileId: string): string {
  return path.join(fileDir(docId, fileId), "original");
}

const indexes = new Map<string, Index>();

onDocumentMove((id) => {
  indexes.delete(id);
  for (const [key, job] of jobs) if (key.startsWith(id + "/")) {
    job.ctl.abort();
    jobs.delete(key);
  }
});

export function libraryIndex(docId: string): Index {
  const cached = indexes.get(docId);
  if (cached) return cached;
  const ready = listLibrary(docId).filter((f) => f.status === "ready");
  const index = buildIndex(ready.map((file) => ({ file, pages: libraryPages(docId, file.id) })));
  if (indexes.size > 8) indexes.clear();
  indexes.set(docId, index);
  return index;
}

/**
 * The text of the library file linked to a reference in the document's front matter, by
 * page, or null when none is attached. For checking citations against their source.
 */
export function libraryTextFor(docId: string, referenceId: string): { file: LibraryFile; pages: LibraryPage[] } | null {
  if (!referenceId) return null;
  const file = listLibrary(docId).find((f) => f.status === "ready" && f.referenceId === referenceId);
  return file ? { file, pages: libraryPages(docId, file.id) } : null;
}

// ---------------------------------------------------------------- changing

export function addToLibrary(docId: string, rawName: string, data: Buffer, title = ""): LibraryFile {
  if (!docExists(docId) || !libraryDir(docId)) throw new LibraryError("That document doesn't exist.");
  if (data.length > MAX_FILE) throw new LibraryError(`This file is too large (the limit is ${MAX_FILE / 1024 / 1024} MB).`);
  const name = safeName(rawName);
  const kind = kindOf(name, data);
  const existing = listLibrary(docId);
  if (existing.length >= MAX_FILES) throw new LibraryError(`A library can hold ${MAX_FILES} files. Remove some first.`);
  const sha256 = createHash("sha256").update(data).digest("hex");
  const same = existing.find((f) => f.sha256 === sha256);
  if (same?.status === "error") removeFromLibrary(docId, same.id);
  else if (same) throw new LibraryError(`This is already in the library, as “${same.title}”.`);
  const shown = title.replace(/\s+/g, " ").trim().slice(0, 200) || name.replace(/\.[^.]+$/, "");
  const file: LibraryFile = {
    id: randomBytes(6).toString("hex"),
    name,
    title: shown,
    kind,
    size: data.length,
    addedAt: Date.now(),
    sha256,
    status: "processing",
    pages: 0,
    unit: "page",
    words: 0,
    citeKey: citeKeyFor(shown, existing.map((f) => f.citeKey)),
    referenceId: "",
    doi: "",
  };
  mkdirSync(fileDir(docId, file.id), { recursive: true });
  writeFileSync(originalPath(docId, file.id), data);
  saveMeta(docId, file);
  void readFile(docId, file.id, !title.trim());
  return file;
}

export function citeKeyFor(title: string, taken: string[]): string {
  const ascii = title.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  let base = ascii.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (base.length > 28) base = base.slice(0, 28).replace(/-[^-]*$/, "");
  if (!/^[a-z]/.test(base)) base = `source-${base}`.replace(/-$/, "");
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}-${n}`;
  return key;
}

export function updateLibraryFile(docId: string, fileId: string, patch: { title?: unknown; referenceId?: unknown }): LibraryFile {
  const file = libraryFile(docId, fileId);
  if (typeof patch.title === "string" && patch.title.trim()) file.title = patch.title.replace(/\s+/g, " ").trim().slice(0, 200);
  if (typeof patch.referenceId === "string") {
    file.referenceId = /^[\w:./-]{0,120}$/.test(patch.referenceId) ? patch.referenceId : "";
    // One file per reference, so "the text of @key" has one answer.
    if (file.referenceId) for (const f of listLibrary(docId)) if (f.id !== fileId && f.referenceId === file.referenceId) saveMeta(docId, { ...f, referenceId: "" });
  }
  saveMeta(docId, file);
  return file;
}

export function removeFromLibrary(docId: string, fileId: string) {
  jobs.get(jobKey(docId, fileId))?.ctl.abort();
  rmSync(fileDir(docId, fileId), { recursive: true, force: true });
  indexes.delete(docId);
}

let queue: Promise<unknown> = Promise.resolve();

/** Read one file at a time: parsing a big PDF is heavy. */
function readFile(docId: string, fileId: string, useTitle = false): Promise<void> {
  const key = jobKey(docId, fileId);
  const job: { ctl: AbortController; progress?: { done: number; total: number } } = { ctl: new AbortController() };
  jobs.set(key, job);
  const run = async () => {
    const start = readMeta(docId, fileId);
    if (!start || job.ctl.signal.aborted) return;
    let patch: Partial<LibraryFile>;
    try {
      const r = await extract(start.kind, readFileSync(originalPath(docId, fileId)), (done, total) => (job.progress = { done, total }), job.ctl.signal);
      if (job.ctl.signal.aborted) return;
      writeJson(path.join(fileDir(docId, fileId), "pages.json"), r.pages);
      patch = {
        status: "ready",
        pages: r.pages.length,
        unit: r.unit,
        words: r.pages.reduce((n, p) => n + p.text.split(/\s+/).filter(Boolean).length, 0),
        note: r.note || undefined,
        doi: r.doi,
        ...(useTitle && r.title && readMeta(docId, fileId)?.title === start.title ? { title: r.title.slice(0, 200) } : {}),
      };
    } catch (err) {
      if (!(err instanceof LibraryError)) console.error("[amanuensis] library:", err);
      patch = { status: "error", error: err instanceof LibraryError ? err.message : "Amanuensis couldn't read this file." };
    }
    const now = readMeta(docId, fileId); // it may have been renamed or removed meanwhile
    if (now && !job.ctl.signal.aborted) saveMeta(docId, { ...now, ...patch });
  };
  const done = queue
    .then(run)
    .catch((err) => console.error("[amanuensis] library:", err))
    .finally(() => { if (jobs.get(key) === job) jobs.delete(key); });
  queue = done;
  return done;
}

/** Resolves when everything added so far has been read (used by tests). */
export const librarySettled = () => queue;
