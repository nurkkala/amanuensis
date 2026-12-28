// Bibliographic data as CSL (the JSON/YAML vocabulary Pandoc's citeproc reads), and the
// pure logic around it: cleaning what services return, names and dates, citation keys,
// duplicates, and recognising identifiers.
//
// Pandoc parses the text fields of a YAML bibliography as Markdown, so text is stored
// that way: "*E. coli*", "H~2~O", "p \< 0.05". Use plainText() to show it.

export interface CslName {
  family?: string;
  given?: string;
  literal?: string;
  suffix?: string;
  "non-dropping-particle"?: string;
  "dropping-particle"?: string;
}

export interface CslDate {
  "date-parts"?: (number | string)[][];
  literal?: string;
  raw?: string;
}

/** One bibliography entry. Fields we don't know are kept as they are. */
export interface CslItem {
  id?: string;
  type?: string;
  title?: string;
  author?: CslName[] | string;
  editor?: CslName[] | string;
  issued?: CslDate | string | number;
  accessed?: CslDate | string | number;
  "container-title"?: string;
  volume?: string | number;
  issue?: string | number;
  page?: string | number;
  publisher?: string;
  DOI?: string;
  URL?: string;
  abstract?: string;
  note?: string;
  [field: string]: unknown;
}

/** Where a work's standing has changed since publication, from Crossref or PubMed. */
export interface WorkNotice {
  kind: "retracted" | "concern";
  /** e.g. "Retraction", "Expression of concern". */
  label: string;
  date: string;
  url: string;
}

/** A work found by a search or looked up by its identifier. */
export interface Paper {
  csl: CslItem;
  /** Plain text; empty if the service had none. */
  abstract: string;
  /** The page to open: a DOI link where there is one. */
  url: string;
  /** The services that returned it. */
  via: string[];
  notice?: WorkNotice;
}

// ---------------------------------------------------------------- text

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", times: "×", alpha: "α", beta: "β", gamma: "γ", delta: "δ", mu: "μ", eacute: "é", egrave: "è", ouml: "ö", uuml: "ü", auml: "ä", ccedil: "ç", ntilde: "ñ", oslash: "ø", aring: "å", szlig: "ß", copy: "©", reg: "®", deg: "°", plusmn: "±", minus: "−", thinsp: " ", ensp: " ", emsp: " " };

