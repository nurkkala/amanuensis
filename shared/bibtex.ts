// BibTeX, RIS and CSL-JSON: reading what reference managers and publishers export, and
// writing BibTeX back out.
import { arxivId, cleanCsl, cleanDoi, dateText, decodeEntities, escapeMarkdown, escapeUrl, monthNumber, nameLine, namesOf, parseDate, parseName, plainText, type CslItem, type CslName } from "./csl";

// ---------------------------------------------------------------- LaTeX text

const COMBINING: Record<string, string> = { "`": "\u0300", "'": "\u0301", "^": "\u0302", "~": "\u0303", "=": "\u0304", u: "\u0306", ".": "\u0307", '"': "\u0308", r: "\u030a", H: "\u030b", v: "\u030c", d: "\u0323", c: "\u0327", k: "\u0328", b: "\u0331" };
const SYMBOL: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", l: "ł", L: "Ł", ae: "æ", AE: "Æ", oe: "œ", OE: "Œ", aa: "å", AA: "Å", i: "ı", j: "ȷ", dh: "ð", DH: "Ð", th: "þ", TH: "Þ", dj: "đ", DJ: "Đ", textendash: "–", textemdash: "—", textquoteright: "’", textquoteleft: "‘", textquotedblleft: "“", textquotedblright: "”", textregistered: "®", texttrademark: "™", textcopyright: "©", copyright: "©", textdegree: "°", ldots: "…", dots: "…", textellipsis: "…", pounds: "£", S: "§", textbackslash: "\\", textasciitilde: "~", textasciicircum: "^", textunderscore: "_", textbar: "|", textless: "<", textgreater: ">", textmu: "μ", textalpha: "α", textbeta: "β", textgamma: "γ" };

