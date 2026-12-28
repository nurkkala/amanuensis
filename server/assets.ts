// The pictures that belong to a document: documents/assets/<docId>/…
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { docExists, DOCS_DIR } from "./docs.js";
import { identify, MAX_IMAGE, MIME, readLocalImage, type Picture } from "./export/images.js";

const DOC_ID = /^[\w-]{1,120}$/;

function folderFor(docId: string): string {
  if (!DOC_ID.test(docId)) throw new Error("Invalid document id");
  if (!docExists(docId)) throw Object.assign(new Error("That document no longer exists."), { code: "ENOENT" });
  return path.join(DOCS_DIR, "assets", docId);
}

/** A file name that needs no escaping in Markdown, a URL or LaTeX. The type decides the extension. */
export function assetName(wanted: string, type: Picture["type"]): string {
  const base = (wanted.split(/[\\/]/).pop() ?? "")
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return `${base || "image"}.${type}`;
}

/** Store a picture and return how the document should refer to it. The same picture is stored once. */
export function saveAsset(docId: string, wanted: string, data: Buffer): string {
  const dir = folderFor(docId);
  if (!data.length) throw new Error("The file is empty.");
  if (data.length > MAX_IMAGE) throw new Error("The picture is larger than 25 MB.");
  const picture = identify(data);
  if (!picture) throw new Error("That isn't a picture Amanuensis can use. PNG, JPEG, GIF, WebP, AVIF and SVG work.");
  mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(dir)) {
    const file = path.join(dir, f);
    if (/^[a-z0-9-]+\.\w+$/.test(f) && f.endsWith(`.${picture.type}`) && statSync(file).size === picture.data.length && readFileSync(file).equals(picture.data)) return `assets/${docId}/${f}`;
  }
  const first = assetName(wanted, picture.type);
  let name = first;
  for (let n = 2; existsSync(path.join(dir, name)); n++) name = first.replace(/(\.\w+)$/, `-${n}$1`);
  // Complete before it has its real name, so a crash can't leave half a picture.
  const tmp = path.join(dir, `.${name}.${process.pid}.tmp`);
  try {
    writeFileSync(tmp, picture.data, { flag: "wx", flush: true });
    renameSync(tmp, path.join(dir, name));
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
  return `assets/${docId}/${name}`;
}

/** Copy a picture from another document (its figure was pasted here). */
export async function copyAsset(docId: string, src: string): Promise<string> {
  folderFor(docId);
  const from = /^assets\/([\w-]{1,120})\/(.+)$/.exec(src);
  if (!from) throw new Error("That isn't a stored picture.");
  const { data } = await readLocalImage(src, DOCS_DIR, from[1]);
  return saveAsset(docId, from[2], data);
}

/** A stored picture, by the same rules as exports: only from this document's folder, by content, SVG made safe. */
export async function readAsset(docId: string, name: string): Promise<{ mime: string; data: Buffer }> {
  folderFor(docId);
  const picture = await readLocalImage(`assets/${docId}/${name.split("/").map(encodeURIComponent).join("/")}`, DOCS_DIR, docId);
  return { mime: MIME[picture.type], data: picture.data };
}
