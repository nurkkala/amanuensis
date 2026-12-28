// Turning extracted text into pages, sections and searchable chunks. Pure functions.
import type { LibraryPage, LibraryUnit } from "../../shared/library.js";

/** A line of a PDF page with its position (points; y grows upwards). */
export interface PdfLine {
  text: string;
  x: number;
  right: number;
  y: number;
  size: number;
}

/** A heading (level ≥ 1) or a run of text (level 0). */
export interface Block {
  level: number;
  text: string;
}

export interface Extracted {
  unit: LibraryUnit;
  pages: LibraryPage[];
}

/** Make characters that only look different the same, without changing meaning (m² stays m²). */
export function cleanText(s: string): string {
  return s
    .replace(/[\ufb00-\ufb06]/g, (c) => c.normalize("NFKC"))
    .replace(/\u2126/g, "Ω")
    .replace(/\u00b5/g, "μ")
    .replace(/[\u00ad\u200b\u200c\u2060\ufeff]/g, "")
    .replace(/[\u00a0\u2007\u2009\u200a\u202f]/g, " ")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000e-\u001f\ufffe\uffff]/g, "");
}

// ---------------------------------------------------------------- PDF pages

export function pdfPages(raw: { n: number; label: string; lines: PdfLine[] }[]): LibraryPage[] {
  const pages = raw.map((p) => ({ ...p, lines: p.lines.map((l) => ({ ...l, text: cleanText(l.text) })) }));
  const running = runningLines(pages.map((p) => p.lines));
  const words = new Set<string>();
  for (const p of pages) for (const l of p.lines) for (const w of l.text.toLowerCase().match(/\p{L}+(?:-\p{L}+)*/gu) ?? []) words.add(w);
  return pages.map((p) => ({
    n: p.n,
    where: `p. ${/^[\w.–-]+$/.test(p.label) ? p.label : p.n}`,
    text: reflow(
      p.lines.filter((l) => !running.has(shape(l.text))),
      words,
    ),
  }));
}

const shape = (s: string) => s.replace(/\d+/g, "#").replace(/\s+/g, " ").trim();

/** Headers and footers: lines at the edge of the page that recur on at least half of the pages. */
function runningLines(pages: PdfLine[][]): Set<string> {
  const counts = new Map<string, number>();
  for (const lines of pages) {
    const byHeight = [...lines].sort((a, b) => b.y - a.y);
    const edge = new Set([...byHeight.slice(0, 2), ...byHeight.slice(-2)].map((l) => shape(l.text)));
    for (const s of edge) counts.set(s, (counts.get(s) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, n]) => n >= Math.max(3, pages.length / 2)).map(([s]) => s));
}

/** Join wrapped lines into paragraphs, keeping short lines (table rows, headings) apart. */
export function reflow(lines: PdfLine[], words: Set<string> = new Set()): string {
  const gaps = lines
    .slice(1)
    .map((l, i) => lines[i].y - l.y)
    .filter((g) => g > 0)
    .sort((a, b) => a - b);
  const usual = gaps[Math.floor(gaps.length / 3)] ?? 0;
  let out = "";
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    if (!prev) {
      out = l.text;
      return;
    }
    const gap = prev.y - l.y;
    const newBlock = gap < -prev.size || gap > usual * 1.5 || Math.abs(l.size - prev.size) > 0.15 * prev.size;
    const columnRight = Math.max(...lines.filter((o) => Math.abs(o.x - prev.x) < 3 * prev.size).map((o) => o.right));
    const full = prev.right >= columnRight - 0.2 * (columnRight - prev.x);
    // A word split over the line break shows the paragraph goes on, wherever the next line is.
    if (/\p{L}-$/u.test(out) && /^\p{Ll}/u.test(l.text) && (full || !newBlock)) out = dehyphenate(out, l.text, words);
    else out += newBlock ? `\n\n${l.text}` : full ? ` ${l.text}` : `\n${l.text}`;
  });
  return out.trim();
}

