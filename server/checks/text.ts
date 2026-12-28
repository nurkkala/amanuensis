// The code half of the AI checks: cutting the document into parts, making sure quotes
// are real, and choosing which statements to compare. Pure, so it can be tested.
import type { CheckSection } from "../../shared/checks.js";

export interface Piece {
  section: number;
  text: string;
}
export type Part = Piece[];

/** Pack sections into parts of at most `limit` characters, splitting long ones between lines. */
export function split(sections: CheckSection[], limit: number): Part[] {
  const parts: Part[] = [];
  let part: Part = [];
  let size = 0;
  const flush = () => {
    if (part.length) parts.push(part);
    part = [];
    size = 0;
  };
  sections.forEach((s, section) => {
    let chunk = "";
    const put = () => {
      if (!chunk.trim()) return;
      if (size && size + chunk.length > limit) flush();
      part.push({ section, text: chunk });
      size += chunk.length;
      chunk = "";
    };
    for (const line of s.text.split("\n"))
      for (const bit of line.length > limit ? line.match(new RegExp(`[\\s\\S]{1,${limit - 200}}(?:[.!?]\\s|$)|[\\s\\S]{1,${limit}}`, "g"))! : [line]) {
        if (chunk && chunk.length + bit.length > limit) put();
        chunk += (chunk ? "\n" : "") + bit;
      }
    put();
  });
  flush();
  return parts;
}

export const showPart = (part: Part, sections: CheckSection[]) => part.map((p) => `${sections[p.section].title ? `## ${sections[p.section].title}\n` : ""}${p.text}`).join("\n\n");

/** Lower-case, one kind of quote, dash and space, no emphasis marks; with a map back to the original. */
function plain(s: string) {
  let out = "";
  const map: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s[i];
    if ("*`".includes(c)) continue;
    if (/[“”„«»]/.test(c)) c = '"';
    else if (/[‘’]/.test(c)) c = "'";
    else if (/[‐‑–—]/.test(c)) c = "-";
    else if (/\s/.test(c)) {
      if (out.endsWith(" ")) continue;
      c = " ";
    } else {
      const l = c.toLowerCase();
      c = l.length === 1 ? l : c;
    }
    out += c;
    map.push(i);
  }
  return { out, map };
}

/** The text a model's quote refers to, exactly as it stands in the document; null if it isn't there. */
export function verbatim(text: string, quote: string): string | null {
  const q = quote.trim().replace(/^["“'‘…\s]+|["”'’…\s]+$/g, "").replace(/\.{3}$/, "").trim();
  if (q.length < 2) return null;
  const want = plain(q).out.trim();
  for (const line of text.split("\n")) {
    if (line.includes(q)) return widen(line, line.indexOf(q), line.indexOf(q) + q.length);
    const { out, map } = plain(line);
    const at = out.indexOf(want);
    if (at >= 0 && want) return widen(line, map[at], map[at + want.length - 1] + 1);
  }
  return null;
}

/** A scrap like "40 kg" says little and may occur twice: take the sentence it's in. */
function widen(line: string, start: number, end: number): string {
  if (end - start < 20) {
    const before = Math.max(...[". ", "? ", "! "].map((x) => line.lastIndexOf(x, start - 1)));
    const next = line.slice(end).search(/[.!?](?:\s|$)/);
    start = before >= 0 ? before + 2 : 0;
    end = next >= 0 ? end + next + 1 : line.length;
    if (end - start > 240) end = start + 240;
  }
  return line.slice(start, end).trim();
}

const STOP = new Set("a an and are as at be been but by can could did do does each for from had has have how if in into is it its may more most must no not of on only or other our shall should so some such than that the their them then there these they this those to up use used uses using very was we were what when where which while who will with would you your any all also per between within during after before about over under".split(" "));

export function stems(text: string): string[] {
  return (text.toLowerCase().match(/\p{L}[\p{L}\p{N}]+/gu) ?? []).filter((w) => !STOP.has(w)).map((w) => (w.length > 4 ? w.replace(/ies$/, "y").replace(/(?:ings?|ers?|ed|es|e|s)$/, "") : w));
}

function vectors(docs: string[][]) {
  const df = new Map<string, number>();
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1);
  return docs.map((d) => {
    const v = new Map<string, number>();
    for (const w of d) v.set(w, (v.get(w) ?? 0) + Math.log(1 + docs.length / df.get(w)!));
    const norm = Math.sqrt([...v.values()].reduce((a, x) => a + x * x, 0)) || 1;
    for (const [w, x] of v) v.set(w, x / norm);
    return v;
  });
}
const cosine = (a: Map<string, number>, b: Map<string, number>) => {
  let s = 0;
  for (const [w, x] of a) s += x * (b.get(w) ?? 0);
  return s;
};

export interface Statement {
  type: string;
  about: string;
  quote: string;
  section: number;
}

/** Groups of statements that seem to be about the same thing, the most alike first. */
export function relatedGroups(items: Statement[], maxGroups: number, maxSize = 6): number[][] {
  // What it's about weighs more than how it's put.
  const about = vectors(items.map((x) => stems(x.about)));
  const all = vectors(items.map((x) => [...stems(x.about), ...stems(x.about), ...stems(x.quote)]));
  const numbers = items.map((x) => new Set(x.quote.match(/\d+(?:[.,]\d+)*/g) ?? []));
  const unitsOf = items.map((x) => new Set([...x.quote.toLowerCase().matchAll(/\d\s?([\p{L}°%Ωµμ]+)/gu)].map((m) => m[1].replace(/s$/, ""))));
  const words = items.map((x) => new Set(stems(`${x.about} ${x.quote}`)));
  const shares = <T>(a: Set<T>, b: Set<T>, except?: Set<string>) => [...a].some((x) => b.has(x) && !except?.has(String(x)));
  const pairs: { i: number; j: number; score: number }[] = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].quote === items[j].quote) continue;
      let score = Math.max(cosine(about[i], about[j]) * 0.9, cosine(all[i], all[j]));
      const differ = numbers[i].size > 0 && numbers[j].size > 0 && !shares(numbers[i], numbers[j]);
      // Same unit, different figure, and a word in common ("a sample every 15 minutes", "sampled every 20 minutes").
      const sameUnit = differ && shares(unitsOf[i], unitsOf[j]) && shares(words[i], words[j], new Set([...unitsOf[i]].flatMap(stems)));
      if (sameUnit) score = Math.max(score, 0.3) + 0.1;
      if (score < 0.22) continue;
      if (items[i].section !== items[j].section) score += 0.1;
      // Different figures for a similar thing are the likeliest conflict.
      if (differ) score += 0.15;
      pairs.push({ i, j, score });
    }
  pairs.sort((a, b) => b.score - a.score);
  const groups: number[][] = [];
  for (const { i, j } of pairs) {
    if (groups.some((g) => g.includes(i) && g.includes(j))) continue;
    const near = groups.find((g) => g.length < maxSize && (g.includes(i) || g.includes(j)));
    if (near) near.push(near.includes(i) ? j : i);
    else if (groups.length < maxGroups) groups.push([i, j]);
  }
  return groups;
}