export function decodeEntities(s: string): string {
  return s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name] ?? NAMED[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Escape what Markdown would otherwise treat as markup. */
export function escapeMarkdown(s: string): string {
  return s
    .replace(/[\\*`$~^]/g, "\\$&")
    .replace(/<(?=[A-Za-z/!?])/g, "\\<")
    .replace(/(^|[^\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, (m) => m.replace("_", "\\_"))
    .replace(/(^|[^\p{L}\p{N}])@(?=[\p{L}\p{N}_{])/gu, "$1\\@")
    .replace(/\[(?=[^\]]*\]\()/g, "\\[");
}

/** A service's title (HTML or JATS tags, entities) as Markdown. */
export function markupToMarkdown(html: string): string {
  // Entities can be doubly encoded ("&amp;lt;i&amp;gt;"), so decode once before reading tags.
  const src = squash(html.replace(/&amp;(?=#?\w+;)/g, "&").replace(/<(mml:)?math[\s\S]*?<\/(mml:)?math>/gi, (m) => ` ${m.replace(/<[^>]+>/g, "")} `));
  let out = "";
  for (const part of src.split(/(<\/?[a-zA-Z][^<>]*>)/)) {
    const tag = part.match(/^<\/?(?:jats:)?([a-zA-Z]+)[^<>]*>$/)?.[1].toLowerCase();
    if (!tag) out += escapeMarkdown(decodeEntities(part));
    else if (tag === "i" || tag === "em" || tag === "italic") out += "*";
    else if (tag === "b" || tag === "strong" || tag === "bold") out += "**";
    else if (tag === "sub") out += "~";
    else if (tag === "sup") out += "^";
    else if (tag === "br" || tag === "p") out += " ";
  }
  // Emphasis with nothing in it, or with a space just inside, would print as asterisks.
  out = out.replace(/(\*{1,2})( *)([^*]*?)( *)\1/g, (_, m, a, body, b) => (body ? `${a}${m}${body}${m}${b}` : a + b));
  // Pandoc needs spaces inside sub/superscripts escaped.
  out = out.replace(/(?<!\\)([~^])([^~^]+)\1/g, (_, m, body) => `${m}${body.replace(/ /g, "\\ ")}${m}`);
  return squash(out);
}

/** Stored Markdown as plain text, for showing on screen. */
export function plainText(md: unknown): string {
  if (md === null || md === undefined || typeof md === "object") return "";
  const kept: string[] = [];
  return String(md)
    .replace(/\\([\\`*_{}[\]()#+\-.!~^$<>@"' ])/g, (_, c) => `\u0001${kept.push(c) - 1}\u0002`)
    .replace(/\[([^\]]*)\]\{\.nocase\}/g, "$1")
    .replace(/(\*{1,3})(?=\S)([^*]+?)\1/g, "$2")
    .replace(/(^|[^\p{L}\p{N}])_([^_]+)_(?![\p{L}\p{N}])/gu, "$1$2")
    .replace(/([~^])([^\s~^]+)\1/g, "$2")
    .replace(/\u0001(\d+)\u0002/g, (_, i) => kept[Number(i)]);
}

/** Abstracts come as JATS XML, HTML or text; keep the words, with a space between blocks. */
export function abstractText(raw: string): string {
  const noHeading = raw.replace(/<(jats:)?title>\s*(abstract|summary)\s*<\/(jats:)?title>/gi, " ");
  return squash(
    decodeEntities(
      noHeading
        .replace(/<\/(jats:)?title>/gi, ": ")
        .replace(/<\/?(jats:)?(sub|sup|i|b|em|strong|italic|bold)>/gi, "")
        .replace(/<\/?[a-zA-Z][^<>]*>/g, " "),
    ),
  ).replace(/^abstract[:.\s]+(?=[A-Z])/i, "");
}

// ---------------------------------------------------------------- names and dates

const PARTICLES = /^(?:(?:van|von|der|den|de|del|della|di|da|dos|du|la|le|ter|ten|zu|zur|af|av|bin|ibn|al|el|st\.?)\s+)+/;

/** "Family, Given", "Given Family" or "{An Organisation}" to a structured name. */
export function parseName(text: string): CslName {
  const s = squash(text);
  if (/^\{.*\}$/.test(s)) return { literal: s.slice(1, -1).trim() };
  const parts = s.split(/\s*,\s*/).filter(Boolean);
  if (parts.length >= 3 && /^(jr|sr|i{1,3}|iv|phd|md)\.?$/i.test(parts[1])) return withParticle({ family: parts[0], given: parts.slice(2).join(" "), suffix: parts[1] });
  if (parts.length >= 2) return withParticle({ family: parts[0], given: parts.slice(1).join(", ") });
  if (/\b(?:organi[sz]ation|institute|university|committee|consortium|collaboration|group|agency|association|society|foundation|department|ministry|council|commission|corporation|company|team|project|network|inc|ltd|llc|gmbh)\b/i.test(s)) return { literal: s };
  const words = s.split(" ");
  if (words.length === 1) return { literal: s };
  let suffix: string | undefined;
  if (words.length > 2 && /^(jr|sr|ii|iii|iv)\.?$/i.test(words[words.length - 1])) suffix = words.pop();
  // "Ludwig van Beethoven": the family name starts at the first lower-case particle.
  let at = words.findIndex((w, i) => i > 0 && i < words.length - 1 && PARTICLES.test(`${w} `));
  if (at < 0) at = words.length - 1;
  return withParticle({ given: words.slice(0, at).join(" "), family: words.slice(at).join(" "), ...(suffix ? { suffix } : {}) });
}

function withParticle(n: CslName): CslName {
  const m = n.family?.match(PARTICLES);
  if (m && n.family!.length > m[0].length) return { ...n, "non-dropping-particle": m[0].trim(), family: n.family!.slice(m[0].length) };
  return n;
}

/** Any stored author value as a list of names. */
export function namesOf(value: unknown): CslName[] {
  if (!value) return [];
  if (typeof value === "string") return splitNames(value).map(parseName);
  const list = Array.isArray(value) ? value : [value];
  return list.flatMap((n) => {
    if (typeof n === "string") return n.trim() ? [parseName(n)] : [];
    if (!n || typeof n !== "object") return [];
    const o = n as Record<string, unknown>;
    if (o.family || o.literal || o.given) return [o as CslName];
    return typeof o.name === "string" ? [parseName(o.name)] : [];
  });
}

function splitNames(s: string): string[] {
  const parts = s.split(/\s*;\s*|\s+and\s+|\s+&\s+|\n/).filter((x) => x.trim());
  if (parts.length > 1) return parts.map((p) => p.replace(/^,|,$/g, ""));
  // "A. Smith, B. Jones, C. Lee" is a list; "Smith, Jane" is one person.
  const commas = s.split(/\s*,\s*/).filter(Boolean);
  return commas.length > 1 && commas.every((c) => /\s/.test(c)) ? commas : [s];
}

export const familyOf = (n: CslName) => n.literal ?? ([n["non-dropping-particle"], n.family].filter(Boolean).join(" ") || n.given || "");

/** "Family, Given", as edited in the reference form and written to BibTeX. */
export function nameLine(n: CslName): string {
  if (n.literal) return `{${n.literal}}`;
  return [familyOf(n), n.suffix, n.given].filter(Boolean).join(", ");
}

/** "LeCun, Bengio and Hinton" or "Vaswani et al." */
export function shortAuthors(value: unknown): string {
  const f = namesOf(value).map((n) => plainText(familyOf(n)));
  if (f.length <= 1) return f[0] ?? "";
  if (f.length <= 3) return `${f.slice(0, -1).join(", ")} and ${f[f.length - 1]}`;
  return `${f[0]} et al.`;
}

/** Every author, readable: "Yann LeCun, Yoshua Bengio". */
export function allAuthors(value: unknown): string {
  return namesOf(value)
    .map((n) => plainText(n.literal ?? [n.given, familyOf(n), n.suffix].filter(Boolean).join(" ")))
    .join(", ");
}

/** "2015-05-27", "2015-05", "2015", or the text as given. */
export function dateText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return dateText(value[0]);
  if (typeof value !== "object") return "";
  const d = value as CslDate & { year?: unknown; month?: unknown; day?: unknown };
  const parts = d["date-parts"]?.[0] ?? (d.year ? [d.year, d.month, d.day].filter(Boolean) : []);
  if (parts.length && parts[0]) return parts.map((p, i) => String(p).padStart(i ? 2 : 4, "0")).join("-");
  return d.literal ?? d.raw ?? "";
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function monthNumber(s: string): number {
  if (/^\d{1,2}$/.test(s.trim())) return Number(s) >= 1 && Number(s) <= 12 ? Number(s) : 0;
  return MONTHS.indexOf(s.trim().slice(0, 3).toLowerCase()) + 1;
}

/** Read a date from the shapes people and services write. Undefined if there's no year in it. */
export function parseDate(text: string): CslDate | undefined {
  const s = squash(String(text));
  if (!s) return undefined;
  const make = (y: string | number, m = 0, d = 0): CslDate => ({ "date-parts": [[Number(y), ...(m >= 1 && m <= 12 ? [m, ...(d >= 1 && d <= 31 ? [d] : [])] : [])]] });
  let m = s.match(/^(\d{4})(?:[-/.](\d{1,2})(?:[-/.](\d{1,2}))?)?(?:T.*| \d.*)?$/);
  if (m) return make(m[1], Number(m[2] ?? 0), Number(m[3] ?? 0));
  m = s.match(/(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,})\.?,?\s+(\d{4})/);
  if (m && monthNumber(m[2])) return make(m[3], monthNumber(m[2]), Number(m[1]));
  m = s.match(/([A-Za-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})/);
  if (m && monthNumber(m[1])) return make(m[3], monthNumber(m[1]), Number(m[2]));
  m = s.match(/([A-Za-z]{3,})\.?,?\s+(\d{4})/) ?? null;
  if (m && monthNumber(m[1])) return make(m[2], monthNumber(m[1]));
  m = s.match(/(\d{4})\s+([A-Za-z]{3,})(?:\s+(\d{1,2}))?/);
  if (m && monthNumber(m[2])) return make(m[1], monthNumber(m[2]), Number(m[3] ?? 0));
  m = s.match(/\b(1[4-9]\d\d|20\d\d)\b/);
  return m ? make(m[1]) : undefined;
}

export const yearOf = (item: CslItem) => dateText(item.issued).match(/\d{4}/)?.[0] ?? "";

// ---------------------------------------------------------------- identifiers

const DOI = /10\.\d{4,9}\/[^\s"]+/i;

/** The bare DOI in a string or link, lower-cased (DOIs ignore case), or "". */
export function cleanDoi(text: unknown): string {
  let s = plainText(text);
  if (/^https?:/i.test(s) || /%[0-9a-f]{2}/i.test(s)) {
    try {
      s = decodeURIComponent(s.replace(/[?#].*$/, ""));
    } catch {
      /* leave as is */
    }
  }
  let doi = s.match(DOI)?.[0] ?? "";
  // Drop punctuation that belongs to the sentence around it, keeping balanced brackets.
  for (;;) {
    const last = doi.slice(-1);
    const unbalanced = (o: string, c: string) => last === c && doi.split(c).length > doi.split(o).length;
    if (/[.,;:'’”]/.test(last) || unbalanced("(", ")") || unbalanced("[", "]") || unbalanced("{", "}") || unbalanced("<", ">")) doi = doi.slice(0, -1);
    else break;
  }
  return doi.toLowerCase();
}

export const doiUrl = (doi: string) => `https://doi.org/${doi.replace(/[<>#%?"{}|\\^`[\] ]/g, encodeURIComponent)}`;

const ARXIV_NEW = /\d{4}\.\d{4,5}/;
const ARXIV_OLD = /[a-z-]+(?:\.[A-Z]{2})?\/\d{7}/;

export function cleanIsbn(text: string): string {
  const s = text.replace(/^isbn(?:-1[03])?:?\s*/i, "").replace(/[\s-]/g, "").toUpperCase();
  if (/^\d{13}$/.test(s)) return /^97[89]/.test(s) && [...s].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0) % 10 === 0 ? s : "";
  if (/^\d{9}[\dX]$/.test(s)) return [...s].reduce((a, c, i) => a + (c === "X" ? 10 : Number(c)) * (10 - i), 0) % 11 === 0 ? s : "";
  return "";
}

export type Identifier = { kind: "doi" | "arxiv" | "pmid" | "isbn" | "url"; value: string };

/** What a string identifies, or null if it's just words. */
export function identify(input: string): Identifier | null {
  const s = input.trim().replace(/^<|>$/g, "");
  if (!s) return null;
  let m = s.match(/^(?:https?:\/\/)?(?:[\w-]+\.)?arxiv\.org\/(?:abs|pdf|html|format)\/([^\s?#]+)/i);
  if (m) {
    const id = m[1].replace(/\.pdf$/i, "").replace(/v\d+$/i, "");
    if (new RegExp(`^(?:${ARXIV_NEW.source}|${ARXIV_OLD.source})$`).test(id)) return { kind: "arxiv", value: id };
  }
  m = s.match(/^(?:https?:\/\/)?(?:pubmed\.ncbi\.nlm\.nih\.gov|(?:www\.)?ncbi\.nlm\.nih\.gov\/pubmed)\/(\d{1,9})(?!\d)/i);
  if (m) return { kind: "pmid", value: m[1] };
  m = s.match(new RegExp(`^arxiv[:\\s]\\s*(${ARXIV_NEW.source}|${ARXIV_OLD.source})(?:v\\d+)?$`, "i")) ?? s.match(new RegExp(`^(${ARXIV_NEW.source}|${ARXIV_OLD.source})(?:v\\d+)?$`));
  if (m) return { kind: "arxiv", value: m[1] };
  m = s.match(/^pmid[:\s]\s*(\d{1,9})$/i) ?? s.match(/^(\d{5,8})$/);
  if (m) return { kind: "pmid", value: m[1] };
  const doi = cleanDoi(s);
  if (doi && !/\s/.test(s.replace(/^doi[:\s]\s*/i, "")) && (/^(?:doi[:\s]\s*)?10\./i.test(s) || /^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i.test(s))) {
    const ax = doi.match(/^10\.48550\/arxiv\.(.+)$/);
    return ax ? { kind: "arxiv", value: ax[1].replace(/v\d+$/, "") } : { kind: "doi", value: doi };
  }
  const isbn = cleanIsbn(s);
  if (isbn) return { kind: "isbn", value: isbn };
  if (/^https?:\/\/\S+$/i.test(s)) return { kind: "url", value: s };
  if (/^(?:www\.)?[\w-]+(?:\.[\w-]+)+\/\S*$/.test(s) || /^www\.\S+\.\S+$/.test(s)) return { kind: "url", value: `https://${s}` };
  return null;
}

/** Several identifiers pasted together (one per line, or separated by spaces or commas). */
export function identifyAll(input: string): Identifier[] | null {
  const whole = identify(input);
  if (whole) return [whole];
  const lines = input.split(/\n/).map((l) => l.trim()).filter(Boolean);
  const out: Identifier[] = [];
  for (const line of lines) {
    const one = identify(line);
    if (one) {
      out.push(one);
      continue;
    }
    // Keep "PMID: 123" together.
    const bits = line.replace(/\b(pmid|doi|arxiv|isbn)\s*:?\s+/gi, "$1:").split(/[\s,;]+/).filter(Boolean).map(identify);
    if (bits.length && bits.every(Boolean)) out.push(...(bits as Identifier[]));
    else return null;
  }
  return out.length ? out : null;
}

// ---------------------------------------------------------------- cleaning what services send

/** Crossref and DataCite type names that differ from CSL's. */
const TYPES: Record<string, string> = {
  "journal-article": "article-journal",
  "proceedings-article": "paper-conference",
  "conference-paper": "paper-conference",
  "book-chapter": "chapter",
  "book-section": "chapter",
  "book-part": "chapter",
  "reference-entry": "entry",
  "edited-book": "book",
  "reference-book": "book",
  "book-set": "book",
  "book-series": "book",
  monograph: "book",
  proceedings: "book",
  "posted-content": "article",
  preprint: "article",
  dissertation: "thesis",
  "report-component": "report",
  "report-series": "report",
  "peer-review": "review",
  database: "dataset",
  journal: "periodical",
  "journal-issue": "periodical",
  other: "document",
  component: "document",
};

const TEXT_FIELDS = ["title", "title-short", "container-title", "collection-title", "publisher", "publisher-place", "event-title", "event-place", "genre", "archive", "medium", "version"];
const PLAIN_FIELDS = ["volume", "issue", "page", "number", "edition", "number-of-pages", "collection-number", "chapter-number", "ISBN", "PMID", "PMCID", "note", "citation-key"];

const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);

function cleanDate(v: unknown): CslDate | undefined {
  if (!v) return undefined;
  if (typeof v === "string" || typeof v === "number") return parseDate(String(v)) ?? { literal: String(v) };
  const d = v as CslDate;
  const range = (d["date-parts"] ?? []).map((p) => p.map(Number).filter((n) => Number.isFinite(n) && n !== 0)).filter((p) => p.length);
  if (range.length) return { "date-parts": range };
  const text = d.literal ?? d.raw;
  return text ? (parseDate(text) ?? { literal: text }) : undefined;
}

function cleanNames(v: unknown): CslName[] | undefined {
  const out = namesOf(v)
    .map((n) => {
      const c: CslName = {};
      for (const k of ["family", "given", "literal", "suffix", "non-dropping-particle", "dropping-particle"] as const) if (n[k]) c[k] = squash(decodeEntities(String(n[k])));
      const only = (n as { name?: string }).name;
      if (!c.family && !c.literal && only) c.literal = squash(only);
      if (!c.family && !c.literal && c.given) return { literal: c.given };
      return c;
    })
    .filter((n) => n.family || n.literal);
  return out.length ? out : undefined;
}

/**
 * Reduce CSL-ish JSON from Crossref, DataCite, Zotero or a file to clean CSL: only
 * bibliographic fields, correct types, text as Markdown. `markdown` says the text is
 * already Markdown.
 */
export function cleanCsl(raw: Record<string, unknown>, opts: { markdown?: boolean } = {}): CslItem {
  const text = (v: unknown) => (opts.markdown ? squash(String(v)) : markupToMarkdown(String(v)));
  const out: CslItem = {};
  const type = String(raw.type ?? "document");
  out.type = TYPES[type] ?? type;
  for (const k of TEXT_FIELDS) {
    const v = first(raw[k]);
    if (v !== undefined && v !== null && v !== "") out[k] = text(v);
  }
  const subtitle = first(raw.subtitle);
  if (subtitle && out.title && !plainText(out.title).toLowerCase().includes(plainText(text(subtitle)).toLowerCase())) out.title += `: ${text(subtitle)}`;
  for (const k of ["author", "editor", "translator", "container-author", "collection-editor"]) {
    const names = cleanNames(raw[k]);
    if (names) out[k] = names;
  }
  const issued = cleanDate(raw.issued) ?? cleanDate(raw.published);
  if (issued) out.issued = issued;
  const accessed = cleanDate(raw.accessed);
  if (accessed) out.accessed = accessed;
  const originalDate = cleanDate(raw["original-date"]);
  if (originalDate) out["original-date"] = originalDate;
  for (const k of PLAIN_FIELDS) {
    const v = first(raw[k]);
    if (v !== undefined && v !== null && v !== "" && typeof v !== "object") out[k] = squash(String(v));
  }
  const doi = cleanDoi(raw.DOI);
  if (doi) out.DOI = doi;
  const url = String(raw.URL ?? "");
  // A doi.org link repeats the DOI.
  if (/^https?:\/\//i.test(url) && !(doi && /^https?:\/\/(dx\.)?doi\.org\//i.test(url))) out.URL = opts.markdown ? url : escapeUrl(url);
  if (typeof raw.language === "string" && raw.language && !/^en/i.test(raw.language)) out.language = raw.language;
  return out;
}

/** Pandoc reads even URL fields as Markdown: "/~user/a~b" would lose its tildes. */
export const escapeUrl = (url: string) => url.replace(/[\\*`$~^]/g, (c) => `\\${c}`).replace(/(^|\W)_|_(?=\W|$)/g, (m) => m.replace("_", "\\_"));

// ---------------------------------------------------------------- keys

const LATIN: Record<string, string> = { ß: "ss", ø: "o", Ø: "O", æ: "ae", Æ: "AE", œ: "oe", Œ: "OE", ł: "l", Ł: "L", đ: "d", Đ: "D", ð: "d", þ: "th", ı: "i" };
const ascii = (s: string) =>
  s
    .replace(/[^\x00-\x7f]/g, (c) => LATIN[c] ?? c)
    .normalize("NFD")
    .replace(/[^a-zA-Z0-9]+/g, "")
    .toLowerCase();

const STOP = new Set("a an and the of on in for to with from by at is are be as or how why what when der die das le la les el los un une ein eine".split(" "));

/** A readable key: smith2020, or who2021, or nist-timer for an undated page. */
export function baseKey(item: CslItem): string {
  const who = namesOf(item.author)[0] ?? namesOf(item.editor)[0];
  const words = plainText(item.title).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2 && !STOP.has(w.toLowerCase())).map(ascii).filter(Boolean);
  let base = "";
  if (who?.family) base = ascii(who.family);
  else if (who?.literal) {
    const parts = who.literal.split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w.toLowerCase()));
    base = parts.length > 2 ? ascii(parts.map((w) => [...w][0]).join("")) : ascii(parts[0] ?? "");
  }
  const year = yearOf(item);
  if (!base) {
    let host = "";
    try {
      const names = new URL(plainText(item.URL)).hostname.replace(/^www\./, "").split(".");
      host = ascii(names.length > 2 ? names[names.length - 2].length > 3 ? names[names.length - 2] : names[0] : names[0]);
    } catch {
      /* no URL */
    }
    base = host || words.shift() || "ref";
    if (!year && words[0] && words[0] !== base) return `${base}-${words[0]}`.slice(0, 32);
  }
  return `${base.slice(0, 24)}${year}` || "ref";
}

/** Keep only characters that work in Pandoc and in the editor's `[@key]`. */
export const sanitizeKey = (key: string) =>
  key
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w:./-]+/g, "-")
    .replace(/^[^A-Za-z0-9_]+|[^A-Za-z0-9_]+$/g, "");

/** `base` if it's free, else base with a, b, c… (or 2, 3… when it doesn't end in a digit). */
export function uniqueKey(base: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((k) => k.toLowerCase()));
  if (!used.has(base.toLowerCase())) return base;
  const letters = /\d$/.test(base);
  for (let n = 0; ; n++) {
    const key = letters && n < 26 ? `${base}${String.fromCharCode(97 + n)}` : `${base}${letters ? "-" : ""}${n + 2}`;
    if (!used.has(key.toLowerCase())) return key;
  }
}

export const makeKey = (item: CslItem, taken: Iterable<string>) => uniqueKey(baseKey(item), taken);

// ---------------------------------------------------------------- duplicates

export const normTitle = (t: unknown) =>
  plainText(t)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/^\W*retracted( article)?\W+/, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export function normUrl(u: unknown): string {
  const s = plainText(u).trim();
  if (!s) return "";
  const doi = /doi\.org\//i.test(s) ? cleanDoi(s) : "";
  if (doi) return `doi:${doi}`;
  try {
    const x = new URL(s);
    for (const k of [...x.searchParams.keys()]) if (/^(utm_|fbclid|gclid|mc_)/.test(k)) x.searchParams.delete(k);
    return `${x.hostname.replace(/^www\./, "")}${decodeURI(x.pathname).replace(/\/+$/, "")}${x.search}`.toLowerCase();
  } catch {
    return s.toLowerCase();
  }
}

/** The arXiv number of an item, from its DOI, number or link. */
export function arxivId(item: CslItem): string {
  const doi = cleanDoi(item.DOI);
  const m = doi.match(/^10\.48550\/arxiv\.(.+?)(?:v\d+)?$/i);
  if (m) return m[1];
  const n = plainText(item.number).match(/^arxiv:\s*(\S+?)(?:v\d+)?$/i);
  if (n) return n[1];
  const id = item.URL ? identify(plainText(item.URL)) : null;
  return id?.kind === "arxiv" ? id.value : "";
}

/** Whether two entries are the same work: same DOI, arXiv number, PMID or link, or the same title and year. */
export function sameWork(a: CslItem, b: CslItem): boolean {
  const da = cleanDoi(a.DOI) || cleanDoi(/doi\.org/i.test(plainText(a.URL)) ? a.URL : "");
  const db = cleanDoi(b.DOI) || cleanDoi(/doi\.org/i.test(plainText(b.URL)) ? b.URL : "");
  if (da && da === db) return true;
  const xa = arxivId(a);
  if (xa && xa === arxivId(b)) return true;
  if (a.PMID && String(a.PMID) === String(b.PMID ?? "")) return true;
  const ua = normUrl(a.URL);
  if (ua && ua === normUrl(b.URL)) return true;
  const ta = normTitle(a.title);
  if (!ta || ta !== normTitle(b.title) ) return false;
  // Same title: different first authors, or years more than one apart, mean different works
  // (a yearly report, or a preprint and its unrelated namesake).
  const fa = ascii(familyOf(namesOf(a.author)[0] ?? {}));
  const fb = ascii(familyOf(namesOf(b.author)[0] ?? {}));
  if (fa && fb && fa !== fb) return false;
  // A short title ("Introduction") needs the same author to count.
  if (ta.length < 15 && !(fa && fa === fb)) return false;
  const ya = Number(yearOf(a));
  const yb = Number(yearOf(b));
  return !ya || !yb || Math.abs(ya - yb) <= 1;
}

/** Merge search results from several services: one entry per work, the fullest data kept. */
export function mergePapers(lists: Paper[][]): Paper[] {
  const out: { paper: Paper; score: number }[] = [];
  for (const list of lists) {
    list.forEach((p, rank) => {
      const score = 1 / (rank + 2);
      const hit = out.find((o) => sameWork(o.paper.csl, p.csl));
      if (!hit) {
        out.push({ paper: { ...p, via: [...p.via] }, score });
        return;
      }
      hit.score += score;
      const a = hit.paper;
      const better = weight(p.csl) > weight(a.csl);
      hit.paper = {
        csl: better ? { ...a.csl, ...p.csl } : { ...p.csl, ...a.csl },
        abstract: a.abstract.length >= p.abstract.length ? a.abstract : p.abstract,
        url: better ? p.url : a.url,
        via: [...new Set([...a.via, ...p.via])],
        notice: a.notice?.kind === "retracted" ? a.notice : (p.notice ?? a.notice),
      };
    });
  }
  return out.sort((x, y) => y.score - x.score).map((o) => o.paper);
}

/** How complete an entry is; a journal version outranks a preprint. */
const weight = (c: CslItem) => (c.type === "article" || c.type === "document" ? 0 : 5) + ["DOI", "author", "container-title", "volume", "issue", "page", "publisher"].filter((k) => c[k]).length;
