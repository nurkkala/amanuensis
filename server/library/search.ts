// Local lexical search (BM25) over the library, tuned for technical text: "ISO 9001",
// "Vdd" and "10 kΩ" are kept as tokens of their own, however they are spaced.
import type { LibraryFile, LibraryPage, LibraryPassage } from "../../shared/library.js";
import { cleanText, split } from "./text.js";

const STOP = new Set(
  "a an and are as at be been but by can could did do does for from had has have he her his how if in into is it its may might more most no not of on or our shall she should so some such than that the their them then there these they this those to was we were what when where which while who why will with would you your".split(" "),
);

const UNIT = /^(?:[pnμumkMGT]?(?:Ω|ohms?|V|A|W|Hz|F|H|m|g|s|S|N|J|Pa|bar|B|b|bps|Nm|Wh|Ah|VA|eV|T|lm|lx|mol|L|l)|°[CF]|K|dB[a-zA-Z]*|rpm|ppm|ppb|%|[kKMGT]i?B|h|min|mm\/s|m\/s)[²³]?$/;

/** Search tokens of a text. Compounds are added alongside their parts. */
export function tokens(raw: string): string[] {
  const out: string[] = [];
  const words = [...cleanText(raw).matchAll(/°[CF]|[%Ω]|[\p{L}\p{N}]+(?:[._\-/:'’][\p{L}\p{N}]+)*[²³]?/gu)].map((m) => ({ text: m[0], at: m.index, end: m.index + m[0].length }));
  words.forEach((w, i) => {
    const next = words[i + 1];
    const near = next && next.at - w.end <= 1;
    const pieces = w.text.split(/[._\-/:'’]/).filter(Boolean);
    const decimal = /^\d+([.:]\d+)*$/.test(w.text);
    if (pieces.length > 1) {
      out.push(pieces.join(decimal ? "." : "").toLowerCase());
      if (!decimal) for (const p of pieces) simple(p, out);
    } else simple(w.text, out);

    // "10 kΩ" and "10kΩ" → #10kΩ (case kept: mW is not MW)
    const joined = w.text.match(/^(\d+(?:[.,]\d+)?)([^\d.,].*)$/);
    if (joined && UNIT.test(joined[2])) out.push(quantity(joined[1], joined[2]));
    else if (near && /^\d+(?:[.,]\d+)?$/.test(w.text) && UNIT.test(next.text)) out.push(quantity(w.text, next.text));
    // "ISO 9001", "ISO-9001", "ISO9001", "ISO 9001:2015" → iso9001
    const code = w.text.match(/^([A-Z][A-Za-z]{1,7})-?(\d{2,}[A-Za-z]?)/);
    if (code) out.push(`#${code[1]}${code[2]}`.toLowerCase());
    else if (near && /^[A-Z][A-Za-z]*[A-Z]$|^[A-Z][a-z]{0,2}$/.test(w.text) && /^\d{2,}/.test(next.text)) out.push(`#${w.text}${next.text.match(/^\d+/)![0]}`.toLowerCase());
    // A subscript set apart: "V DD" → vdd
    if (near && /^[A-Z]$/.test(w.text) && /^[A-Za-z]{2,4}$/.test(next.text) && (next.text === next.text.toUpperCase() || !STOP.has(next.text))) out.push((w.text + next.text).toLowerCase());
  });
  return out;
}

const quantity = (n: string, unit: string) => `#${Number(n.replace(",", "."))}${unit.replace(/ohms?$/, "Ω").replace(/^u/, "μ")}`;

function simple(word: string, out: string[]) {
  const w = word.toLowerCase();
  if (STOP.has(w)) return;
  out.push(/^\p{L}+$/u.test(w) ? stem(w) : w);
}

/** Light stemming: enough to match requirement/requirements, calibrate/calibrated/calibration. */
export function stem(w: string): string {
  if (w.length < 4) return w;
  let s = w;
  if (/(?:ss|us|is)$/.test(s)) return s;
  if (s.endsWith("ies") && s.length > 4) s = `${s.slice(0, -3)}y`;
  else if (/(?:sses|shes|ches|xes|zes)$/.test(s)) s = s.slice(0, -2);
  else if (s.endsWith("s")) s = s.slice(0, -1);
  for (const suffix of ["ation", "ating", "ated", "ator", "ate", "ing", "ed", "ion"]) {
    if (s.endsWith(suffix) && s.length - suffix.length >= 4) {
      s = s.slice(0, -suffix.length);
      if (/([^aeiouls])\1$/.test(s)) s = s.slice(0, -1);
      break;
    }
  }
  return s.length > 4 && s.endsWith("e") ? s.slice(0, -1) : s;
}

interface Chunk {
  fileId: string;
  title: string;
  n: number;
  where: string;
  text: string;
  tf: Map<string, number>;
  length: number;
}

export interface Index {
  chunks: Chunk[];
  df: Map<string, number>;
  average: number;
}

const CHUNK = 1100;

/** Chunks never cross a page, so every passage has exactly one page number. */
export function buildIndex(files: { file: Pick<LibraryFile, "id" | "title">; pages: LibraryPage[] }[]): Index {
  const chunks: Chunk[] = [];
  const df = new Map<string, number>();
  let total = 0;
  for (const { file, pages } of files) {
    const titleTokens = tokens(file.title);
    for (const page of pages) {
      for (const piece of split(page.text, CHUNK)) {
        const tf = new Map<string, number>();
        const own = tokens(piece.text);
        for (const t of own) tf.set(t, (tf.get(t) ?? 0) + 1);
        for (const t of titleTokens) tf.set(t, (tf.get(t) ?? 0) + 0.5);
        for (const t of tf.keys()) df.set(t, (df.get(t) ?? 0) + 1);
        chunks.push({ fileId: file.id, title: file.title, n: page.n, where: page.where, text: piece.text, tf, length: own.length });
        total += own.length;
      }
    }
  }
  return { chunks, df, average: total / Math.max(1, chunks.length) };
}

export interface Hit extends LibraryPassage {
  score: number;
}

/**
 * Best passages first. `strict` drops weak matches, which matter less to a person
 * scanning results than to a model that takes everything it is given as relevant.
 */
export function search(index: Index, query: string, limit = 20, strict = false): Hit[] {
  const terms = [...new Set(tokens(query))];
  if (!terms.length) return [];
  const N = index.chunks.length;
  const idf = new Map(terms.map((t) => [t, Math.log(1 + (N - (index.df.get(t) ?? 0) + 0.5) / ((index.df.get(t) ?? 0) + 0.5))]));
  const hits: Hit[] = [];
  for (const c of index.chunks) {
    let score = 0;
    let matched = 0;
    let exact = false;
    for (const t of terms) {
      const tf = c.tf.get(t);
      if (!tf) continue;
      score += idf.get(t)! * ((tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * (c.length / index.average))));
      if (tf >= 1) matched++;
      if (tf >= 1 && t.startsWith("#")) exact = true;
    }
    if (!matched) continue;
    if (strict && !exact && matched < Math.min(terms.length, 2)) continue;
    hits.push({ fileId: c.fileId, title: c.title, n: c.n, where: c.where, text: c.text, score: score * (0.6 + 0.4 * (matched / terms.length)) });
  }
  hits.sort((a, b) => b.score - a.score);
  const floor = strict ? (hits[0]?.score ?? 0) * 0.25 : 0;
  return hits.filter((h) => h.score >= floor).slice(0, limit);
}
