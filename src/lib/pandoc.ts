// Pandoc syntax that Amanuensis reads and writes: attributes, citations, entities.
// Pure string functions, so the editor, the reference tools and tests can share them.

// ------------------------------------------------------------------ attributes: {#id .class key=val}

export interface PandocAttrs {
  id: string;
  classes: string[];
  /** Other attributes, in order. */
  kv: [string, string][];
}

const ATTR_ITEM = String.raw`#[^\s{}#]+|\.[^\s{}.#]+(?:\.[^\s{}.#]+)*|[A-Za-z_:][\w:.-]*=(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s"'{}]+)|-|=\w+`;
const ATTR_BLOCK = String.raw`\{[ \t]*(?:${ATTR_ITEM})(?:[ \t\n]+(?:${ATTR_ITEM}))*[ \t]*\}`;

/** Source for a regular expression matching a whole `{…}` attribute block. */
export const ATTR_PATTERN = ATTR_BLOCK;
const ATTR_ONLY = new RegExp(`^${ATTR_BLOCK}$`);
const ATTR_START = new RegExp(`^${ATTR_BLOCK}`);

export const isAttrs = (s: string) => ATTR_ONLY.test(s.trim());
/** The attribute block at the start of `src`, if there is one. */
export const attrsAtStart = (src: string) => ATTR_START.exec(src)?.[0] ?? null;