function dehyphenate(before: string, after: string, words: Set<string>): string {
  const a = before.match(/[\p{L}-]+-$/u)?.[0].slice(0, -1).toLowerCase() ?? "";
  const b = after.match(/^[\p{L}-]+/u)?.[0].toLowerCase() ?? "";
  const keepHyphen = !words.has(a + b) && words.has(`${a}-${b}`);
  return (keepHyphen ? before : before.slice(0, -1)) + after;
}

// ---------------------------------------------------------------- sections and parts

const HEADING_NUMBER = /^(?:(?:section|clause|chapter|annex|appendix)\s+)?((?:\d+|[A-Z])(?:\.\d+)*)[.):]?\s+\S/i;

/** Split at headings; text without headings becomes numbered parts. */
export function sections(blocks: Block[]): Extracted {
  const clean = blocks.map((b) => ({ ...b, text: cleanText(b.text).trim() })).filter((b) => b.text);
  if (!clean.some((b) => b.level > 0)) return parts(clean.map((b) => b.text).join("\n\n"));
  const pages: LibraryPage[] = [];
  let heads: string[] = [];
  let body: string[] = [];
  const close = () => {
    if (!body.length && !heads.length) return;
    const title = heads[heads.length - 1] ?? "";
    const num = title.match(HEADING_NUMBER)?.[1];
    const where = !title ? "opening" : num && /\d/.test(num) ? `sec. ${num}` : `“${title.length > 60 ? `${title.slice(0, 57)}…` : title}”`;
    pages.push({ n: pages.length + 1, where, text: [...heads, ...body].join("\n\n") });
    heads = [];
    body = [];
  };
  for (const b of clean) {
    if (b.level > 0) {
      if (body.length) close(); // a heading with nothing under it stays with the next one
      heads.push(b.text);
    } else body.push(b.text);
  }
  close();
  return { unit: "section", pages };
}

const PART = 4000;

export function parts(text: string): Extracted {
  const texts: string[] = [];
  for (const piece of split(cleanText(text).trim(), PART)) texts.push(piece.text);
  return { unit: "part", pages: texts.map((t, i) => ({ n: i + 1, where: `part ${i + 1}`, text: t })) };
}

/** Plain text: form feeds are page breaks (as in RFCs); otherwise parts. */
export function plainText(text: string): Extracted {
  const t = text.replace(/\r\n?/g, "\n");
  const pages = t.split("\f");
  if (pages.length > 2) {
    return { unit: "page", pages: pages.map((p, i) => ({ n: i + 1, where: `p. ${i + 1}`, text: cleanText(p).trim() })).filter((p, i) => p.text || i < pages.length - 1) };
  }
  return parts(t.replace(/\f/g, "\n\n"));
}