/** Accents and symbols to Unicode, leaving other commands and braces alone. */
function accents(s: string): string {
  const put = (mark: string, letter: string) => {
    const base = letter === "\\i" || letter === "ı" ? "i" : letter === "\\j" || letter === "ȷ" ? "j" : letter;
    return (base + COMBINING[mark]).normalize("NFC");
  };
  return (
    s
      // {\"o}, \"{o}, \"o, {\"{o}}, \'{\i}
      .replace(/\\([`'^~=."])\s*\{?(\\[ij](?![a-zA-Z])|[a-zA-Z])\}?/g, (m, mark, l) => fixBrace(m, put(mark, l)))
      // \c{c}, \v s, \H{o}
      .replace(/\\([uvHcdbkr])(?:\s*\{(\\[ij]|[a-zA-Z])\}|\s+(\\[ij](?![a-zA-Z])|[a-zA-Z]))/g, (_, mark, a, b) => put(mark, a ?? b))
      .replace(/\\([a-zA-Z]+)(?:\{\}|\s+|(?![a-zA-Z]))/g, (m, name) => SYMBOL[name] ?? m)
  );
}

/** `\"o}` in `{\"o}` swallows the group's own closing brace; put it back. */
function fixBrace(matched: string, out: string) {
  const open = matched.includes("{");
  const close = matched.endsWith("}");
  return close && !open ? `${out}}` : open && !close ? `${out}` : out;
}

/** Fields whose braces protect capitals: "{B}ayesian {DNA}" → "[Bayesian]{.nocase} DNA". */
function latexToMarkdown(value: string, protect: boolean): string {
  let s = value.trim();
  // Braces around the whole value protect nothing in particular: many exporters add them.
  while (/^\{/.test(s) && matching(s, 0) === s.length - 1) s = s.slice(1, -1).trim();
  const kept: string[] = [];
  const keep = (x: string) => `\u0003${kept.push(x) - 1}\u0004`;
  s = s.replace(/(?<!\\)\$([^$]+)\$/g, (_, tex) => keep(`$${tex.trim()}$`));
  // {\"o} is how BibTeX writes one letter, not a protected capital.
  s = accents(s).replace(/\{([^\x00-\x7f])\}/g, "$1");
  const wrap = (cmds: string, mark: string) => {
    const re = new RegExp(`\\\\(?:${cmds})\\s*\\{([^{}]*)\\}`, "g");
    for (let i = 0; i < 3; i++) s = s.replace(re, (_, body) => (body.trim() ? `${keep(mark)}${body.trim()}${keep(mark)}` : ""));
  };
  wrap("emph|textit|textsl|mkbibemph", "*");
  wrap("textbf|mkbibbold", "**");
  wrap("textsuperscript", "^");
  wrap("textsubscript", "~");
  s = s
    .replace(/\\url\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\href\s*\{[^{}]*\}\s*\{([^{}]*)\}/g, "$1")
    .replace(/\\([&%$#_{}])/g, (_, c) => (c === "{" ? "\u0005" : c === "}" ? "\u0006" : keep(c === "$" ? "\\$" : c === "_" ? "\\_" : c)))
    .replace(/(?<!\\)~/g, "\u00a0")
    .replace(/---/g, "—")
    .replace(/--/g, "–")
    .replace(/``/g, "“")
    .replace(/''/g, "”")
    .replace(/\\[a-zA-Z]+\*?\s*/g, "")
    .replace(/\\[-\s/,;:!]/g, (m) => (m === "\\ " ? " " : ""));
  if (protect)
    s = s.replace(/[^\s{}]*(?:\{[^{}]*\}[^\s{}]*)+/g, (word) => {
      const bare = word.replace(/[{}]/g, "");
      // All-capital words survive sentence case anyway.
      if (!/\p{Lu}/u.test(bare) || !/\p{Ll}/u.test(bare) || /[\u0003[\]]/.test(bare)) return bare;
      const m = bare.match(/^(.*?)([.,:;!?]*)$/s)!;
      return `${keep("[")}${m[1]}${keep("]{.nocase}")}${m[2]}`;
    });
  s = escapeMarkdown(s.replace(/[{}]/g, "").replace(/\u0005/g, "{").replace(/\u0006/g, "}").replace(/\u00a0/g, " "));
  return s
    .replace(/\u0003(\d+)\u0004/g, (_, i) => kept[Number(i)])
    .replace(/\s+/g, " ")
    .trim();
}

export const latexToText = (s: string) => plainText(latexToMarkdown(s, false));

function matching(s: string, open: number): number {
  let depth = 0;
  for (let i = open; i < s.length; i++) {
    if (s[i] === "\\") i++;
    else if (s[i] === "{") depth++;
    else if (s[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

// ---------------------------------------------------------------- BibTeX in

interface BibEntry {
  type: string;
  key: string;
  fields: Record<string, string>;
}

/** Split a .bib file into entries, tolerating junk between and inside them. */
export function parseBibEntries(src: string): BibEntry[] {
  const strings: Record<string, string> = Object.fromEntries("jan feb mar apr may jun jul aug sep oct nov dec".split(" ").map((m) => [m, m]));
  const out: BibEntry[] = [];
  const re = /@\s*([a-zA-Z]+)\s*([{(])/g;
  for (let m = re.exec(src); m; m = re.exec(src)) {
    const type = m[1].toLowerCase();
    const start = re.lastIndex;
    let i = start;
    const skip = () => {
      while (i < src.length && /[\s,]/.test(src[i])) i++;
    };
    if (type === "comment" || type === "preamble") {
      const end = m[2] === "{" ? matching(src, start - 1) : src.indexOf(")", start);
      if (end > 0) re.lastIndex = end;
      continue;
    }
    let key = "";
    if (type !== "string") {
      const k = src.slice(i).match(/^\s*([^\s,={}()"]*)\s*(?=,|\}|\))/);
      if (k) {
        key = k[1];
        i += k[0].length;
      }
    }
    const fields: Record<string, string> = {};
    for (;;) {
      skip();
      const name = src.slice(i, i + 80).match(/^([\w:.+/-]+)\s*=\s*/);
      if (!name) break;
      i += name[0].length;
      let value = "";
      for (;;) {
        while (/\s/.test(src[i] ?? "")) i++;
        const c = src[i];
        if (c === "{") {
          const end = matching(src, i);
          if (end < 0) {
            // Never closed: take the line, and carry on with the next entry.
            const nl = src.indexOf("\n", i);
            value += src.slice(i + 1, nl < 0 ? src.length : nl);
            i = nl < 0 ? src.length : nl;
            break;
          }
          value += src.slice(i + 1, end);
          i = end + 1;
        } else if (c === '"') {
          let j = i + 1;
          for (let depth = 0; j < src.length; j++) {
            if (src[j] === "\\") j++;
            else if (src[j] === "{") depth++;
            else if (src[j] === "}") depth--;
            else if (src[j] === '"' && depth <= 0) break;
          }
          value += src.slice(i + 1, j);
          i = j + 1;
        } else {
          const bare = src.slice(i).match(/^[^\s,#{}()"]+/)?.[0] ?? "";
          value += strings[bare.toLowerCase()] ?? bare;
          i += bare.length;
        }
        const hash = src.slice(i).match(/^\s*#\s*/);
        if (!hash) break;
        i += hash[0].length;
      }
      const f = name[1].toLowerCase();
      if (type === "string") strings[f] = value;
      else if (!(f in fields)) fields[f] = value;
    }
    if (type !== "string" && (key || Object.keys(fields).length)) out.push({ type, key, fields });
    re.lastIndex = Math.max(i, start);
  }
  return out;
}

const BIB_TYPES: Record<string, string> = { article: "article-journal", book: "book", mvbook: "book", booklet: "pamphlet", inbook: "chapter", incollection: "chapter", inproceedings: "paper-conference", conference: "paper-conference", proceedings: "book", collection: "book", manual: "book", mastersthesis: "thesis", phdthesis: "thesis", thesis: "thesis", techreport: "report", report: "report", online: "webpage", electronic: "webpage", www: "webpage", webpage: "webpage", dataset: "dataset", software: "software", patent: "patent", unpublished: "manuscript", misc: "document" };

function bibNames(s: string): CslName[] {
  // Split on " and " outside braces.
  const parts: string[] = [];
  let depth = 0;
  let cur = "";
  for (const tok of s.split(/([{}]|\s+and\s+)/i)) {
    if (tok === "{") depth++;
    if (tok === "}") depth--;
    if (depth === 0 && /^\s+and\s+$/i.test(tok)) {
      parts.push(cur);
      cur = "";
    } else cur += tok;
  }
  parts.push(cur);
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !/^others$/i.test(p))
    .map((p) => {
      if (p.startsWith("{") && matching(p, 0) === p.length - 1 && !/^\{\\/.test(p)) return { literal: latexToText(p) };
      return parseName(latexToText(p));
    });
}

function bibToCsl({ type, key, fields: f }: BibEntry): CslItem {
  const text = (k: string, protect = false) => (f[k] ? latexToMarkdown(f[k], protect) : "");
  const plain = (k: string) => (f[k] ? latexToText(f[k]) : "");
  const eprint = /arxiv/i.test(`${f.archiveprefix ?? ""}${f.eprinttype ?? ""}`) || /^(\d{4}\.\d{4,5}|[a-z-]+\/\d{7})(v\d+)?$/.test(plain("eprint")) ? plain("eprint").replace(/^arxiv:/i, "") : "";
  const c: CslItem = { type: BIB_TYPES[type] ?? "document" };
  if (type === "misc" || type === "unpublished") c.type = eprint ? "article" : f.url || f.howpublished?.includes("http") ? "webpage" : c.type;
  let title = text("title", true);
  if (f.subtitle) title += `: ${text("subtitle", true)}`;
  if (title) c.title = title;
  if (f.author) c.author = bibNames(f.author);
  if (f.editor) c.editor = bibNames(f.editor);
  const container = text("journaltitle") || text("journal") || text("booktitle") || (c.type === "webpage" ? text("organization") : "");
  if (container) c["container-title"] = container;
  if (f.series) c["collection-title"] = text("series");
  const date = plain("date") ? parseDate(plain("date").split("/")[0]) : undefined;
  if (date) c.issued = date;
  else if (f.year) {
    const y = parseDate(plain("year"));
    const month = monthNumber(plain("month"));
    const day = Number(plain("day"));
    if (y?.["date-parts"] && month && y["date-parts"][0].length === 1) y["date-parts"][0].push(month, ...(day ? [day] : []));
    c.issued = y ?? { literal: plain("year") };
  }
  const copy = (from: string, to: string) => {
    const v = plain(from);
    if (v && !c[to]) c[to] = v;
  };
  copy("volume", "volume");
  copy("number", c.type === "article-journal" ? "issue" : c.type === "report" || c.type === "patent" ? "number" : "issue");
  copy("issue", "issue");
  if (f.pages) c.page = plain("pages").replace(/\s*[–—-]+\s*/g, "-");
  if (f.edition) c.edition = plain("edition");
  c.publisher = text("publisher") || text("school") || text("institution") || (c.type !== "webpage" && !container ? text("organization") : "") || undefined;
  c["publisher-place"] = text("address") || text("location") || undefined;
  if (/phd/.test(type) || /phd/i.test(f.type ?? "")) c.genre = "PhD thesis";
  else if (/master/.test(type) || /m(aster|a)?thesis/i.test(f.type ?? "")) c.genre = "Master's thesis";
  copy("isbn", "ISBN");
  copy("pmid", "PMID");
  const doi = cleanDoi(f.doi ? latexToText(f.doi.replace(/\\?_/g, "\\_")) : "");
  if (doi) c.DOI = doi;
  // URLs are written raw, though some exporters escape % and _.
  const url = (f.url ?? f.howpublished?.match(/https?:\/\/[^\s{}]+/)?.[0] ?? "").replace(/\\([%_&#~])/g, "$1").replace(/[{}]/g, "").trim();
  if (/^https?:\/\//.test(url) && !(doi && /doi\.org\//.test(url))) c.URL = escapeUrl(url);
  if (f.urldate) c.accessed = parseDate(plain("urldate"));
  if (eprint) {
    c.number = `arXiv:${eprint}`;
    if (!c.URL && !c.DOI) c.URL = `https://arxiv.org/abs/${eprint}`;
    if (c.type === "article") c.publisher ??= "arXiv";
  }
  if (f.note) c.note = text("note");
  if (f.abstract) c.abstract = plain("abstract");
  if (key) c.id = key;
  return prune(c);
}

const prune = (c: CslItem) => Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))) as CslItem;

export const parseBibtex = (src: string): CslItem[] => parseBibEntries(src).map(bibToCsl).filter((c) => c.title || c.author || c.DOI || c.URL);

// ---------------------------------------------------------------- RIS

const RIS_TYPES: Record<string, string> = { JOUR: "article-journal", JFULL: "article-journal", EJOUR: "article-journal", MGZN: "article-magazine", NEWS: "article-newspaper", BOOK: "book", WHOLE: "book", EBOOK: "book", EDBOOK: "book", CHAP: "chapter", ECHAP: "chapter", CONF: "paper-conference", CPAPER: "paper-conference", THES: "thesis", RPRT: "report", ELEC: "webpage", WEB: "webpage", BLOG: "post-weblog", DATA: "dataset", COMP: "software", PAT: "patent", STAND: "standard", UNPB: "manuscript", PREP: "article", INPR: "article-journal", VIDEO: "motion_picture" };

export function parseRis(src: string): CslItem[] {
  const out: CslItem[] = [];
  let tags: Record<string, string[]> | null = null;
  let last = "";
  const finish = () => {
    if (tags) out.push(risToCsl(tags));
    tags = null;
  };
  for (const line of src.replace(/^\uFEFF/, "").split(/\r\n|\r|\n/)) {
    const m = line.match(/^([A-Z][A-Z0-9])  ?- ?(.*)$/);
    if (m) {
      if (m[1] === "TY") {
        finish();
        tags = {};
      }
      if (m[1] === "ER") {
        finish();
        continue;
      }
      if (tags && m[2].trim()) (tags[m[1]] ??= []).push(m[2].trim());
      last = m[1];
    } else if (tags && line.trim() && tags[last]) tags[last][tags[last].length - 1] += ` ${line.trim()}`;
  }
  finish();
  return out.filter((c) => c.title || c.author);
}

function risToCsl(t: Record<string, string[]>): CslItem {
  const get = (...names: string[]) => names.map((n) => t[n]?.[0]).find(Boolean) ?? "";
  const md = (s: string) => escapeMarkdown(decodeEntities(s.replace(/<\/?(i|em)>/gi, "\u0007"))).replace(/\u0007/g, "*");
  const type = RIS_TYPES[get("TY").toUpperCase()] ?? "document";
  const names = (...n: string[]) => {
    const found = n.flatMap((k) => t[k] ?? []);
    return found.length ? found.map(parseName) : undefined;
  };
  const start = get("SP");
  const end = get("EP");
  const doi = cleanDoi(get("DO")) || cleanDoi((t.UR ?? []).find((u) => /doi\.org/i.test(u)) ?? "");
  const url = (t.UR ?? []).find((u) => /^https?:/i.test(u) && !/doi\.org\//i.test(u));
  const c: CslItem = {
    id: get("ID") && /^[A-Za-z][\w:-]*$/.test(get("ID")) ? get("ID") : undefined,
    type,
    title: md(get("TI", "T1", "CT")) || undefined,
    author: names("AU", "A1"),
    editor: names("A2", "ED"),
    issued: parseDate(get("DA", "PY", "Y1").replace(/\/+$/, "").replace(/\/\/.*$/, "")) ?? parseDate(get("PY", "Y1")),
    "container-title": md(type === "book" ? "" : get("T2", "JO", "JF", "BT", "JA")) || undefined,
    volume: get("VL") || undefined,
    [type === "report" ? "number" : "issue"]: get("IS") || undefined,
    page: start && end && !start.includes("-") ? `${start}-${end}` : start || undefined,
    publisher: md(get("PB")) || undefined,
    "publisher-place": md(get("CY", "PP")) || undefined,
    edition: get("ET") || undefined,
    ISBN: /^(BOOK|CHAP|EBOOK|ECHAP|EDBOOK|CONF)$/.test(get("TY")) ? get("SN") || undefined : undefined,
    DOI: doi || undefined,
    URL: url ? escapeUrl(url) : undefined,
    accessed: get("Y2") ? parseDate(get("Y2")) : undefined,
    abstract: decodeEntities(get("AB", "N2")) || undefined,
  };
  return prune(c);
}

// ---------------------------------------------------------------- any of them

export type BibFormat = "bibtex" | "ris" | "csl-json";

export function detectFormat(src: string): BibFormat | null {
  const s = src.replace(/^\uFEFF/, "").trim();
  if (/^TY {1,2}- /m.test(s)) return "ris";
  if (/^\s*@\s*[a-zA-Z]+\s*[{(]/m.test(s) && /=/.test(s)) return "bibtex";
  if (/^[[{]/.test(s)) {
    try {
      const j = JSON.parse(s) as unknown;
      const one = (Array.isArray(j) ? j[0] : (((j as { items?: unknown[] }).items ?? [j]) as unknown[])[0]) as Record<string, unknown> | undefined;
      return one && typeof one === "object" && ("title" in one || "DOI" in one || "author" in one) ? "csl-json" : null;
    } catch {
      return null;
    }
  }
  return null;
}

/** Read a pasted or uploaded bibliography. Each item keeps its own key in `id`, if it had one. */
export function parseBibliography(src: string): CslItem[] {
  const format = detectFormat(src);
  if (format === "bibtex") return parseBibtex(src);
  if (format === "ris") return parseRis(src);
  if (format === "csl-json") {
    const j = JSON.parse(src.replace(/^\uFEFF/, "")) as unknown;
    const list = (Array.isArray(j) ? j : ((j as { items?: unknown[] }).items ?? [j])) as Record<string, unknown>[];
    return list
      .filter((x) => x && typeof x === "object")
      .map((x) => {
        const c = cleanCsl(x);
        const id = String(x["citation-key"] ?? x.id ?? "");
        // Zotero and Mendeley ids are links or numbers, not keys anyone would type.
        if (/^[A-Za-z][\w:.+-]*$/.test(id)) c.id = id;
        if (typeof x.abstract === "string") c.abstract = x.abstract.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
        return c;
      });
  }
  return [];
}

// ---------------------------------------------------------------- BibTeX out

/** Text for a BibTeX field. Unicode is kept: biber and modern BibTeX read UTF-8. */
function toLatex(md: unknown): string {
  const kept: string[] = [];
  const keep = (x: string) => `\u0001${kept.push(x) - 1}\u0002`;
  const special = (c: string) => ({ "&": "\\&", "%": "\\%", "#": "\\#", _: "\\_", $: "\\$", "{": "\\{", "}": "\\}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}", "\\": "\\textbackslash{}" })[c] ?? c;
  return String(md ?? "")
    .replace(/(?<!\\)\$[^$]+\$/g, (m) => keep(m))
    .replace(/\\([^\w\s])/g, (_, c) => keep(special(c)))
    .replace(/\[([^\]]*)\]\{\.nocase\}/g, (_, x) => `${keep("{")}${x}${keep("}")}`)
    .replace(/\*\*([^*]+)\*\*/g, (_, x) => `${keep("\\textbf{")}${x}${keep("}")}`)
    .replace(/\*([^*]+)\*/g, (_, x) => `${keep("\\emph{")}${x}${keep("}")}`)
    .replace(/~([^\s~]+)~/g, (_, x) => `${keep("\\textsubscript{")}${x}${keep("}")}`)
    .replace(/\^([^\s^]+)\^/g, (_, x) => `${keep("\\textsuperscript{")}${x}${keep("}")}`)
    .replace(/[&%#_${}~^\\]/g, special)
    .replace(/\u0001(\d+)\u0002/g, (_, i) => kept[Number(i)]);
}

const OUT_TYPES: Record<string, string> = { "article-journal": "article", "article-magazine": "article", "article-newspaper": "article", book: "book", chapter: "incollection", "paper-conference": "inproceedings", report: "techreport", manuscript: "unpublished", pamphlet: "booklet" };

export function toBibtex(item: CslItem, key: string): string {
  const type = item.type === "thesis" ? (/master/i.test(String(item.genre ?? "")) ? "mastersthesis" : "phdthesis") : (OUT_TYPES[item.type ?? ""] ?? "misc");
  const f: [string, string][] = [];
  const add = (name: string, v: string) => v && f.push([name, v]);
  const names = (v: unknown) =>
    namesOf(v)
      .map((n) => (n.literal ? `{${toLatex(n.literal)}}` : toLatex(nameLine(n))))
      .join(" and ");
  add("title", toLatex(item.title));
  add("author", names(item.author));
  add("editor", names(item.editor));
  const container = toLatex(item["container-title"]);
  add(type === "article" ? "journal" : type === "incollection" || type === "inproceedings" ? "booktitle" : "howpublished", container);
  const [y, m, d] = dateText(item.issued).match(/^(\d{4})(?:-(\d\d))?(?:-(\d\d))?$/)?.slice(1) ?? [];
  if (y) {
    add("year", y);
    if (m) add("month", "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")[Number(m) - 1] ?? "");
    if (d) add("day", String(Number(d)));
  } else add("year", toLatex(dateText(item.issued)));
  add("volume", toLatex(item.volume));
  add("number", toLatex(item.issue ?? (type === "techreport" ? item.number : "")));
  add("pages", toLatex(item.page).replace(/(\d)\s*[-–]\s*(\d)/g, "$1--$2"));
  add(type === "techreport" ? "institution" : /thesis/.test(type) ? "school" : "publisher", toLatex(item.publisher));
  add("address", toLatex(item["publisher-place"]));
  add("edition", toLatex(item.edition));
  add("series", toLatex(item["collection-title"]));
  add("isbn", toLatex(item.ISBN));
  add("doi", cleanDoi(item.DOI));
  const ax = arxivId(item);
  if (ax) {
    add("eprint", ax);
    add("archiveprefix", "arXiv");
  }
  add("url", plainText(item.URL));
  if (item.type === "webpage" && dateText(item.accessed)) add("urldate", dateText(item.accessed));
  add("note", toLatex(item.note));
  return `@${type}{${key},\n${f.map(([k, v]) => `  ${k} = ${k === "month" ? v : `{${v}}`}`).join(",\n")}\n}`;
}
