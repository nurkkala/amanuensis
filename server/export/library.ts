// Citation styles and Word templates: the ones shipped with Amanuensis, and the author's own.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { ExportLook, LibraryItem } from "../../shared/export.js";
import { DATA_DIR } from "../settings.js";
import { readZip } from "./zip.js";

export const ASSETS = path.join(import.meta.dirname, "assets", path.sep);

const BUNDLED: Record<string, { name: string; file: string }> = {
  apa: { name: "APA, 7th edition", file: "apa.csl" },
  ieee: { name: "IEEE", file: "ieee.csl" },
  chicago: { name: "Chicago (author-date)", file: "chicago-author-date.csl" },
  nature: { name: "Nature", file: "nature.csl" },
  vancouver: { name: "Vancouver", file: "nlm-citation-sequence.csl" },
  acm: { name: "ACM", file: "association-for-computing-machinery.csl" },
  harvard: { name: "Harvard (Cite Them Right)", file: "harvard-cite-them-right.csl" },
  mla: { name: "MLA, 9th edition", file: "modern-language-association.csl" },
};

export type LibraryKind = "styles" | "templates";
const EXT: Record<LibraryKind, string> = { styles: ".csl", templates: ".docx" };
const OWN_ID = /^own-[a-z0-9-]{1,80}$/;

const folder = (kind: LibraryKind) => path.join(DATA_DIR, "export", kind);

function own(kind: LibraryKind): LibraryItem[] {
  const dir = folder(kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(EXT[kind]) && OWN_ID.test(f.slice(0, -EXT[kind].length)))
    .map((f) => {
      const id = f.slice(0, -EXT[kind].length);
      const title = kind === "styles" ? cslTitle(readFileSync(path.join(dir, f), "utf8")) : "";
      return { id, name: title || id.slice(4).replace(/-/g, " "), own: true };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export const listStyles = (): LibraryItem[] => [...Object.entries(BUNDLED).map(([id, s]) => ({ id, name: s.name, own: false })), ...own("styles")];
export const listTemplates = (): LibraryItem[] => own("templates");

function ownFile(kind: LibraryKind, id: string): string | null {
  if (!OWN_ID.test(id)) return null;
  const file = path.join(folder(kind), id + EXT[kind]);
  return existsSync(file) ? file : null;
}

/** An unknown style (one since removed, say) falls back to APA. */
export function styleFile(id: string): string {
  const bundled = Object.hasOwn(BUNDLED, id) ? BUNDLED[id] : null;
  if (bundled) return path.join(ASSETS, "csl", bundled.file);
  return ownFile("styles", id) ?? path.join(ASSETS, "csl", BUNDLED.apa.file);
}
export const templateFile = (id: string) => ownFile("templates", id);
export const lookFile = (look: ExportLook) => path.join(ASSETS, "docx", `${look}.docx`);

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const cslTitle = (xml: string) => unescapeXml(xml.match(/<title(?:\s[^>]*)?>([^<]{1,200})<\/title>/)?.[1].trim() ?? "");

/** Throws with a readable reason when the file can't be used. */
export function checkStyle(xml: string) {
  if (!/<style\b[^>]*xmlns="http:\/\/purl\.org\/net\/xbiblio\/csl"/.test(xml)) throw new Error("That isn't a citation style. Choose a .csl file, such as one from zotero.org/styles.");
  if (/<!(DOCTYPE|ENTITY)/i.test(xml)) throw new Error("That style file has parts that aren't allowed (a DOCTYPE).");
  const parent = xml.match(/<link\b[^>]*rel="independent-parent"[^>]*>/)?.[0];
  if (parent) {
    const name = parent.match(/href="[^"]*\/([^"/]+)"/)?.[1] ?? "another style";
    throw new Error(`That style only points to another one, “${name}”. Add the file for “${name}” instead; it gives the same result.`);
  }
  if (!/<bibliography\b/.test(xml) && !/<citation\b/.test(xml)) throw new Error("That style has no citation or bibliography rules.");
}

export function checkTemplate(data: Buffer) {
  let files;
  try {
    files = readZip(data);
  } catch {
    throw new Error("That isn't a Word document. Choose a .docx file.");
  }
  if (!files.has("word/document.xml") || !files.has("word/styles.xml")) throw new Error("That isn't a Word document with styles. Choose a .docx file.");
}

export function addToLibrary(kind: LibraryKind, fileName: string, data: Buffer): LibraryItem {
  if (kind === "styles") checkStyle(data.toString("utf8"));
  else checkTemplate(data);
  const slug =
    path
      .basename(fileName)
      .replace(/\.[^.]*$/, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || (kind === "styles" ? "style" : "template");
  mkdirSync(folder(kind), { recursive: true });
  const id = `own-${slug}`;
  // Adding a file with the same name again replaces it, as when a template is revised.
  writeFileSync(path.join(folder(kind), id + EXT[kind]), data);
  return own(kind).find((i) => i.id === id)!;
}

export function removeFromLibrary(kind: LibraryKind, id: string) {
  const file = ownFile(kind, id);
  if (file) rmSync(file);
}
