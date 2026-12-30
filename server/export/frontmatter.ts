// A document's front matter never reaches Pandoc. Metadata such as `bibliography`, `csl` or
// `header-includes` could make Pandoc read other files or run things, so the few fields an
// export needs are read here and rebuilt as plain text.
import { parse as parseYaml } from "yaml";
import type { Inline, MetaValue } from "./ast.js";

const FRONT = /^\uFEFF?---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/;

export interface FrontMatter {
  title: string;
  subtitle: string;
  authors: string[];
  date: string;
  abstract: string;
  keywords: string[];
  lang: string;
  nocite: string[];
  /** The kind of writing, and the level of a curriculum document. */
  mode: string;
  level: string;
  /** CSL JSON, ready for --bibliography. */
  references: Record<string, unknown>[];
  /** The front matter couldn't be read as YAML. */
  broken: boolean;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function splitDocument(markdown: string): { front: FrontMatter; body: string } {
  const front: FrontMatter = { title: "", subtitle: "", authors: [], date: "", abstract: "", keywords: [], lang: "", nocite: [], mode: "", level: "", references: [], broken: false };
  const m = markdown.match(FRONT);
  if (!m) return { front, body: markdown };
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = parseYaml(m[1] ?? "");
    if (isObject(parsed)) raw = parsed;
  } catch {
    front.broken = true;
  }
  front.title = text(raw.title);
  front.subtitle = text(raw.subtitle);
  front.authors = (Array.isArray(raw.author) ? raw.author : [raw.author]).map((a) => text(isObject(a) ? a.name : a)).filter(Boolean);
  front.date = text(raw.date);
  front.mode = text(raw.mode);
  front.level = text(raw["curriculum-level"]);
  front.abstract = text(raw.abstract);
  front.keywords = (Array.isArray(raw.keywords) ? raw.keywords : text(raw.keywords).split(",")).map(text).filter(Boolean);
  front.lang = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(text(raw.lang)) ? text(raw.lang) : "";
  front.nocite = [...(Array.isArray(raw.nocite) ? raw.nocite.map(text).join(" ") : text(raw.nocite)).matchAll(/@(\*|[\w][\w:.#$%&+?<>~/-]*)/g)].map((x) => x[1]);
  if (Array.isArray(raw.references)) front.references = raw.references.filter(isObject).map(toCsl).filter((r) => r.id);
  return { front, body: markdown.slice(m[0].length) };
}

const NAMES = new Set(["author", "editor", "translator", "container-author", "collection-editor", "composer", "director", "interviewer", "recipient", "reviewed-author", "editorial-director", "illustrator", "original-author", "chair", "compiler", "contributor", "curator", "organizer"]);
const DATES = new Set(["issued", "accessed", "event-date", "original-date", "submitted", "available-date"]);

/** Reference fields may be the app's plain strings or full CSL. */
export function toCsl(ref: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: text(ref.id), type: /^[a-z_-]+$/.test(text(ref.type)) ? text(ref.type) : "webpage" };
  for (const [key, value] of Object.entries(ref)) {
    if (key === "id" || key === "type" || !/^[A-Za-z][A-Za-z-]*$/.test(key)) continue;
    const name = key === "url" ? "URL" : key === "doi" ? "DOI" : key;
    if (NAMES.has(name)) {
      const names = Array.isArray(value) ? value.map(nameOf) : text(value).split(/\s*;\s*/).map(nameOf);
      const good = names.filter((n) => n !== null);
      if (good.length) out[name] = good;
    } else if (DATES.has(name)) {
      const date = dateOf(value);
      if (date) out[name] = date;
    } else if (typeof value === "string" || typeof value === "number") {
      if (text(value)) out[name] = typeof value === "number" ? value : text(value);
    } else if (Array.isArray(value) && value.every((v) => typeof v === "string" || typeof v === "number")) {
      out[name] = value.map(String).join(", ");
    }
  }
  return out;
}

/** “Knuth, Donald E.” has parts; “World Health Organization” and “Donald Knuth” are kept as written. */
function nameOf(value: unknown): Record<string, string> | null {
  if (isObject(value)) {
    const out: Record<string, string> = {};
    for (const key of ["family", "given", "literal", "suffix", "dropping-particle", "non-dropping-particle"]) if (text(value[key])) out[key] = text(value[key]);
    return Object.keys(out).length ? out : null;
  }
  const name = text(value);
  if (!name) return null;
  const parts = name.split(/\s*,\s*/);
  return parts.length === 2 && parts[0] && parts[1] ? { family: parts[0], given: parts[1] } : { literal: name };
}

function dateOf(value: unknown): Record<string, unknown> | null {
  if (isObject(value)) {
    const parts = value["date-parts"];
    if (Array.isArray(parts)) {
      const clean = parts.filter(Array.isArray).map((p) => (p as unknown[]).map(Number).filter(Number.isFinite)).filter((p) => p.length);
      return clean.length ? { "date-parts": clean } : null;
    }
    const single = text(value.raw) || text(value.literal);
    if (single) return dateOf(single);
    const ymd = [value.year, value.month, value.day].map(Number);
    const n = ymd.findIndex((x) => !Number.isFinite(x));
    return n === 0 ? null : { "date-parts": [ymd.slice(0, n < 0 ? 3 : n)] };
  }
  if (Array.isArray(value)) return isObject(value[0]) ? dateOf(value[0]) : null;
  const s = text(value);
  const iso = s.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?(?:T.*)?$/);
  if (iso) return { "date-parts": [iso.slice(1).filter(Boolean).map(Number)] };
  return s ? { literal: s } : null;
}

// ------------------------------------------------------------------ plain text → Pandoc

/** Plain text, except for $math$ and typographic quotes. */
export function inlines(source: string): Inline[] {
  const out: Inline[] = [];
  for (const [i, part] of source.split(/(?<![\\$])\$(?=[^\s$])([^$\n]*[^\s$\\])\$(?!\d)/).entries()) {
    if (i % 2) {
      out.push({ t: "Math", c: [{ t: "InlineMath" }, part] });
      continue;
    }
    const smart = part
      .replace(/(^|[\s([{—–-])"/g, "$1“")
      .replace(/"/g, "”")
      .replace(/(^|[\s([{—–-])'(?!\d\ds)/g, "$1‘")
      .replace(/'/g, "’");
    for (const word of smart.split(/(\s+)/)) if (word) out.push(/^\s+$/.test(word) ? { t: "Space" } : { t: "Str", c: word });
  }
  return out;
}

export const metaInlines = (s: string): MetaValue => ({ t: "MetaInlines", c: inlines(s) });
export const metaList = (items: MetaValue[]): MetaValue => ({ t: "MetaList", c: items });
export const metaParagraphs = (s: string): MetaValue => ({ t: "MetaBlocks", c: s.split(/\n\s*\n/).map((p) => ({ t: "Para", c: inlines(p.trim()) })) });

export const metaNocite = (keys: string[]): MetaValue => ({
  t: "MetaInlines",
  c: keys.map((k) => ({
    t: "Cite",
    c: [[{ citationId: k, citationPrefix: [], citationSuffix: [], citationMode: { t: "NormalCitation" }, citationNoteNum: 0, citationHash: 0 }], [{ t: "Str", c: `@${k}` }]],
  })),
});