/** The passages most related to a statement, from anywhere but its own spot. */
export function relatedPassages(sections: CheckSection[], from: Statement, count: number, size: number): { section: string; text: string }[] {
  const passages = split(sections, size).flatMap((p) => p).filter((p) => p.text.length > 40);
  const v = vectors([[...stems(from.about), ...stems(from.quote)], ...passages.map((p) => [...stems(sections[p.section].title), ...stems(p.text)])]);
  return passages
    .map((p, i) => ({ p, score: cosine(v[0], v[i + 1]) }))
    .filter((x) => x.score > 0.03 && !(x.p.section === from.section && x.p.text.includes(from.quote) && x.p.text.length < from.quote.length + 80))
    .sort((a, b) => b.score - a.score)
    .slice(0, count)
    .map((x) => ({ section: sections[x.p.section].title, text: x.p.text }));
}

export function around(text: string, quote: string, chars = 220): string {
  const at = text.indexOf(quote);
  return at < 0 ? "" : text.slice(Math.max(0, at - chars), at + quote.length + chars).replace(/\n/g, " / ");
}

const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/s$/, "");

/** Whether two names could puzzle a reader: not spellings, short forms or an acronym and its long form. */
export function distinctNames(a: string, b: string, text: string): boolean {
  const [x, y] = [flat(a), flat(b)];
  if (!x || !y || x.includes(y) || y.includes(x)) return false;
  const t = text.toLowerCase();
  if (t.includes(`${a.toLowerCase()} (${b.toLowerCase()}`) || t.includes(`${b.toLowerCase()} (${a.toLowerCase()}`)) return false;
  const initials = (s: string) => s.split(/[\s-]+/).map((w) => w[0]?.toLowerCase() ?? "").join("");
  return initials(a) !== y && initials(b) !== x;
}

export function sentenceWith(text: string, name: string): string | null {
  for (const line of text.split("\n")) {
    const at = line.toLowerCase().indexOf(name.toLowerCase());
    if (at < 0 || /\p{L}/u.test(line[at - 1] ?? "") ) continue;
    const start = Math.max(line.lastIndexOf(". ", at) + 2, at - 80, 0);
    const from = start <= 1 || line[start - 1] === " " ? start : Math.min(at, line.indexOf(" ", start) + 1 || at);
    const stop = line.indexOf(". ", at);
    return line.slice(from < 2 && !line.slice(0, at).includes(". ") && at <= 80 ? 0 : from, Math.min(stop < 0 ? line.length : stop + 1, at + name.length + 90)).trim();
  }
  return null;
}
