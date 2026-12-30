import { counted } from "../../../shared/counts";
import type { CheckFinding, Edit, FindingGroup, Fix, Place } from "../../../shared/checks";
import { place, type Block, type DocModel } from "./model";
export interface Hit {
  b: Block;
  start: number;
  end: number;
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const editOf = (h: Hit, insert: string): Edit => ({
  from: h.b.map[h.start],
  to: h.b.map[h.end - 1] + 1,
  old: h.b.full.slice(h.start, h.end),
  insert,
});
export const changes = (n: number) => counted(n, "change");

export function finding(
  d: DocModel,
  key: string,
  group: FindingGroup,
  level: CheckFinding["level"],
  title: string,
  detail: string,
  hits: (Hit | Place)[],
  fixes: (Fix | null)[] = [],
): CheckFinding {
  const places = hits.map((h) => ("b" in h ? place(d, h.b, h.start, h.end) : h)).sort((a, b) => a.from - b.from);
  return { key, group, level, title, detail, places, fixes: fixes.filter((f): f is Fix => !!f && f.edits.length > 0) };
}

/** Give `word` the capitals of `like` (all capitals, initial capital, or as it is). */
export function matchCase(word: string, like: string): string {
  if (like.length > 1 && like === like.toUpperCase() && like !== like.toLowerCase()) return word.toUpperCase();
  if (/^\p{Lu}/u.test(like) && /^\p{Ll}/u.test(word)) return word[0].toUpperCase() + word.slice(1);
  return word;
}

export function* matches(blocks: Block[], re: RegExp): Generator<{ h: Hit; m: RegExpExecArray }> {
  for (const b of blocks)
    for (const m of b.text.matchAll(re)) yield { h: { b, start: m.index, end: m.index + m[0].length }, m: m as RegExpExecArray };
}

/** Text around a hit, for looking at its neighbours. */
export const before = (h: Hit, n: number) => h.b.text.slice(Math.max(0, h.start - n), h.start);
export const after = (h: Hit, n: number) => h.b.text.slice(h.end, h.end + n);