export function markdownBlocks(md: string): Block[] {
  const blocks: Block[] = [];
  let para: string[] = [];
  let fence = "";
  const close = () => {
    if (para.length) blocks.push({ level: 0, text: para.join("\n") });
    para = [];
  };
  const src = md
    .replace(/\r\n?/g, "\n")
    .replace(/^---\n[\s\S]*?\n---\n/, "")
    .split("<!--")
    .map((s, i) => (i === 0 ? s : s.includes("-->") ? s.slice(s.indexOf("-->") + 3) : s))
    .join("");
  for (const line of src.split("\n")) {
    const f = line.match(/^\s{0,3}(```+|~~~+)/)?.[1];
    if (f && (!fence || f.startsWith(fence))) fence = fence ? "" : f;
    const h = !fence && line.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (h) {
      close();
      blocks.push({ level: h[1].length, text: inlineText(h[2].replace(/\s*\{[^{}]*\}$/, "")) });
    } else if (!line.trim() && !fence) close();
    else para.push(fence ? line : inlineText(line));
  }
  close();
  return blocks;
}

const inlineText = (s: string) => s.replace(/!?\[([^[\]]*)\]\([^()]*\)/g, "$1").replace(/\*\*|__(?=\S)|(?<=\S)__/g, "");

// ---------------------------------------------------------------- chunks

export interface Piece {
  start: number;
  text: string;
}

/** Cut text into pieces of at most `size` characters at paragraph, line, sentence or word boundaries. */
export function split(text: string, size: number): Piece[] {
  const out: Piece[] = [];
  let start = 0;
  while (start < text.length) {
    let end = Math.min(text.length, start + size);
    if (end < text.length) {
      const win = text.slice(start, end);
      const at = [win.lastIndexOf("\n\n"), win.lastIndexOf("\n"), Math.max(win.lastIndexOf(". "), win.lastIndexOf("? "), win.lastIndexOf("! ")) + 1, win.lastIndexOf(" ")];
      const cut = at.find((i) => i > size * 0.45) ?? size;
      end = start + cut;
    }
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    if (raw.trim()) out.push({ start: start + lead, text: raw.trim() });
    start = end;
  }
  return out;
}

// ---------------------------------------------------------------- quotes

/** Text reduced to what must match, with each kept character's place in the original. */
function canonical(s: string): { text: string; at: number[] } {
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if (/[\s\u00ad\u200b]/.test(c)) continue;
    if (/[“”„«»″]/.test(c)) c = '"';
    else if (/[‘’‚′]/.test(c)) c = "'";
    else if (/[‐‑‒–—−]/.test(c)) c = "-";
    else if (c === "µ") c = "μ";
    else if (c === "\u2126") c = "Ω";
    else if (/[\ufb00-\ufb06]/.test(c)) c = c.normalize("NFKC");
    // Units are case-sensitive (mW, MW), so only the first letter's case may differ (below).
    for (const ch of c) {
      text += ch;
      at.push(i);
    }
  }
  return { text, at };
}

/**
 * Find a quote in a text, allowing for differences in spacing, dash and quote style and
 * a changed first capital. "…" may stand for left-out words. Returns the text's own wording, or null.
 */
export function findQuote(text: string, quote: string): string | null {
  const wanted = quote
    .trim()
    .replace(/^["“”'‘’]+|["“”'‘’]+$/g, "")
    .split(/\s*(?:\[\s*(?:…|\.{3})\s*\]|…|\.{3,})\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (!wanted.length || wanted.join("").length < 3) return null;
  const hay = canonical(text);
  const found: string[] = [];
  let from = 0;
  for (const [k, part] of wanted.entries()) {
    const full = canonical(part).text;
    // A final stop may belong to the sentence doing the quoting.
    const needle = k === wanted.length - 1 ? full.replace(/[.,;:]$/, "") || full : full;
    const forms = [needle, needle[0].toLowerCase() + needle.slice(1), needle[0].toUpperCase() + needle.slice(1)];
    let hit = -1;
    for (const f of forms) {
      for (let i = hay.text.indexOf(f, from); i >= 0; i = hay.text.indexOf(f, i + 1)) {
        if (!wholeWords(text, hay.at[i], hay.at[i + f.length - 1])) continue;
        if (hit < 0 || i < hit) hit = i;
        break;
      }
    }
    if (hit < 0) return null;
    const last = hit + needle.length - 1;
    found.push(text.slice(hay.at[hit], hay.at[last] + 1).replace(/\s+/g, " "));
    from = last + 1;
  }
  return found.join(" … ");
}

/** A match must not begin or end inside a word or number ("5 V" is not in "3.5 V"). */
function wholeWords(text: string, a: number, b: number): boolean {
  const word = /[\p{L}\p{N}]/u;
  const before = text[a - 1] ?? "";
  const after = text[b + 1] ?? "";
  if (word.test(before) && word.test(text[a])) return false;
  if (word.test(after) && word.test(text[b])) return false;
  if (/\d/.test(text[a]) && /[.,]/.test(before) && /\d/.test(text[a - 2] ?? "")) return false;
  if (/\d/.test(text[b]) && /[.,]/.test(after) && /\d/.test(text[b + 2] ?? "")) return false;
  return !(/\d/.test(text[a]) && /[-−±]/.test(before) && !/[\p{L}\p{N}]/u.test(text[a - 2] ?? " "));
}
