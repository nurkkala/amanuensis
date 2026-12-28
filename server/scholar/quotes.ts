// Checking that words a model attributes to a source are really there.

interface Folded {
  chars: string;
  /** For each kept character, its index in the original text. */
  map: number[];
}

/**
 * Reduce text to what matters when comparing quotations: letters, digits, and the signs
 * that carry meaning in numbers. Case, spacing, quotation marks, ligatures and line-break
 * hyphens are ignored.
 */
function fold(text: string): Folded {
  let chars = "";
  const map: number[] = [];
  const digit = (i: number, step: 1 | -1) => {
    let j = i + step;
    while (j >= 0 && j < text.length && /\s/.test(text[j])) j += step;
    return /\d/.test(text[j] ?? "");
  };
  for (let i = 0; i < text.length; ) {
    const c = String.fromCodePoint(text.codePointAt(i)!);
    let keep = "";
    if (/[\p{L}\p{N}]/u.test(c)) keep = c.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
    else if (/[%<>=±+≤≥≠]/.test(c)) keep = c;
    else if (/[.,]/.test(c) && /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "")) keep = c;
    else if (/[-−–—‐‑]/.test(c) && digit(i, 1)) keep = "-";
    for (const k of keep) {
      chars += k;
      map.push(...Array.from({ length: k.length }, () => i));
    }
    i += c.length;
  }
  return { chars, map };
}

export interface FoundQuote {
  /** The words as they stand in the source. */
  quote: string;
  /** The whole sentence, so a clipped "no" or "not" is in view. */
  context: string;
  /** Where the quotation starts in the text. */
  at: number;
}

const MIN_CHARS = 16;

/** Find a model's quotation in the source, or null if it isn't there. */
export function verifyQuote(quote: string, source: string): FoundQuote | null {
  const parts = quote
    .trim()
    .replace(/^["'“”‘’«»]+|["'“”‘’«»]+$/g, "")
    .split(/\s*(?:\[\s*)?(?:\.{3,}|…)(?:\s*\])?\s*/)
    .filter((p) => fold(p).chars);
  if (!parts.length || parts.reduce((n, p) => n + fold(p).chars.length, 0) < MIN_CHARS) return null;
  const src = fold(source);
  let after = 0;
  const spans: [number, number][] = [];
  for (const part of parts) {
    const span = findWhole(fold(part).chars, src, source, after);
    if (!span) return null;
    spans.push([src.map[span[0]], src.map[span[1] - 1] + 1]);
    after = span[1];
  }
  // Pieces joined by "…" must come from the same stretch of text.
  if (spans[spans.length - 1][1] - spans[0][0] > 2500) return null;
  const [from] = spans[0];
  const to = spans[spans.length - 1][1];
  return { quote: spans.map(([a, b]) => source.slice(a, b)).join(" … "), context: sentenceOf(source, from, to), at: from };
}

/** Whole words only: "effective in children" must not match inside "ineffective in children". */
function findWhole(needle: string, src: Folded, source: string, from: number): [number, number] | null {
  const letter = (i: number) => /[\p{L}\p{N}]/u.test(source[i] ?? "");
  for (let at = src.chars.indexOf(needle, from); at >= 0; at = src.chars.indexOf(needle, at + 1)) {
    const first = src.map[at];
    const last = src.map[at + needle.length - 1];
    const splitsStart = at > 0 && src.map[at - 1] === first;
    const splitsEnd = src.map[at + needle.length] === last;
    if (!splitsStart && !splitsEnd && !(letter(first) && letter(first - 1)) && !(letter(last) && letter(last + 1))) return [at, at + needle.length];
  }
  return null;
}

function sentenceOf(text: string, from: number, to: number): string {
  let a = from;
  while (a > 0 && from - a < 400 && !(/\n/.test(text[a - 1]) || (/\s/.test(text[a - 1]) && /[.!?]/.test(text[a - 2] ?? "") && !/\b(?:al|vs|cf|fig|e\.g|i\.e|no|dr)\.$/i.test(text.slice(Math.max(0, a - 6), a - 1))))) a--;
  let b = to;
  while (b < text.length && b - to < 400 && !(/[.!?]/.test(text[b - 1]) && /\s/.test(text[b])) && text[b] !== "\n") b++;
  return text.slice(a, b).replace(/\s+/g, " ").trim();
}

/** Does this quotation say no more than the work's own title? */
export function onlyTitle(quote: string, title: string): boolean {
  const q = fold(quote).chars;
  return Boolean(q) && fold(title).chars.includes(q);
}

// ---------------------------------------------------------------- choosing what to show the model

const COMMON = new Set("the and for that with this from are was were has have had its their they which been can may not but also than then these those such into over under more most very between among about using used use our out all any one two both each other some via per as is in of to by on at an or be we it a".split(" "));

export const terms = (s: string) => [...new Set((s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}.-]*[\p{L}\p{N}]/gu) ?? []).filter((w) => w.length > 2 && !COMMON.has(w)))];

/** A crude stem, so "sleeping" and "sleeps" count as "sleep". */
const stem = (w: string) => w.replace(/(?:ations?|ings?|ed|es|s|ly)$/, "").slice(0, 10) || w;

/** How much of `wanted` appears in `text`, from 0 to 1. */
export function overlap(wanted: string[], text: string): number {
  if (!wanted.length) return 0;
  const have = new Set(terms(text).map(stem));
  return wanted.filter((w) => have.has(stem(w))).length / wanted.length;
}

/** From a long text, its opening and the passages closest to the statement, in order. */
export function selectPassages(source: string, statement: string, max = 9000): string {
  if (source.length <= max) return source;
  const chunks: string[] = [];
  let cur = "";
  for (const s of source.split(/(?<=[.!?])\s+|\n+/)) {
    if (cur && cur.length + s.length > 900) {
      chunks.push(cur);
      cur = "";
    }
    // A run with no sentence breaks (a table, bad PDF text) is cut to size.
    for (let rest = s; rest; rest = rest.slice(900)) cur += (cur ? " " : "") + rest.slice(0, 900);
  }
  if (cur) chunks.push(cur);
  const wanted = terms(statement);
  const numbers = statement.match(/\d+(?:[.,]\d+)*/g) ?? [];
  const ranked = chunks.map((c, i) => ({ i, score: overlap(wanted, c) + 0.15 * numbers.filter((n) => c.includes(n)).length + (i === 0 ? 1 : 0) })).sort((a, b) => b.score - a.score);
  const keep = new Set<number>();
  let size = 0;
  for (const { i } of ranked) {
    if (size + chunks[i].length > max) continue;
    keep.add(i);
    size += chunks[i].length;
  }
  return [...keep]
    .sort((a, b) => a - b)
    .map((i, n, all) => (n && all[n - 1] !== i - 1 ? `[…]\n${chunks[i]}` : chunks[i]))
    .join("\n");
}