export function parseAttrs(source: string | null | undefined): PandocAttrs {
  const out: PandocAttrs = { id: "", classes: [], kv: [] };
  if (!source || !isAttrs(source)) return out;
  for (const [item] of source.trim().slice(1, -1).matchAll(new RegExp(ATTR_ITEM, "g"))) {
    if (item === "-") out.classes.push("unnumbered");
    else if (item[0] === "#") out.id = item.slice(1);
    else if (item[0] === ".") out.classes.push(item.slice(1));
    else if (item[0] !== "=") {
      const at = item.indexOf("=");
      const raw = item.slice(at + 1);
      out.kv.push([item.slice(0, at), /^["']/.test(raw) ? raw.slice(1, -1).replace(/\\(.)/g, "$1") : raw]);
    }
  }
  return out;
}

/** Write attributes back; empty attributes give null. */
export function formatAttrs(a: PandocAttrs): string | null {
  const parts = [
    ...(a.id ? [`#${a.id}`] : []),
    ...a.classes.map((c) => `.${c}`),
    ...a.kv.map(([k, v]) => `${k}=${/^[^\s"'{}]+$/.test(v) ? v : `"${v.replace(/["\\]/g, "\\$&")}"`}`),
  ];
  return parts.length ? `{${parts.join(" ")}}` : null;
}

// ------------------------------------------------------------------ citations

export interface CiteItem {
  key: string;
  prefix: string;
  suffix: string;
  /** Written `-@key`: the author's name is left out. */
  suppressAuthor: boolean;
}

export interface CitationParts {
  items: CiteItem[];
  /** Written `@key` in the sentence rather than `[@key]`. */
  textual: boolean;
}

const KEY = String.raw`(?:[\p{L}\p{N}_*]+(?:[:.#$%&\-+?<>~/][\p{L}\p{N}_]+)*|\{[^{}\s]+\})`;
const TEXTUAL = new RegExp(String.raw`^(-?)@(${KEY})(?:[ \t]?(\[(?!\^)[^\[\]\n]*\](?![(\[{:])))?`, "u");
const IN_GROUP = new RegExp(String.raw`(^|[^\p{L}\p{N}])(-?)@(${KEY})`, "u");

/** Index of the bracket closing the one at `open`, ignoring escapes, code and math. */
export function closingBracket(src: string, open = 0): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (c === "\\") i++;
    else if (c === "`") {
      const run = /^`+/.exec(src.slice(i))![0];
      const end = src.indexOf(run, i + run.length);
      i = end < 0 ? i + run.length - 1 : end + run.length - 1;
    } else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return i;
    else if (c === "\n" && /^\n[ \t]*\n/.test(src.slice(i))) return -1;
  }
  return -1;
}

/** Split on `;` outside brackets. */
function splitGroup(inner: string): string[] {
  const out = [""];
  let depth = 0;
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i];
    if (c === "\\") {
      out[out.length - 1] += c + (inner[++i] ?? "");
      continue;
    }
    if (c === "[" || c === "{") depth++;
    if (c === "]" || c === "}") depth--;
    if (c === ";" && depth === 0) out.push("");
    else out[out.length - 1] += c;
  }
  return out;
}

const bareKey = (k: string) => (k[0] === "{" ? k.slice(1, -1) : k);

/** Take a citation apart. Returns null if `source` isn't exactly one Pandoc citation. */
export function parseCitation(source: string): CitationParts | null {
  if (source[0] !== "[") {
    const m = TEXTUAL.exec(source);
    if (!m || m[0] !== source) return null;
    return { textual: true, items: [{ key: bareKey(m[2]), prefix: "", suffix: m[3]?.slice(1, -1) ?? "", suppressAuthor: !!m[1] }] };
  }
  if (closingBracket(source) !== source.length - 1) return null;
  const items: CiteItem[] = [];
  for (const part of splitGroup(source.slice(1, -1))) {
    const m = IN_GROUP.exec(part);
    if (!m) return null;
    const at = m.index + m[1].length;
    items.push({
      key: bareKey(m[3]),
      prefix: part.slice(0, at).trim(),
      suffix: part.slice(m.index + m[0].length).trimEnd(),
      suppressAuthor: !!m[2],
    });
  }
  return { items, textual: false };
}

export function formatCitation({ items, textual }: CitationParts): string {
  const key = (k: string) => (new RegExp(`^${KEY}$`, "u").test(k) ? k : `{${k}}`);
  if (textual && items.length === 1) {
    const [i] = items;
    return `${i.suppressAuthor ? "-" : ""}@${key(i.key)}${i.suffix ? ` [${i.suffix.replace(/^,\s*/, "")}]` : ""}`;
  }
  return `[${items
    .map((i) => `${i.prefix ? `${i.prefix} ` : ""}${i.suppressAuthor ? "-" : ""}@${key(i.key)}${i.suffix && !/^[\s,;:.]/.test(i.suffix) ? " " : ""}${i.suffix}`)
    .join("; ")}]`;
}

/** The citation at the start of `src`, as written, or null. */
export function citationAtStart(src: string): string | null {
  if (src[0] === "[") {
    const end = closingBracket(src);
    if (end < 0 || !src.slice(0, end).includes("@") || /[(\[{]/.test(src[end + 1] ?? "")) return null;
    const group = src.slice(0, end + 1);
    return parseCitation(group) ? group : null;
  }
  return TEXTUAL.exec(src)?.[0] ?? null;
}

/** Labels used for cross-references (`@fig:x`), as opposed to bibliography keys. */
export const isCrossRef = (key: string) => /^(fig|eq|tbl|sec|lst):/i.test(key);

// ------------------------------------------------------------------ HTML entities

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0", copy: "©", reg: "®", trade: "™", hellip: "…", mdash: "—", ndash: "–",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", bull: "•", middot: "·", deg: "°", plusmn: "±", times: "×", divide: "÷",
  minus: "−", frac12: "½", frac14: "¼", frac34: "¾", sup1: "¹", sup2: "²", sup3: "³", micro: "µ", para: "¶", sect: "§", euro: "€", pound: "£",
  yen: "¥", cent: "¢", larr: "←", rarr: "→", uarr: "↑", darr: "↓", harr: "↔", rArr: "⇒", lArr: "⇐", hArr: "⇔", le: "≤", ge: "≥", ne: "≠", asymp: "≈",
  equiv: "≡", infin: "∞", sum: "∑", prod: "∏", int: "∫", part: "∂", nabla: "∇", radic: "√", isin: "∈", notin: "∉", cap: "∩", cup: "∪", sub: "⊂",
  sup: "⊃", sube: "⊆", supe: "⊇", and: "∧", or: "∨", not: "¬", forall: "∀", exist: "∃", empty: "∅", alpha: "α", beta: "β", gamma: "γ", delta: "δ",
  epsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ",
  tau: "τ", upsilon: "υ", phi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Xi: "Ξ", Pi: "Π", Sigma: "Σ",
  Phi: "Φ", Psi: "Ψ", Omega: "Ω", ensp: "\u2002", emsp: "\u2003", thinsp: "\u2009", shy: "\u00ad", zwnj: "\u200c", zwj: "\u200d", dagger: "†",
  Dagger: "‡", permil: "‰", prime: "′", Prime: "″", eacute: "é", egrave: "è", agrave: "à", aacute: "á", ccedil: "ç", ntilde: "ñ", ouml: "ö",
  auml: "ä", uuml: "ü", Ouml: "Ö", Auml: "Ä", Uuml: "Ü", szlig: "ß", oslash: "ø", aring: "å", aelig: "æ", iacute: "í", oacute: "ó", uacute: "ú",
};

export const ENTITY = /^&(?:#(\d{1,7})|#[xX]([\da-fA-F]{1,6})|([A-Za-z][A-Za-z\d]*));/;

/** The browser knows all two thousand names; `&D;` in "R&D;" isn't one of them. */
function fromBrowser(source: string): string | null {
  if (typeof document === "undefined") return null;
  const el = document.createElement("textarea");
  el.innerHTML = source;
  return el.value === source || el.value.endsWith(";") ? null : el.value;
}

/** The character an entity stands for, or null if it isn't one we know. */
export function decodeEntity(source: string): string | null {
  const m = ENTITY.exec(source);
  if (!m || m[0] !== source) return null;
  if (m[3]) return NAMED[m[3]] ?? fromBrowser(source);
  const code = m[1] ? parseInt(m[1], 10) : parseInt(m[2], 16);
  return code > 0x1f && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : null;
}
