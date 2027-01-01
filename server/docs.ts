import { frontMatterFence } from "../shared/frontmatter.js";
import { documentMoved } from "./document-events.js";
import { isLevel } from "../shared/curriculum.js";
import { isUtf8 } from "node:buffer";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, lstatSync } from "node:fs";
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

import {Identities,identityKey} from "./identity.js";
const names=new Identities(DOCS_DIR);
function remember(id:string,file:string){
 names.update(id,path.basename(file),identityKey(lstatSync(file,{bigint:true})));
}
function fileFor(id:string){
 checkId(id);
 const known=names.get(id);
 if(known&&!existsSync(path.join(DOCS_DIR,known)))listDocs();
 return path.join(DOCS_DIR,names.get(id)??id+".md");
}

/** Per-document data kept beside the documents: history, notes and so on. */
export function sidecarDir(id: string) {
  return path.join(DOCS_DIR, ".amanuensis", checkId(id));
}

const assetsDir = (id: string) => path.join(DOCS_DIR, "assets", checkId(id));

export const docExists = (id: string) => existsSync(fileFor(id));

function frontMatter(markdown: string): Record<string, unknown> {
  const m = frontMatterFence(markdown);
  if (!m) return {};
  try {
    return (parseYaml(m[2] ?? "") as Record<string, unknown>) ?? {};
  } catch {
    return {};
  }
}

const titleOf = (markdown: string, fallback: string) => {
  const { title } = frontMatter(markdown);
  return typeof title === "string" && title ? title : fallback;
};

const metadata = new Map<string, { stamp: string; info: DocInfo }>();

export function listDocs(): DocInfo[] {
  const files = readdirSync(DOCS_DIR);
  const present = new Set(files);
  for (const name of metadata.keys()) if (!present.has(name)) metadata.delete(name);
  const entries=files
    .filter((f) => f.endsWith(".md") && !f.startsWith("."))
    .flatMap((f) => {

      const full = path.join(DOCS_DIR, f);
      try {
        const link=lstatSync(full,{bigint:true});
        const stat=link.isSymbolicLink()?statSync(full,{bigint:true}):link;
        if (!stat.isFile()) return [];
        return [{name:f,key:link.isSymbolicLink()?"":identityKey(stat),stat,full}];
      }catch{return []}
    });
  const ids=names.scan(entries.map(({name,key})=>({name,key})));
  return entries.flatMap(({name:f,stat,full})=>{
      const id=ids.get(f)!;
      try{
        const stamp = [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
        const hit = metadata.get(f);
        if (hit?.stamp === stamp && hit.info.id===id) return [hit.info];
        const text = readFileSync(full, "utf8");
        const { title, mode } = frontMatter(text);
        const info = { id, title: typeof title === "string" && title ? title : f.slice(0, -3),
          mode: typeof mode === "string" ? mode : "general", updated: Number(stat.mtimeMs), words: countWords(text) };
        metadata.set(f, { stamp, info });
        return [info];
      } catch {
        return []; // removed while listing, or not a file
      }
    })
    .sort((a, b) => b.updated - a.updated);
}

/** A document's text. Bytes that aren't UTF-8 can't be written back, so such a file is refused. */
function readText(file: string): string {
  const bytes = readFileSync(file);
  if (!isUtf8(bytes)) throw new Error(`${path.basename(file)} isn't UTF-8 text. Amanuensis left it unchanged, because saving it would damage some of its characters. Save it as UTF-8 in another editor, then open it again.`);
  return bytes.toString("utf8");
}

export function readDoc(id: string): string {
  return readText(fileFor(id));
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
    // Any file will do here: this only tells whether it changed.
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
  const current = existsSync(file) ? readText(file) : null;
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
    remember(id,file);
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
  const fm = [`title: ${JSON.stringify(title || "Untitled")}`, `mode: ${/^[a-z]+$/.test(mode) ? mode : "general"}`, mode === "curriculum" && isLevel(level) ? `curriculum-level: ${level}` : "", purpose.trim() ? `purpose: ${JSON.stringify(purpose.trim())}` : ""].filter(Boolean);
  return createMarkdownDoc(title, `---\n${fm.join("\n")}\n---\n\n`);
}

export function createMarkdownDoc(title: string, content: string | ((id: string) => string)): string {
  const slug = (title || "untitled")
    .toLowerCase()
    .replace(/[^\w]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60) || "untitled";
  const id = freeId(slug.startsWith("_external_") ? "doc-" + slug : slug);
  writeFileAtomic(fileFor(id), typeof content === "string" ? content : content(id));
  remember(id,fileFor(id));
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
  const name = names.get(id) ?? path.basename(fileFor(id));
  if (name!==id+".md") writeFileAtomic(dest + ".name", name);
  renameSync(fileFor(id), `${dest}.md`);
  documentMoved(id);
  names.delete(id);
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
  let original="";
  if (existsSync(src + ".name")) {
    const name = readFileSync(src + ".name", "utf8");
    if (path.basename(name) !== name || name.startsWith(".") || !name.endsWith(".md")) throw new Error("Invalid trash filename");
    original=name;
  }
  const taken=!!original&&existsSync(path.join(DOCS_DIR,original));
  const id=freeId(taken||(m[1].startsWith("_external_")&&!isFree(m[1]))?"restored-document":m[1]);
  documentMoved(id);
  // Images first: if this is interrupted, the document is still in the trash to try again.
  moveIfThere(`${src}.assets`, assetsDir(id));
  moveIfThere(`${src}.sidecar`, sidecarDir(id));
  // A file that isn't UTF-8 keeps its old image links: rewriting it would damage it.
  if (id !== m[1] && isUtf8(readFileSync(`${src}.md`))) {
    const text = readFileSync(`${src}.md`, "utf8");
    const moved = text.replaceAll(`assets/${m[1]}/`, `assets/${id}/`);
    if (moved !== text) writeFileAtomic(`${src}.md`, moved);
  }
  const target=original&&id===m[1]?path.join(DOCS_DIR,original):fileFor(id);
  renameSync(src+".md",target);
  remember(id,target);
  return id;
}
