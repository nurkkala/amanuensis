import type { CslItem } from "../../shared/csl";
import type { Level } from "../../shared/curriculum";
import type { Source, WritingMode } from "../../shared/schemas";
import { readFrontMatter, writeFrontMatter, type FrontMatterSource } from "./frontmatter";
import { referenceFromCsl, referenceToCsl } from "./reference";

/** A bibliography entry, stored in the document's YAML front matter (CSL-ish, Pandoc-friendly). */
export interface Reference {
  id: string;
  title: string;
  URL: string;
  author: string;
  issued: string;
  accessed: string;
  note: string;
  /**
   * The full bibliography entry (CSL), including fields the app doesn't show. The strings above
   * are a readable view of it; lib/reference.ts keeps them in step.
   */
  csl?: CslItem;
}

export interface DocMeta {
  title: string;
  mode: WritingMode;
  /** What the document is for: its goal, scope and outcome. */
  purpose: string;
  audience: string;
  styleNotes: string;
  /** Curriculum only: what the whole document is. Unset until the author says. */
  level?: Level;
  references: Reference[];
  /** The front matter as read from the file, so saving can leave the rest of it alone. */
  source?: FrontMatterSource;
}

export const emptyMeta = (): DocMeta => ({ title: "", mode: "technical", purpose: "", audience: "", styleNotes: "", references: [] });

/** The metadata fields a file's front matter holds, as the app shows them. */
function metaFrom(raw: Record<string, unknown>): DocMeta {
  const meta = emptyMeta();
  const text = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
  meta.title = text(raw.title);
  if (typeof raw.mode === "string") meta.mode = raw.mode as WritingMode;
  meta.purpose = text(raw.purpose);
  meta.audience = text(raw.audience);
  meta.styleNotes = text(raw["style-notes"]);
  // Kept even if it isn't a level now: Settings may not have loaded, or may change back.
  if (/^[a-z][a-z0-9-]*$/.test(text(raw["curriculum-level"]))) meta.level = text(raw["curriculum-level"]);
  if (Array.isArray(raw.references)) meta.references = raw.references.filter((r) => r && typeof r === "object").map((r) => referenceFromCsl(r as CslItem));
  return meta;
}

export function splitFrontMatter(markdown: string): { meta: DocMeta; body: string } {
  const { source, data, body } = readFrontMatter(markdown);
  return { meta: { ...metaFrom(data), source }, body };
}

/** Rebuild the file, changing only the front matter fields that were edited in the app. */
export function joinFrontMatter(meta: DocMeta, body: string): string {
  const source: FrontMatterSource = meta.source ?? { yaml: null, open: "---\n", close: "---\n" };
  const before = metaFrom(source.yaml === null || source.error ? {} : readFrontMatter(source.open + source.yaml + source.close).data);
  const changed = new Map<string, unknown>();
  const set = (key: string, now: string, was: string) => now !== was && changed.set(key, now || undefined);
  if (!meta.source) changed.set("title", meta.title || "Untitled").set("mode", meta.mode);
  else {
    set("title", meta.title, before.title);
    set("mode", meta.mode, before.mode);
  }
  set("purpose", meta.purpose, before.purpose);
  set("audience", meta.audience, before.audience);
  set("style-notes", meta.styleNotes, before.styleNotes);
  set("curriculum-level", meta.level ?? "", before.level ?? "");
  const refs = meta.references.map(referenceToCsl);
  if (JSON.stringify(refs) !== JSON.stringify(before.references.map(referenceToCsl))) changed.set("references", refs.length ? refs : undefined);
  const text = body && !body.endsWith("\n") && !meta.source ? `${body}\n` : body;
  return writeFrontMatter(source, changed, text);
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
