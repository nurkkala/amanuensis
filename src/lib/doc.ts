import { parse, stringify } from "yaml";
import type { Source, WritingMode } from "../../shared/schemas";

/** A bibliography entry, stored in the document's YAML front matter (CSL-ish, Pandoc-friendly). */
export interface Reference {
  id: string;
  title: string;
  URL: string;
  author: string;
  issued: string;
  accessed: string;
  note: string;
}

export interface DocMeta {
  title: string;
  mode: WritingMode;
  audience: string;
  styleNotes: string;
  references: Reference[];
}

export const emptyMeta = (): DocMeta => ({ title: "", mode: "technical", audience: "", styleNotes: "", references: [] });

export function splitFrontMatter(markdown: string): { meta: DocMeta; body: string } {
  const m = markdown.match(/^---\n([\s\S]*?)\n---\n?/);
  const meta = emptyMeta();
  if (!m) return { meta, body: markdown };
  try {
    const raw = (parse(m[1]) ?? {}) as Record<string, unknown>;
    if (typeof raw.title === "string") meta.title = raw.title;
    if (typeof raw.mode === "string") meta.mode = raw.mode as WritingMode;
    if (typeof raw.audience === "string") meta.audience = raw.audience;
    if (typeof raw["style-notes"] === "string") meta.styleNotes = raw["style-notes"] as string;
    if (Array.isArray(raw.references))
      meta.references = (raw.references as Record<string, unknown>[]).map((r) => ({
        id: String(r.id ?? ""),
        title: String(r.title ?? ""),
        URL: String(r.URL ?? r.url ?? ""),
        author: String(r.author ?? ""),
        issued: String(r.issued ?? ""),
        accessed: String(r.accessed ?? ""),
        note: String(r.note ?? ""),
      }));
  } catch {
    /* leave defaults */
  }
  return { meta, body: markdown.slice(m[0].length) };
}

export function joinFrontMatter(meta: DocMeta, body: string): string {
  const fm: Record<string, unknown> = { title: meta.title || "Untitled", mode: meta.mode };
  if (meta.audience) fm.audience = meta.audience;
  if (meta.styleNotes) fm["style-notes"] = meta.styleNotes;
  if (meta.references.length)
    fm.references = meta.references.map((r) => {
      const out: Record<string, string> = { id: r.id, type: "webpage", title: r.title };
      if (r.URL) out.URL = r.URL;
      if (r.author) out.author = r.author;
      if (r.issued) out.issued = r.issued;
      if (r.accessed) out.accessed = r.accessed;
      if (r.note) out.note = r.note;
      return out;
    });
  return `---\n${stringify(fm, { lineWidth: 0 }).trimEnd()}\n---\n\n${tidy(body)}\n`;
}

/** Make a citation key like "nist2019" or "man7-clock". */
export function referenceKey(src: { title: string; url: string }, existing: Reference[]): string {
  let base = "ref";
  try {
    const host = new URL(src.url).hostname.replace(/^www\./, "").split(".")[0];
    base = host;
  } catch {
    /* not a URL */
  }
  const word = src.title.toLowerCase().match(/[a-z]{4,}/)?.[0];
  if (word && word !== base) base = `${base}-${word}`;
  base = base.replace(/[^a-z0-9-]/g, "").slice(0, 24) || "ref";
  let key = base;
  for (let n = 2; existing.some((r) => r.id === key); n++) key = `${base}${n}`;
  return key;
}

export function referenceFromSource(src: Source, existing: Reference[]): Reference {
  const match = existing.find((r) => r.URL && r.URL === src.url);
  if (match) return match;
  return {
    id: referenceKey(src, existing),
    title: src.title || src.url,
    URL: src.url,
    author: "",
    issued: "",
    accessed: new Date().toISOString().slice(0, 10),
    note: "",
  };
}

/** Collapse runs of blank lines (left by empty paragraphs and tables) outside code fences. */
function tidy(body: string): string {
  return body
    .trim()
    .split(/(^```[\s\S]*?^```$)/m)
    .map((part, i) => (i % 2 === 1 ? part : part.replace(/\n[ \t\u00a0]*\n(?:[ \t\u00a0]*\n)+/g, "\n\n")))
    .join("");
}
