import { isLevel } from "../shared/curriculum.js";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync } from "node:fs";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import type { LoadedDoc, SaveRequest, SaveResult, TrashItem } from "../shared/safety.js";
import { writeFileAtomic } from "./fs-safe.js";
import { countWords, snapshot, snapshotBeforeSave } from "./history.js";

export const DOCS_DIR = path.resolve(process.env.AMANUENSIS_DOCS ?? "documents");
mkdirSync(DOCS_DIR, { recursive: true });

export interface DocInfo {
  id: string;
  title: string;
  mode: string;
  updated: number;
  words: number;
}

function checkId(id: string) {
  if (!/^[\w-]{1,120}$/.test(id)) throw new Error("Invalid document id");
  return id;
}

function fileFor(id: string) {
  return path.join(DOCS_DIR, `${checkId(id)}.md`);
}

/** Per-document data kept beside the documents: history, notes and so on. */
export function sidecarDir(id: string) {
  return path.join(DOCS_DIR, ".amanuensis", checkId(id));
}

const assetsDir = (id: string) => path.join(DOCS_DIR, "assets", checkId(id));

export const docExists = (id: string) => existsSync(fileFor(id));

function frontMatter(markdown: string): Record<string, unknown> {
  const m = markdown.match(/^---\n([\s\S]*?)\n---\n?/);
  if (!m) return {};
  try {
    return (parseYaml(m[1]) as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

const titleOf = (markdown: string, fallback: string) => {
  const { title } = frontMatter(markdown);
  return typeof title === "string" && title ? title : fallback;
};

export function listDocs(): DocInfo[] {
  return readdirSync(DOCS_DIR)
    .filter((f) => f.endsWith(".md") && !f.startsWith("."))
    .flatMap((f) => {
      const id = f.slice(0, -3);
      const full = path.join(DOCS_DIR, f);
      try {
        const text = readFileSync(full, "utf8");
        const { mode } = frontMatter(text);
        return [{ id, title: titleOf(text, id), mode: typeof mode === "string" ? mode : "general", updated: statSync(full).mtimeMs, words: countWords(text) }];
      } catch {
        return []; // removed while listing, or not a file
      }
    })
    .sort((a, b) => b.updated - a.updated);
}

export function readDoc(id: string): string {
  return readFileSync(fileFor(id), "utf8");
}

// ------------------------------------------------------------------ revisions and saving

export const revision = (text: string) => createHash("sha256").update(text).digest("base64url").slice(0, 22);

const revCache = new Map<string, { stamp: string; rev: string }>();

/** The file's current revision, or null if it's gone. Cheap when the file hasn't changed. */
export function currentRev(id: string): string | null {
  try {
    const file = fileFor(id);
    const s = statSync(file, { bigint: true });
    const stamp = `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
    const hit = revCache.get(id);
    if (hit?.stamp === stamp) return hit.rev;
    const rev = revision(readFileSync(file, "utf8"));
    revCache.set(id, { stamp, rev });
    return rev;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

/** The last write we made to each document, and the last save accepted from each tab. */
const writes = new Map<string, { rev: string; session: string; seqs: Map<string, number> }>();

export function loadDoc(id: string): LoadedDoc {
  const markdown = readDoc(id);
  return { markdown, rev: revision(markdown), writers: Object.fromEntries(writes.get(id)?.seqs ?? []) };
}

/**
 * Save, unless the file has changed since the revision the edit started from. Reading,
 * comparing and writing happen in one synchronous step, so two saves can't interleave.
 */
export function saveDoc(id: string, req: SaveRequest): SaveResult {
  if (typeof req.markdown !== "string") throw new Error("The save had no text; nothing was changed.");
  const file = fileFor(id);
  const current = existsSync(file) ? readFileSync(file, "utf8") : null;
  const rev = current === null ? null : revision(current);
  const last = writes.get(id);
  const seqs = last?.seqs ?? new Map<string, number>();
  const session = String(req.session ?? "");
  const seq = Number(req.seq ?? 0);
  const done = (r: string): SaveResult => ({ ok: true, rev: r, savedAt: Date.now() });

  // A save that arrives after a later one from the same tab (page closing) is old news.
  if (session && rev !== null && last?.rev === rev && last.session === session && seq < (seqs.get(session) ?? 0)) return done(rev);

  if (current !== req.markdown) {
    const own = !!session && rev !== null && last?.session === session && last.rev === rev;
    const agreed = req.base === undefined || req.base === rev || (own && req.base !== null);
    if (!agreed) return { ok: false, conflict: true, deleted: current === null, markdown: current ?? "", rev };
    if (current !== null) {
      const dir = sidecarDir(id);
      if (req.keep) snapshot(dir, current, req.keep);
      else if (req.base === undefined) snapshot(dir, current, "replaced");
      else snapshotBeforeSave(dir, current, req.markdown);
    }
    writeFileAtomic(file, req.markdown);
  }
  const next = revision(req.markdown);
  if (session) {
    seqs.delete(session);
    seqs.set(session, seq);
    while (seqs.size > 20) seqs.delete(seqs.keys().next().value!);
  }
  writes.set(id, { rev: next, session, seqs });
  return done(next);
}

// ------------------------------------------------------------------ new documents

/** Free only if nothing of an earlier document of that name is left to be mixed up with. */
const isFree = (id: string) => ![fileFor(id), sidecarDir(id), assetsDir(id)].some((p) => existsSync(p));

function freeId(base: string) {
  let id = base;
  for (let n = 2; !isFree(id); n++) id = `${base.slice(0, 110)}-${n}`;
  return id;
}

export function createDoc(title: string, mode: string, purpose = "", level = ""): string {
  const slug = (title || "untitled")
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "untitled";
  const id = freeId(slug);
  const fm = [`title: ${JSON.stringify(title || "Untitled")}`, `mode: ${/^[a-z]+$/.test(mode) ? mode : "general"}`, mode === "curriculum" && isLevel(level) ? `curriculum-level: ${level}` : "", purpose.trim() ? `purpose: ${JSON.stringify(purpose.trim())}` : ""].filter(Boolean);
  writeFileAtomic(fileFor(id), `---\n${fm.join("\n")}\n---\n\n`);
  return id;
}

// ------------------------------------------------------------------ trash

const TRASH = path.join(DOCS_DIR, ".trash");
const TRASHED = /^([\w-]{1,120})-(\d{13})$/;

function moveIfThere(from: string, to: string) {
  if (!existsSync(from)) return;
  mkdirSync(path.dirname(to), { recursive: true });
  renameSync(from, to);
}

/** Deleting moves the file, its history and notes, and its images into documents/.trash. */
export function trashDoc(id: string) {
  mkdirSync(TRASH, { recursive: true });
  let at = Date.now();
  while (existsSync(path.join(TRASH, `${checkId(id)}-${at}.md`))) at++;
  const dest = path.join(TRASH, `${id}-${at}`);
  renameSync(fileFor(id), `${dest}.md`);
  moveIfThere(sidecarDir(id), `${dest}.sidecar`);
  moveIfThere(assetsDir(id), `${dest}.assets`);
  writes.delete(id);
}

export function listTrash(): TrashItem[] {
  if (!existsSync(TRASH)) return [];
  return readdirSync(TRASH)
    .flatMap((f) => {
      const m = f.endsWith(".md") ? f.slice(0, -3).match(TRASHED) : null;
      if (!m) return [];
      try {
        const text = readFileSync(path.join(TRASH, f), "utf8");
        return [{ id: m[0], docId: m[1], title: titleOf(text, m[1]), words: countWords(text), deletedAt: Number(m[2]) }];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.deletedAt - a.deletedAt);
}

/** Put a trashed document back, under its old id if that's still free. Returns its id. */
export function restoreTrashed(trashId: string): string {
  const m = trashId.match(TRASHED);
  if (!m) throw new Error("Invalid trash item");
  const src = path.join(TRASH, trashId);
  if (!existsSync(`${src}.md`)) throw new Error("That document is no longer in the trash.");
  const id = freeId(m[1]);
  // Images first: if this is interrupted, the document is still in the trash to try again.
  moveIfThere(`${src}.assets`, assetsDir(id));
  moveIfThere(`${src}.sidecar`, sidecarDir(id));
  if (id !== m[1]) {
    const text = readFileSync(`${src}.md`, "utf8");
    const moved = text.replaceAll(`assets/${m[1]}/`, `assets/${id}/`);
    if (moved !== text) writeFileAtomic(`${src}.md`, moved);
  }
  renameSync(`${src}.md`, fileFor(id));
  return id;
}
