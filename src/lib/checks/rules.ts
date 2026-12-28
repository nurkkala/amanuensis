// The instant checks: no AI, only code. Each errs towards silence, because one false
// alarm costs more trust than one missed slip.
import type { CheckFinding, Edit, FindingGroup, Fix, Place } from "../../../shared/checks";
import { TECHNICAL_MODES } from "../../../shared/checks";
import type { WritingMode } from "../../../shared/schemas";
import { EMPHASIS, HYPHEN_MATTERS, ISE_TO_IZE, IZE_TO_ISE, KNOWN_ACRONYMS, OPEN_OR_CLOSED, PROPER, PROPER_AMBIGUOUS, SMALL_WORDS, UK_TO_US, UNITS, US_TO_UK, VAGUE, type Unit } from "./lists";
import { BLANK, place, prose, sentences, wordsOf, type Block, type DocModel } from "./model";

export interface Hit {
  b: Block;
  start: number;
  end: number;
}

export const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const editOf = (h: Hit, insert: string): Edit => ({ from: h.b.map[h.start], to: h.b.map[h.end - 1] + 1, old: h.b.full.slice(h.start, h.end), insert });
export const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
export const changes = (n: number) => `${n} change${n === 1 ? "" : "s"}`;

export function finding(d: DocModel, key: string, group: FindingGroup, level: CheckFinding["level"], title: string, detail: string, hits: (Hit | Place)[], fixes: (Fix | null)[] = []): CheckFinding {
  const places = hits.map((h) => ("b" in h ? place(d, h.b, h.start, h.end) : h)).sort((a, b) => a.from - b.from);
  return { key, group, level, title, detail, places, fixes: fixes.filter((f): f is Fix => !!f && f.edits.length > 0) };
}

/** Give `word` the capitals of `like` (all capitals, initial capital, or as it is). */
export function matchCase(word: string, like: string): string {
  if (like.length > 1 && like === like.toUpperCase() && like !== like.toLowerCase()) return word.toUpperCase();
  if (/^\p{Lu}/u.test(like) && /^\p{Ll}/u.test(word)) return word[0].toUpperCase() + word.slice(1);
  return word;
}

function* matches(blocks: Block[], re: RegExp): Generator<{ h: Hit; m: RegExpExecArray }> {
  for (const b of blocks) for (const m of b.text.matchAll(re)) yield { h: { b, start: m.index, end: m.index + m[0].length }, m: m as RegExpExecArray };
}

/** Text around a hit, for looking at its neighbours. */
const before = (h: Hit, n: number) => h.b.text.slice(Math.max(0, h.start - n), h.start);
const after = (h: Hit, n: number) => h.b.text.slice(h.end, h.end + n);

// ------------------------------------------------------------------ acronyms

/** The words before "(ABC)" that ABC stands for, if they do. */
export function longForm(acronym: string, lead: string): string | null {
  const letters = acronym.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
  const window = lead.trimEnd().split(/\s+/).slice(-Math.min(letters.length * 2 + 1, letters.length + 5));
  for (let i = window.length - 1; i >= 0; i--) if (standsFor(letters, window.slice(i))) return window.slice(i).join(" ").replace(/^[^\p{L}\p{N}]+/u, "");
  return null;
}

/** Whether `words` spell out `letters`: every letter in order, most of them starting a word. */
function standsFor(letters: string, words: string[]): boolean {
  const parts = words.flatMap((w) => w.split(/[-–/]/)).map((w) => w.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase()).filter(Boolean);
  // X stands for a word in "ex" ("eXtensible").
  const begins = (w: string, l: string) => w[0] === l || (l === "x" && w.startsWith("ex"));
  if (!parts.length || !begins(parts[0], letters[0])) return false;
  const last = parts.length;
  // Try to match from each word, letters inside a word only after its first letter.
  const go = (p: number, l: number, starts: number, skipped: number): boolean => {
    if (l === letters.length) return parts.slice(p).every((w) => SMALL_WORDS.has(w)) && p === last && starts >= Math.max(2, Math.ceil(letters.length * 0.6)) && skipped === 0;
    if (p >= last) return false;
    if (begins(parts[p], letters[l])) {
      if (go(p + 1, l + 1, starts + 1, skipped)) return true;
      // Further letters from inside this word ("eXtensible", "photovoltaic").
      let at = 1;
      for (let k = l + 1; k < letters.length; k++) {
        at = parts[p].indexOf(letters[k], at);
        if (at < 0) break;
        at++;
        if (go(p + 1, k + 1, starts + 1, skipped)) return true;
      }
    }
    return SMALL_WORDS.has(parts[p]) && go(p + 1, l, starts, skipped);
  };
  return go(0, 0, 0, 0);
}

const ACRONYM = /(?<![\p{L}\p{N}_+\uFFFC-])[A-Z][A-Z0-9]*[A-Z][A-Z0-9]*(?=s?(?![\p{L}\p{N}_]))/gu;

export function acronyms(d: DocModel, mode: WritingMode, glossary: { term: string; expansion: string }[] = []): CheckFinding[] {
  const lowercase = new Set<string>();
  for (const b of d.blocks) for (const w of wordsOf(b)) if (w.w === w.lower) lowercase.add(w.lower);
  const uses = new Map<string, (Hit & { order: number })[]>();
  const defs = new Map<string, (Hit & { order: number; long: string })[]>();
  d.blocks.forEach((b, i) => {
    if (b.kind === "quote") return;
    for (const m of b.text.matchAll(ACRONYM)) {
      const a = m[0];
      if (a.length < 2 || a.length > 6) continue;
      const h = { b, start: m.index, end: m.index + a.length, order: i * 1e5 + m.index };
      const plural = b.text[h.end] === "s" ? 1 : 0;
      let long: string | null = null;
      if (b.text[h.start - 1] === "(" && b.text[h.end + plural] === ")") long = longForm(a, b.text.slice(0, h.start - 1));
      else {
        const paren = b.text.slice(h.end + plural).match(/^\s\(([^()]{4,80})\)/);
        if (paren && standsFor(a.toLowerCase(), paren[1].split(/[,;:]/)[0].split(/\s+/))) long = paren[1].split(/[,;:]/)[0];
        const said = b.text.slice(h.end).match(/^(?:,? (?:stands for|is short for|short for|means)|:| [–—]) ([^.;,()\uFFFC]{4,80})/);
        if (!long && said) for (let n = 2; n <= Math.min(8, said[1].split(/\s+/).length) && !long; n++) if (standsFor(a.toLowerCase(), said[1].split(/\s+/).slice(0, n))) long = said[1].split(/\s+/).slice(0, n).join(" ");
      }
      if (long) (defs.get(a) ?? defs.set(a, []).get(a)!).push({ ...h, long });
      else (uses.get(a) ?? uses.set(a, []).get(a)!).push(h);
    }
  });
  const out: CheckFinding[] = [];
  for (const [a, ds] of defs) {
    const first = ds[0];
    const us = uses.get(a) ?? [];
    const early = us.filter((u) => u.order < first.order && u.b.kind !== "heading" && u.b.kind !== "cell" && first.b !== u.b);
    if (early.length && first.b.kind !== "cell")
      out.push(finding(d, `acronym-before:${a}`, "acronyms", "problem", `“${a}” is used before it's explained`, `It's spelled out later, as “${first.long}”. Explain it the first time instead.`, [...early.slice(0, 5), first]));
    const again = ds.filter((x) => x.b.kind !== "cell" && x.b.kind !== "heading" && x.long.toLowerCase().replace(/s$/, "") === first.long.toLowerCase().replace(/s$/, ""));
    // An abstract or summary may define an acronym that the body defines again.
    const abstracts = (x: Hit) => /abstract|summary/i.test(d.sections[x.b.section]?.title ?? "");
    const body = again.filter((x) => !abstracts(x));
    if (body.length > 1) out.push(finding(d, `acronym-twice:${a}`, "acronyms", "suggestion", `“${a}” is explained ${times(body.length)}`, `Once is enough: after the first time, write just “${a}”.`, body));
    const different = ds.filter((x) => x.long.toLowerCase().replace(/[-\s]|s$/g, "") !== first.long.toLowerCase().replace(/[-\s]|s$/g, ""));
    if (different.length) out.push(finding(d, `acronym-two:${a}`, "acronyms", "problem", `“${a}” stands for two things`, `“${first.long}” and “${different[0].long}”. Use another abbreviation for one of them.`, [first, different[0]]));
    if (!us.length && ds.length === 1 && first.b.kind !== "cell" && !KNOWN_ACRONYMS.has(a))
      out.push(finding(d, `acronym-unused:${a}`, "acronyms", "note", `“${a}” is introduced but never used`, `You can leave out the abbreviation and keep “${first.long}”.`, [first]));
  }
  if (TECHNICAL_MODES.includes(mode)) {
    const unexplained: { a: string; us: Hit[] }[] = [];
    const inGlossary = new Map(glossary.map((g) => [g.term.toUpperCase(), g]));
    for (const [a, all] of uses) {
      if (defs.has(a) || KNOWN_ACRONYMS.has(a) || EMPHASIS.has(a) || lowercase.has(a.toLowerCase()) || /^[IVXLCDM]+$/.test(a) || /\d/.test(a)) continue;
      const us = all.filter((h) => {
        // Part of a name or a longer phrase in capitals.
        if (/(?:^|\s)\p{Lu}[\p{L}\p{N}]*\s$/u.test(before(h, 24)) && !/[.!?:]\s+\p{Lu}\p{Ll}*\s$/u.test(before(h, 24)) && h.start > 24) return false;
        return !/^s?\s\p{Lu}/u.test(after(h, 3)) && !/^[-–/]\p{Lu}/u.test(after(h, 3)) && !/^-?\d/.test(after(h, 2));
      });
      const known = inGlossary.get(a);
      const body = us.filter((h) => h.b.kind !== "heading");
      if (known?.expansion && body.length) {
        const h = body[0];
        out.push(finding(d, `acronym-undefined:${a}`, "acronyms", "suggestion", `“${a}” isn't explained`, `Your glossary says it stands for “${known.expansion}”.`, body.slice(0, 5), [{ label: `Write “${known.expansion} (${a})” the first time`, edits: [editOf(h, `${known.expansion} (${a})`)] }]));
      } else if (!known && us.length >= 3 && us.length === all.length) unexplained.push({ a, us });
    }
    if (unexplained.length) {
      const names = unexplained.map((x) => `“${x.a}”`).join(", ");
      out.push(finding(d, `acronym-undefined:${unexplained.map((x) => x.a).sort().join(",")}`, "acronyms", "note", unexplained.length === 1 ? `${names} is never explained` : `${unexplained.length} acronyms are never explained`, `${unexplained.length > 1 ? `${names}. ` : ""}If some readers won't know ${unexplained.length > 1 ? "them, spell them" : "it, spell it"} out the first time.`, unexplained.map((x) => x.us[0])));
    }
  }
  return out;
}

// ------------------------------------------------------------------ one spelling per term

/** Findings with every variant's places, and a fix for each way of settling it. */
function variants(d: DocModel, key: string, forms: Map<string, Hit[]>, title: (names: string[]) => string, detail: string): CheckFinding {
  const names = [...forms.keys()].sort((a, b) => forms.get(b)!.length - forms.get(a)!.length);
  const fixes = names.map((n) => {
    const edits = names.filter((x) => x !== n).flatMap((x) => forms.get(x)!.map((h) => editOf(h, matchCase(n, h.b.full.slice(h.start, h.end)))));
    return { label: `Use “${n}” (${changes(edits.length)})`, edits };
  });
  return finding(d, key, "spelling", "suggestion", title(names), detail || names.map((n) => `“${n}” ${times(forms.get(n)!.length)}`).join(", ") + ".", [...forms.values()].flat(), fixes);
}

export function hyphenation(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  const closed = new Map<string, Hit[]>();
  const hyphen = new Map<string, { form: string; hits: Hit[] }>();
  // Pairs in attributive position ("real-time system"), where the two spellings do the same job.
  const attributive = new Map<string, { hyphen: Hit[]; open: Hit[]; form: string }>();
  const openPairs = new Map<string, Hit[]>();
  const blocks = prose(d);
  const singular = (w: string) => (w.length > 5 && /[^s]s$/.test(w) ? w.slice(0, -1) : w);
  for (const b of blocks) {
    const ws = wordsOf(b);
    ws.forEach((w, i) => {
      const h = { b, start: w.start, end: w.end };
      const next = ws[i + 1];
      // "sameSite" and "ReturnType" are identifiers, not spellings.
      if (/\p{Ll}\p{Lu}/u.test(w.w)) return;
      if (/^\p{L}+$/u.test(w.w)) {
        (closed.get(w.lower) ?? closed.set(w.lower, []).get(w.lower)!).push(h);
        if (next && b.text.slice(w.end, next.start) === " ") {
          const pair = `${w.lower} ${next.lower}`;
          (openPairs.get(pair) ?? openPairs.set(pair, []).get(pair)!).push({ b, start: w.start, end: next.end });
        }
      } else if (/^\p{L}+-\p{L}+$/u.test(w.w)) {
        const k = w.lower;
        const entry = hyphen.get(k) ?? hyphen.set(k, { form: k, hits: [] }).get(k)!;
        entry.hits.push(h);
        if (next && next.w === next.lower && next.w.length >= 4 && b.text.slice(w.end, next.start) === " ") {
          const key = `${k.replace("-", " ")} ${singular(next.lower)}`;
          const a = attributive.get(key) ?? attributive.set(key, { hyphen: [], open: [], form: k }).get(key)!;
          a.hyphen.push(h);
        }
      }
    });
  }
  for (const [form, { hits }] of hyphen) {
    const joined = form.replace("-", "");
    if (HYPHEN_MATTERS.has(joined)) continue;
    const plain = closed.get(joined);
    if (plain) out.push(variants(d, `variant:${joined}`, new Map([[form, hits], [joined, plain]]), (n) => `${n.map((x) => `“${x}”`).join(" and ")} are both used`, ""));
  }
  for (const pair of OPEN_OR_CLOSED) {
    const joined = pair.replace(" ", "");
    for (const s of ["", "s"]) {
      const open = openPairs.get(pair + s);
      const shut = closed.get(joined + s) ?? closed.get(joined + (s ? "" : "s"));
      if (!open || !shut) continue;
      const other = closed.get(joined + s) ? joined + s : null;
      const key = `variant:${joined}`;
      if (out.some((f) => f.key === key)) continue;
      if (other) out.push(variants(d, key, new Map([[pair + s, open], [other, shut]]), (n) => `${n.map((x) => `“${x}”`).join(" and ")} are both used`, ""));
      else out.push(finding(d, key, "spelling", "suggestion", `“${pair}” and “${joined}” are both used`, "Pick one spelling.", [...open, ...shut]));
    }
  }
  for (const b of blocks) {
    const ws = wordsOf(b);
    for (let i = 0; i + 2 < ws.length; i++) {
      if (b.text.slice(ws[i].end, ws[i + 1].start) !== " " || b.text.slice(ws[i + 1].end, ws[i + 2].start) !== " ") continue;
      const a = attributive.get(`${ws[i].lower} ${ws[i + 1].lower} ${singular(ws[i + 2].lower)}`);
      if (a) a.open.push({ b, start: ws[i].start, end: ws[i + 1].end });
    }
  }
  for (const [key, a] of attributive) {
    if (!a.open.length) continue;
    out.push(variants(d, `variant:${key}`, new Map([[a.form, a.hyphen], [a.form.replace("-", " "), a.open]]), () => `“${a.form}” isn't always hyphenated`, `Both spellings come before “${key.split(" ")[2]}”.`));
  }
  return out;
}

export function capitals(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  const forms = new Map<string, Map<string, Hit[]>>();
  const blocks = prose(d);
  for (const b of blocks)
    for (const w of wordsOf(b)) {
      if (w.w.length < 4 || /['’-]/.test(w.w)) continue;
      const m = forms.get(w.lower) ?? forms.set(w.lower, new Map()).get(w.lower)!;
      (m.get(w.w) ?? m.set(w.w, []).get(w.w)!).push({ b, start: w.start, end: w.end });
    }
  for (const [lower, m] of forms) {
    // "GitHub" and "Github": a capital inside the word shows that it's a name.
    const names = [...m.keys()].filter((f) => /\p{Ll}\p{Lu}/u.test(f) || /^\p{Lu}{2,}\p{Ll}/u.test(f));
    const proper = PROPER.find((p) => p.toLowerCase() === lower);
    let real = names.length ? names : proper && !PROPER_AMBIGUOUS.has(lower) && m.has(proper) ? [proper] : [];
    // Acronym plurals ("APIs") and identifiers aren't names.
    real = real.filter((n) => !/^\p{Lu}{2,}s$/u.test(n));
    if (!real.length) continue;
    // "arrayFormat" is an identifier; its lower-case form may be the event or option itself.
    const identifier = real.every((n) => /^\p{Ll}/u.test(n));
    const kept = new Map([...m].filter(([f]) => f !== f.toUpperCase() && !(identifier && f === lower)));
    if (kept.size < 2) continue;
    const list = [...kept.keys()];
    const canonical = [...real].sort((a, b) => kept.get(b)!.length - kept.get(a)!.length);
    const fixes = canonical.map((n) => {
      const edits = list.filter((x) => x !== n).flatMap((x) => kept.get(x)!.map((h) => editOf(h, n)));
      return { label: `Use “${n}” (${changes(edits.length)})`, edits };
    });
    out.push(finding(d, `capitals:${lower}`, "spelling", "suggestion", `${list.map((x) => `“${x}”`).join(" and ")} are both used`, list.map((n) => `“${n}” ${times(kept.get(n)!.length)}`).join(", ") + ".", [...kept.values()].flat(), fixes));
  }
  // "Machine Learning" and "machine learning", in running text.
  const pairs = new Map<string, { cap: Hit[]; low: Hit[]; form: string }>();
  for (const b of blocks) {
    if (b.kind !== "paragraph" && b.kind !== "list") continue;
    const ws = wordsOf(b);
    for (let i = 0; i + 1 < ws.length; i++) {
      const [x, y] = [ws[i], ws[i + 1]];
      if (b.text.slice(x.end, y.start) !== " " || x.w.length < 4 || y.w.length < 4) continue;
      const cap = /^\p{Lu}\p{Ll}+$/u.test(x.w) && /^\p{Lu}\p{Ll}+$/u.test(y.w);
      const low = x.w === x.lower && y.w === y.lower;
      if (!cap && !low) continue;
      const key = `${x.lower} ${y.lower}`;
      const e = pairs.get(key) ?? pairs.set(key, { cap: [], low: [], form: "" }).get(key)!;
      const h = { b, start: x.start, end: y.end };
      if (low) e.low.push(h);
      else {
        const prev = ws[i - 1];
        const next = ws[i + 2];
        const partOfName = (prev && /^\p{Lu}/u.test(prev.w) && !prev.first && b.text.slice(prev.end, x.start) === " ") || (next && /^\p{Lu}/u.test(next.w) && b.text.slice(y.end, next.start) === " ");
        // A label in bold, a term being defined ("Long Form (LF)"), or the start of a sentence.
        const label = b.marks[x.start] !== b.marks[0] || /^\s*\(\p{Lu}/u.test(b.text.slice(y.end, y.end + 4));
        if (!partOfName && !label && !x.first) {
          e.cap.push(h);
          e.form = `${x.w} ${y.w}`;
        }
      }
    }
  }
  for (const [low, e] of pairs)
    if (e.cap.length >= 2 && e.low.length >= 2) {
      const toLow = e.cap.map((h) => editOf(h, low));
      const toCap = e.low.map((h) => editOf(h, e.form));
      out.push(finding(d, `capitals:${low}`, "spelling", "suggestion", `“${e.form}” and “${low}” are both used`, `Capitalised ${times(e.cap.length)}, lower case ${times(e.low.length)}.`, [...e.cap, ...e.low], [{ label: `Use “${low}” (${changes(toLow.length)})`, edits: toLow }, { label: `Use “${e.form}” (${changes(toCap.length)})`, edits: toCap }]));
    }
  return out;
}

export interface SpellingHits {
  uk: { h: Hit; to: string }[];
  us: { h: Hit; to: string }[];
  ise: { h: Hit; to: string }[];
  ize: { h: Hit; to: string }[];
}

export function spellingHits(d: DocModel): SpellingHits {
  const r: SpellingHits = { uk: [], us: [], ise: [], ize: [] };
  for (const b of prose(d))
    for (const w of wordsOf(b)) {
      // Names keep their own spelling ("Center for Disease Control").
      if (/^\p{Lu}/u.test(w.w) && !w.first) continue;
      const h = { b, start: w.start, end: w.end };
      const parts = w.lower.split("-");
      const swap = (map: Map<string, string>) => {
        if (map.has(w.lower)) return map.get(w.lower)!;
        if (parts.length < 2 || !parts.some((p) => map.has(p))) return null;
        return parts.map((p) => map.get(p) ?? p).join("-");
      };
      for (const [list, map] of [[r.uk, UK_TO_US], [r.us, US_TO_UK], [r.ise, ISE_TO_IZE], [r.ize, IZE_TO_ISE]] as const) {
        const to = swap(map);
        if (to) list.push({ h, to: matchCase(to, w.w) });
      }
    }
  return r;
}

export function spellingVariety(d: DocModel): CheckFinding[] {
  const s = spellingHits(d);
  const british = [...s.uk, ...s.ise];
  const edits = (l: { h: Hit; to: string }[]) => l.map((x) => editOf(x.h, x.to));
  const sample = (l: { h: Hit }[]) => [...new Set(l.map((x) => x.h.b.full.slice(x.h.start, x.h.end).toLowerCase()))].slice(0, 3).map((w) => `“${w}”`).join(", ");
  if (british.length && s.us.length) {
    const toUk = [...edits(s.us), ...(s.ise.length ? edits(s.ize) : [])];
    const toUs = edits(british);
    return [
      finding(d, "spelling-variety", "spelling", "suggestion", "British and American spelling are mixed", `British: ${sample(british)}. American: ${sample(s.us)}.`, (british.length < s.us.length ? british : s.us).map((x) => x.h), [
        { label: `Make it British (${changes(toUk.length)})`, edits: toUk },
        { label: `Make it American (${changes(toUs.length)})`, edits: toUs },
      ]),
    ];
  }
  if (s.ise.length && s.ize.length)
    return [
      finding(d, "spelling-ise", "spelling", "suggestion", "Both -ise and -ize are used", `${sample(s.ise)}, but ${sample(s.ize)}.`, (s.ise.length < s.ize.length ? s.ise : s.ize).map((x) => x.h), [
        { label: `Use -ise (${changes(s.ize.length)})`, edits: edits(s.ize) },
        { label: `Use -ize (${changes(s.ise.length)})`, edits: edits(s.ise) },
      ]),
    ];
  return [];
}

// ------------------------------------------------------------------ units and numbers

export interface Quantity {
  h: Hit;
  number: string;
  gap: string;
  symbol: string;
  unit: Unit;
}

const unitList = [...UNITS].sort((a, b) => b.symbol.length - a.symbol.length);
const QUANTITY = new RegExp(`(?<![\\p{L}\\p{N}_.,/-])([±~≈<>≤≥]?\\d[\\d,]*(?:\\.\\d+)?)([ \\u00a0\\u202f]?)(${unitList.map((u) => escapeRe(u.symbol)).join("|")})(?![\\p{L}\\p{N}_/²³^])`, "gu");
const bySymbol = new Map(UNITS.map((u) => [u.symbol, u]));

export function quantities(d: DocModel): Quantity[] {
  const out: Quantity[] = [];
  for (const { h, m } of matches(prose(d), QUANTITY)) {
    if (/(?:section|figure|fig\.|table|step|chapter|appendix|version|part|item|row|line|page|level)\s$/i.test(before(h, 14))) continue;
    out.push({ h, number: m[1], gap: m[2], symbol: m[3], unit: bySymbol.get(m[3])! });
  }
  return out;
}

export function units(d: DocModel, mode: WritingMode, opts: { spacing: boolean; system: boolean } = { spacing: true, system: true }): CheckFinding[] {
  const out: CheckFinding[] = [];
  const qs = quantities(d);
  if (opts.spacing) {
    // A single letter closed up ("3s", "5V", "30m") is often a label, so it can't start a finding.
    const spaced = qs.filter((q) => q.gap && q.symbol !== "h" && !/^\p{Ll}{3,}$/u.test(q.symbol));
    const tight = qs.filter((q) => !q.gap && q.symbol.length > 1 && !q.symbol.startsWith("°"));
    if (spaced.length && tight.length) {
      const open = tight.map((q) => editOf(q.h, `${q.number}\u00a0${q.symbol}`));
      const shut = spaced.filter((q) => q.symbol.length > 1).map((q) => editOf(q.h, `${q.number}${q.symbol}`));
      const show = (l: Quantity[]) => `“${l[0].h.b.full.slice(l[0].h.start, l[0].h.end)}”`;
      out.push(finding(d, "unit-spacing", "units", "suggestion", "The space between number and unit varies", `${show(spaced)}, but ${show(tight)}. The usual style (SI) has a space.`, (tight.length <= spaced.length ? tight : spaced).map((q) => q.h), [
        { label: `Put a space (${changes(open.length)})`, edits: open },
        { label: `No space (${changes(shut.length)})`, edits: shut },
      ]));
    }
  }
  // One unit written two ways: "kB" and "KB", "ml" and "mL".
  const seen = new Map<string, Map<string, Quantity[]>>();
  for (const q of qs) {
    if (!["ml", "kb"].includes(q.symbol.toLowerCase())) continue;
    const m = seen.get(q.symbol.toLowerCase()) ?? seen.set(q.symbol.toLowerCase(), new Map()).get(q.symbol.toLowerCase())!;
    (m.get(q.symbol) ?? m.set(q.symbol, []).get(q.symbol)!).push(q);
  }
  for (const [k, m] of seen) {
    if (m.size < 2) continue;
    const names = [...m.keys()];
    out.push(finding(d, `unit-symbol:${k}`, "units", "suggestion", `${names.map((n) => `“${n}”`).join(" and ")} are both used`, "Write the unit one way throughout.", [...m.values()].flat().map((q) => q.h), names.map((n) => {
      const edits = names.filter((x) => x !== n).flatMap((x) => m.get(x)!.map((q) => editOf(q.h, `${q.number}${q.gap}${n}`)));
      return { label: `Use “${n}” (${changes(edits.length)})`, edits };
    })));
  }
  // Symbols that are simply wrong.
  const wrong: [RegExp, string][] = [[/(?<=\d[ \u00a0]?)(?:KHz|Khz|khz)(?![\p{L}\p{N}])/gu, "kHz"], [/(?<=\d[ \u00a0]?)(?:Mhz|mhz)(?![\p{L}\p{N}])/gu, "MHz"], [/(?<=\d[ \u00a0]?)(?:Ghz|ghz)(?![\p{L}\p{N}])/gu, "GHz"], [/(?<=\d[ \u00a0]?)(?:KG|Kg)(?![\p{L}\p{N}])/gu, "kg"]];
  for (const [re, right] of wrong) {
    const hits = [...matches(prose(d), re)].map((x) => x.h);
    if (hits.length) out.push(finding(d, `unit-wrong:${right}`, "units", "suggestion", `The symbol is “${right}”`, "Capitals matter in unit symbols.", hits, [{ label: `Use “${right}” (${changes(hits.length)})`, edits: hits.map((h) => editOf(h, right)) }]));
  }
  if (opts.system && TECHNICAL_MODES.includes(mode)) {
    for (const dim of ["length", "mass", "temperature", "volume", "pressure", "speed"]) {
      const of = qs.filter((q) => q.unit.dimension === dim && !(q.symbol === "m" && !q.gap));
      // A conversion next to it ("30 cm (12 inches)") is a courtesy, not a mix.
      const converted = (q: Quantity) => /[(/]\s*(?:about |approximately |approx\. |~)?$/.test(before(q.h, 18)) || of.some((o) => o !== q && o.unit.system !== q.unit.system && o.h.b === q.h.b && o.h.start >= q.h.end && o.h.start - q.h.end <= 18 && /[(/]/.test(q.h.b.text.slice(q.h.end, o.h.start)));
      const metric = of.filter((q) => q.unit.system === "metric" && !converted(q));
      const imperial = of.filter((q) => q.unit.system === "imperial" && !converted(q));
      if (metric.length && imperial.length)
        out.push(finding(d, `unit-system:${dim}`, "units", "suggestion", `Metric and imperial units are mixed for ${dim}`, `${metric[0].symbol} and ${imperial[0].symbol} are both used, with no conversion beside them.`, (metric.length < imperial.length ? metric : imperial).map((q) => q.h)));
    }
  }
  return out;
}

export function percents(d: DocModel) {
  const symbol: { h: Hit; to: string }[] = [];
  const word: { h: Hit; to: string }[] = [];
  for (const { h, m } of matches(prose(d), /(?<![\p{L}\p{N}.,])(\d[\d,]*(?:\.\d+)?)(\s?%|\s(?:percent|per cent)(?!\p{L}))/gu)) {
    if (m[2].includes("%")) symbol.push({ h, to: `${m[1]} percent` });
    else word.push({ h, to: `${m[1]}%` });
  }
  return { symbol, word };
}

export function numbers(d: DocModel, opts: { percent: boolean } = { percent: true }): CheckFinding[] {
  const out: CheckFinding[] = [];
  const blocks = prose(d);
  const grouped: Hit[] = [];
  const plain: Hit[] = [];
  for (const { h, m } of matches(blocks, /(?<![\p{L}\p{N}.,:_#/$£€+-])(?:\d{1,3}(?:,\d{3})+|\d{5,9})(?![\p{L}\p{N}_:/-]|[.,]\d)/gu)) {
    if (m[0].includes(",")) {
      if (/\d,\d{3},\d{3}|\d{2,3},\d{3}/.test(m[0])) grouped.push(h);
    } else if (!/(?:\bports?|\bIDs?|\bno\.?|\bnumbers?|\bRFC|\bISO|\bPR|\bissues?|\bpart|\bmodel|\bserial|\bcode|\bversion|\bbuild|\bzip|\btickets?|\brevision|\bpid)[\s\d,]*(?:\band|\bor)?\s*$/i.test(before(h, 40))) plain.push(h);
  }
  if (grouped.length && plain.length) {
    const sep = (s: string) => s.replace(/\B(?=(\d{3})+$)/g, ",");
    const at = (h: Hit) => h.b.full.slice(h.start, h.end);
    out.push(finding(d, "number-grouping", "units", "suggestion", "Large numbers are written two ways", `“${at(grouped[0])}”, but “${at(plain[0])}”.`, plain, [{ label: `Add commas (${changes(plain.length)})`, edits: plain.map((h) => editOf(h, sep(at(h)))) }]));
  }
  const bare = [...matches(blocks, /(?<![\p{L}\p{N}.,_/)\]\uFFFC-])\.\d+(?![\p{L}\p{N}.])/gu)].map((x) => x.h);
  const zero = [...matches(blocks, /(?<![\p{L}\p{N}.,_/-])0\.\d+(?![\p{L}\p{N}.])/gu)];
  if (bare.length && zero.length) out.push(finding(d, "leading-zero", "units", "suggestion", "Some decimals lack the leading zero", `“${zero[0].m[0]}”, but “${bare[0].b.full.slice(bare[0].start, bare[0].end)}”.`, bare, [{ label: `Add the zero (${changes(bare.length)})`, edits: bare.map((h) => editOf(h, `0${h.b.full.slice(h.start, h.end)}`)) }]));
  if (opts.percent) {
    const p = percents(d);
    if (p.symbol.length && p.word.length)
      out.push(finding(d, "percent", "units", "suggestion", "“%” and “percent” are both used", `% ${times(p.symbol.length)}, in words ${times(p.word.length)}.`, (p.word.length <= p.symbol.length ? p.word : p.symbol).map((x) => x.h), [
        { label: `Use % (${changes(p.word.length)})`, edits: p.word.map((x) => editOf(x.h, x.to)) },
        { label: `Use “percent” (${changes(p.symbol.length)})`, edits: p.symbol.map((x) => editOf(x.h, x.to)) },
      ]));
  }
  const MONTH = "(?:January|February|March|April|May|June|July|August|September|October|November|December)";
  const dates: [string, RegExp][] = [
    ["2026-01-31", /(?<![\p{N}-])\d{4}-\d{2}-\d{2}(?![\p{N}-])/gu],
    ["31 January 2026", new RegExp(`(?<!\\p{N})\\d{1,2} ${MONTH} \\d{4}`, "gu")],
    ["January 31, 2026", new RegExp(`${MONTH} \\d{1,2}, \\d{4}`, "gu")],
    ["31/1/2026", /(?<![\p{N}/])\d{1,2}\/\d{1,2}\/\d{4}(?![\p{N}/])/gu],
  ];
  const used = dates.map(([name, re]) => ({ name, hits: [...matches(blocks.filter((b) => b.kind !== "cell"), re)].map((x) => x.h) })).filter((x) => x.hits.length);
  if (used.length > 1) {
    const rare = [...used].sort((a, b) => a.hits.length - b.hits.length)[0];
    const show = (h: Hit) => `“${h.b.full.slice(h.start, h.end)}”`;
    out.push(finding(d, "date-format", "units", "suggestion", "Dates are written in different ways", `${used.map((u) => show(u.hits[0])).join(", ")}.`, rare.hits));
  }
  return out;
}

// ------------------------------------------------------------------ headings

export type HeadingCase = "sentence" | "title" | null;

/** Sentence or title case, or null when the words don't tell. */
export function headingCase(text: string): HeadingCase {
  const ws = [...text.replace(/^[\d.]+\s+/, "").matchAll(/[\p{L}\uFFFC][\p{L}\p{N}'’-]*/gu)].slice(1).map((m) => m[0]);
  const telling = ws.filter((w) => !SMALL_WORDS.has(w.toLowerCase()) && !w.includes(BLANK) && !/\p{Lu}.*\p{Lu}/u.test(w) && w.length > 2);
  const caps = telling.filter((w) => /^\p{Lu}/u.test(w)).length;
  if (telling.length >= 2 && caps === telling.length) return "title";
  if (telling.length >= 1 && caps === 0) return "sentence";
  return null;
}

export function headings(d: DocModel, opts: { case: boolean } = { case: true }): CheckFinding[] {
  const out: CheckFinding[] = [];
  const list = d.sections.slice(1).filter((s) => s.heading);
  const whole = (b: Block): Hit => ({ b, start: 0, end: b.full.length });
  const named = list.filter((s) => s.title.trim() && s.heading!.full.length);
  const skips = list.filter((s, i) => i > 0 && s.level > list[i - 1].level + 1 && s.heading!.full.length);
  if (skips.length) {
    const s = skips[0];
    const prev = list[list.indexOf(s) - 1];
    out.push(finding(d, "heading-skip", "structure", "suggestion", skips.length === 1 ? `Heading level jumps from ${prev.level} to ${s.level}` : `Heading levels are skipped in ${skips.length} places`, `“${s.title}” (level ${s.level}) comes straight under “${prev.title}” (level ${prev.level}).`, skips.map((x) => whole(x.heading!))));
  }
  list.forEach((s, i) => {
    const prev = list[i - 1];
    if (!s.title.trim()) {
      const at = s.pos + 1;
      out.push(finding(d, `heading-blank:${i}`, "structure", "problem", "A heading has no text", "Write it or remove it.", [{ from: at, to: at, text: "", before: "", after: "", section: prev?.title ?? "" }]));
    }
  });
  const empty = named.filter((s) => {
    const next = list[list.indexOf(s) + 1];
    return !s.hasBody && !(next && next.level > s.level);
  });
  if (empty.length) out.push(finding(d, `heading-empty`, "structure", "note", empty.length === 1 ? `“${empty[0].title}” has no text yet` : `${empty.length} sections have no text yet`, "Write them, or remove the headings.", empty.map((s) => whole(s.heading!))));
  // The same title twice under one parent.
  const seen = new Map<string, typeof named>();
  const path: string[] = [];
  for (const s of list) {
    path.length = Math.max(0, s.level - 1);
    for (let i = 0; i < path.length; i++) path[i] ??= "";
    const key = `${path.join("\u0001")}\u0001${s.title.trim().toLowerCase()}`;
    path[s.level - 1] = `${s.title}#${s.pos}`;
    if (s.title.trim() && s.heading!.full.length) (seen.get(key) ?? seen.set(key, []).get(key)!).push(s);
  }
  for (const same of seen.values()) if (same.length > 1) out.push(finding(d, `heading-twice:${same[0].title}`, "structure", "suggestion", `Two sections are called “${same[0].title}”`, "Different titles help readers tell them apart, and links to a title reach only the first.", same.map((s) => whole(s.heading!))));
  if (opts.case)
    for (const level of new Set(named.map((s) => s.level))) {
      const cased = named.filter((s) => s.level === level).map((s) => ({ s, c: headingCase(s.heading!.text) }));
      const title = cased.filter((x) => x.c === "title");
      const sentence = cased.filter((x) => x.c === "sentence");
      if (!title.length || !sentence.length || title.length + sentence.length < 3) continue;
      const rare = title.length <= sentence.length ? title : sentence;
      out.push(finding(d, `heading-case:${level}`, "structure", "suggestion", "Headings mix sentence case and title case", `Most level ${level} headings are in ${rare === title ? "sentence case, like" : "Title Case, like"} “${(rare === title ? sentence : title)[0].s.title}”.`, rare.map((x) => whole(x.s.heading!))));
    }
  return out;
}

// ------------------------------------------------------------------ references and links

const slugs = (title: string) => {
  const t = title.toLowerCase().trim();
  return [
    t.replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-"), // GitHub
    t.replace(/[^\p{L}\p{N}\s_.-]/gu, "").replace(/\s+/g, "-").replace(/^[^\p{L}]+/u, ""), // Pandoc
  ];
};

const TARGET = { section: "sections", chapter: "sections", figure: "figures", table: "tables", equation: "equations", appendix: "appendices" } as const;

export function references(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  const blocks = prose(d);
  const heads = d.sections.slice(1);
  const numbered = heads.map((s) => s.title.match(/^(?:(?:section|chapter|part)\s+)?(\d+(?:\.\d+)*)[.):]?\s/i)?.[1]).filter((x): x is string => !!x);
  // Numbers a renderer would give unnumbered headings.
  const top = Math.min(...heads.map((s) => s.level), 9);
  const auto = new Set<string>();
  for (const base of heads.filter((s) => s.level === top).length === 1 ? [top, top + 1] : [top]) {
    const n: number[] = [];
    for (const s of heads) {
      const depth = s.level - base;
      if (depth < 0) continue;
      n.length = depth + 1;
      for (let i = 0; i <= depth; i++) n[i] ??= 0;
      n[depth]++;
      auto.add(n.join("."));
    }
  }
  const captions = (word: string) => {
    const set = new Set<string>();
    for (const b of d.blocks) {
      const m = b.full.match(new RegExp(`^\\s*(?:${word})\\s+(\\d+(?:[.-]\\d+)?)\\s*[:.|–—]`, "i"));
      if (m) set.add(m[1]);
    }
    return set;
  };
  const figures = captions("figure|fig\\.?");
  const tables = captions("table");
  const appendices = new Set(heads.map((s) => s.title.match(/^appendix\s+([A-Z]|\d+)\b/i)?.[1]?.toUpperCase()).filter(Boolean));
  const looseAppendix = heads.some((s) => /^appendi(?:x|ces)\b/i.test(s.title) && !/^appendix\s+(?:[A-Z]|\d+)\b/i.test(s.title));

  for (const { h, m } of matches(blocks, /(?<!\p{L})(Section|Chapter|Figure|Fig\.|Table|Equation|Eq\.|Appendix)[ \u00a0]\(?(\d+(?:\.\d+)*|[A-Z](?![\p{L}\p{N}]))\)?/giu)) {
    const word = m[1].toLowerCase();
    const kind = (word === "fig." ? "figure" : word === "eq." ? "equation" : word) as keyof typeof TARGET;
    const n = m[2];
    if (h.start === 0 && /^\s*[:.|–—]/.test(after(h, 3))) continue; // the caption itself
    if (h.b.kind === "heading" || /^[a-z]$/.test(n) || (kind !== "appendix" && /^[A-Z]$/.test(n))) continue;
    if (kind === "appendix" && !/^[A-Z\d]+$/.test(n)) continue;
    // Somebody else's section: "Section 7 of RFC 2119", "[12, Section 3]", "ISO 26262, Section 4".
    const s = sentences(h.b.text).find((x) => h.start >= x.start && h.start < x.end) ?? { start: 0, end: h.b.text.length };
    const sentence = h.b.text.slice(s.start, s.end);
    if (/^[,\s]*(?:of|in|from)\s+(?!this\b)/i.test(after(h, 14)) || /\b(?:RFC|ISO|IEC|IEEE|ANSI|DIN|ASTM|Act|Regulation|Directive|Code|Standard|et al|U\.S\.C|contract|agreement|manual|handbook|datasheet|specification)\b/.test(sentence)) continue;
    const quoteText = h.b.full.slice(Math.max(0, h.start - 60), h.end + 60);
    if (d.citations.some((c) => c.pos >= h.b.map[0] && c.pos <= h.b.map[h.b.map.length - 1] && Math.abs(c.pos - h.b.map[h.start]) < 60) || /\[@/.test(quoteText)) continue;
    let missing = false;
    let have = "";
    const first = Number(n.split(".")[0]);
    if (kind === "section" || kind === "chapter") {
      if (numbered.length) missing = !numbered.includes(n);
      else missing = !auto.has(n);
      const tops = heads.filter((x) => x.level === top).length === 1 && heads.length > 1 ? heads.filter((x) => x.level === top + 1).length : heads.filter((x) => x.level === top).length;
      have = numbered.length ? `The numbered sections go up to ${numbered[numbered.length - 1]}.` : `The document has ${tops} main section${tops === 1 ? "" : "s"}.`;
    } else if (kind === "figure") {
      missing = figures.size ? !figures.has(n) && !(figures.size < d.counts.images && first <= d.counts.images) : first > d.counts.images;
      have = figures.size ? `The captions found: ${[...figures].join(", ")}.` : `The document has ${d.counts.images || "no"} figure${d.counts.images === 1 ? "" : "s"}.`;
    } else if (kind === "table") {
      missing = tables.size ? !tables.has(n) && !(tables.size < d.counts.tables && first <= d.counts.tables) : first > d.counts.tables;
      have = `The document has ${d.counts.tables || "no"} table${d.counts.tables === 1 ? "" : "s"}.`;
    } else if (kind === "equation") {
      missing = first > d.counts.equations;
      have = `The document has ${d.counts.equations || "no"} display equation${d.counts.equations === 1 ? "" : "s"}.`;
    } else if (!looseAppendix) {
      missing = !appendices.has(n);
      have = appendices.size ? `The appendices: ${[...appendices].join(", ")}.` : "The document has no appendix.";
    }
    if (missing) out.push(finding(d, `reference:${kind}:${n}`, "references", "problem", `There's no ${kind === "section" || kind === "chapter" ? kind : kind[0].toUpperCase() + kind.slice(1)} ${n}`, have, [h]));
  }
  // Cross-references by label.
  for (const c of d.citations) {
    if (!/^(?:fig|tbl|eq|sec|lst):/.test(c.key) || d.labels.has(c.key)) continue;
    out.push(finding(d, `label:${c.key}`, "references", "problem", `Nothing is labelled “${c.key}”`, `Add {#${c.key}} to what it should point to, or correct the reference.`, [{ from: c.pos, to: c.pos + 1, text: BLANK, before: "", after: "", section: d.sections[c.section]?.title ?? "" }]));
  }
  // Links within the document.
  const targets = new Set<string>([...d.labels].map((l) => l.toLowerCase()));
  const count = new Map<string, number>();
  for (const s of heads)
    for (const slug of slugs(s.title)) {
      const n = count.get(slug) ?? 0;
      targets.add(slug);
      if (n) targets.add(`${slug}-${n}`);
      count.set(slug, n + 1);
    }
  for (const b of d.blocks)
    for (const l of b.links) {
      if (!l.href.startsWith("#") || l.href.length < 2 || l.end <= l.start) continue;
      let t = l.href.slice(1);
      try {
        t = decodeURIComponent(t);
      } catch {
        /* as written */
      }
      if (!targets.has(t.toLowerCase())) out.push(finding(d, `link:${t}`, "references", "problem", "This link leads nowhere", `No heading matches “#${t}”.`, [{ b, start: l.start, end: l.end }]));
    }
  return merge(out);
}

/** The same finding at several places becomes one with several places. */
function merge(list: CheckFinding[]): CheckFinding[] {
  const by = new Map<string, CheckFinding>();
  for (const f of list) {
    const had = by.get(f.key);
    if (had) had.places.push(...f.places);
    else by.set(f.key, f);
  }
  return [...by.values()];
}

// ------------------------------------------------------------------ slips

const DOUBLES = new Set("that had very really so no bye far ha now there blah many much long never too again is was who her".split(" "));

export function repeated(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  for (const b of prose(d)) {
    if (b.kind === "heading" || b.kind === "cell") continue;
    const ws = wordsOf(b);
    for (let i = 0; i + 1 < ws.length; i++) {
      const [x, y] = [ws[i], ws[i + 1]];
      if (x.lower !== y.lower || !/^[ \u00a0\n]+$/.test(b.text.slice(x.end, y.start))) continue;
      // "Review **Review**", "New York New York", and pairs that are good English.
      if (DOUBLES.has(x.lower) || (x.w !== y.w && !x.first) || (/^\p{Lu}/u.test(y.w)) || b.marks[x.start] !== b.marks[y.start] || (x.w.length === 1 && x.lower !== "a")) continue;
      const cut: Hit = { b, start: x.end, end: y.end };
      out.push(finding(d, `repeated:${x.lower}`, "leftovers", "problem", `“${x.w} ${y.w}”: a repeated word`, "", [{ b, start: x.start, end: y.end }], [{ label: "Remove one", edits: [editOf(cut, "")] }]));
    }
  }
  return mergeFixes(out);
}

/** Merge same-key findings, joining their first fixes. */
function mergeFixes(list: CheckFinding[]): CheckFinding[] {
  const by = new Map<string, CheckFinding>();
  for (const f of list) {
    const had = by.get(f.key);
    if (!had) by.set(f.key, f);
    else {
      had.places.push(...f.places);
      had.fixes[0]?.edits.push(...(f.fixes[0]?.edits ?? []));
    }
  }
  return [...by.values()];
}

export function placeholders(d: DocModel): CheckFinding[] {
  const hits: Hit[] = [];
  const re = /(?<![\p{L}\p{N}_-])(?:TODO|TBD|TBC|FIXME|XXX+|TK)(?![\p{L}\p{N}_-])|\?\?\?+|\blorem ipsum\b|\[(?:insert|add|your|placeholder|to be)\b[^\]\n]{0,60}\]|<(?:insert|placeholder|your)\b[^>\n]{0,40}>/giu;
  for (const { h, m } of matches(prose(d), re)) {
    if (/^[a-z]+$/.test(m[0]) || /^(?:Todo|Tk|Xxx+)$/.test(m[0])) continue;
    // Writing about TODOs isn't leaving one.
    if (/^(?:TODO|FIXME|TBD|TBC)$/.test(m[0]) && (/^s?\s+(?:comments?|lists?|items?|markers?|notes?|tags?|entries|apps?)\b/i.test(after(h, 14)) || /\b(?:a|an|every|each|any|no|like|as)\s$/i.test(before(h, 8)))) continue;
    // A hidden link target or a checkbox.
    if (h.b.links.some((l) => l.start <= h.start && l.end >= h.end)) continue;
    hits.push(h);
  }
  return hits.length ? [finding(d, "placeholder", "leftovers", "problem", hits.length === 1 ? "A placeholder is still in the text" : `${hits.length} placeholders are still in the text`, "", hits)] : [];
}

// ------------------------------------------------------------------ requirements

export function requirements(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  const vague: Hit[] = [];
  const several: Hit[] = [];
  const mayNot: Hit[] = [];
  const by = { shallUpper: [] as Hit[], shallLower: [] as Hit[], must: [] as Hit[] };
  for (const b of prose(d)) {
    if (b.kind === "heading") continue;
    for (const s of sentences(b.text)) {
      const text = b.text.slice(s.start, s.end);
      const modals = [...text.matchAll(/\b(shall|must|should|may|will)\b/gi)];
      // A sentence that defines the keywords ("SHALL, SHOULD and MAY are to be read as in RFC 2119").
      if (new Set(modals.map((m) => m[1].toLowerCase())).size >= 3 || /\b(?:key ?words?|RFC 2119|denotes?|indicates?)\b/i.test(text)) continue;
      const hit = (m: RegExpMatchArray, len = m[0].length): Hit => ({ b, start: s.start + m.index!, end: s.start + m.index! + len });
      const binding = modals.filter((m) => /^(?:shall|must)$/i.test(m[1]));
      for (const m of binding) (/^must$/i.test(m[1]) ? by.must : m[1] === "SHALL" ? by.shallUpper : by.shallLower).push(hit(m));
      if (binding.length)
        for (const v of VAGUE) for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}-])${escapeRe(v)}(?![\\p{L}\\p{N}-])`, "giu"))) {
          // Measured after all: "fast (under 5 ms)", or "efficient" beside a number.
          if (/^[^.;]{0,30}\d/.test(text.slice(m.index + v.length)) && v !== "and/or" && v !== "etc") continue;
          const h = hit(m);
          if (!vague.some((x) => x.b === b && x.start < h.end && h.start < x.end)) vague.push(h);
        }
      if (binding.filter((m) => /^shall$/i.test(m[1])).length > 1) several.push({ b, start: s.start, end: s.end });
      for (const m of text.matchAll(/\bmay not\b/gi)) mayNot.push(hit(m));
    }
  }
  if (vague.length) out.push(finding(d, "vague", "requirements", "suggestion", vague.length === 1 ? "A requirement that can't be tested" : `${vague.length} requirements that can't be tested`, "Say how much, how fast or under what conditions, so someone can check it.", vague));
  if (several.length) out.push(finding(d, "several-shalls", "requirements", "note", "More than one “shall” in a sentence", "Requirements are easier to trace and verify one at a time.", several));
  if (mayNot.length) out.push(finding(d, "may-not", "requirements", "suggestion", "“May not” can be read two ways", "Write “shall not” for a prohibition, or “might not” for a possibility.", mayNot));
  if (by.shallUpper.length && by.shallLower.length) {
    const up = by.shallLower.map((h) => editOf(h, "SHALL"));
    const low = by.shallUpper.map((h) => editOf(h, "shall"));
    out.push(finding(d, "shall-case", "requirements", "suggestion", "“SHALL” and “shall” are both used", "Readers may take only the capitals as binding.", up.length <= low.length ? by.shallLower : by.shallUpper, [
      { label: `Use “SHALL” (${changes(up.length)})`, edits: up },
      { label: `Use “shall” (${changes(low.length)})`, edits: low },
    ]));
  }
  const shalls = by.shallUpper.length + by.shallLower.length;
  if (shalls >= 2 && by.must.length) out.push(finding(d, "shall-must", "requirements", "note", "Both “shall” and “must” state requirements", `“shall” ${times(shalls)}, “must” ${times(by.must.length)}. If they mean the same, use one.`, by.must));
  return out;
}

// ------------------------------------------------------------------ long passages

export const LONG_SENTENCE = 45;
export const LONG_PARAGRAPH = 220;

export function longPassages(d: DocModel): CheckFinding[] {
  const out: CheckFinding[] = [];
  const long: Hit[] = [];
  const paras: Hit[] = [];
  const count = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
  for (const b of d.blocks) {
    if (b.kind !== "paragraph" && b.kind !== "list") continue;
    if (count(b.text) > LONG_PARAGRAPH) paras.push({ b, start: 0, end: Math.min(60, b.full.length) });
    // A semicolon separates the items of a list in a sentence.
    for (const s of sentences(b.text)) if (Math.max(...b.text.slice(s.start, s.end).split(/;/).map(count)) > LONG_SENTENCE) long.push({ b, ...s });
  }
  if (long.length) out.push(finding(d, "long-sentences", "readability", "note", long.length === 1 ? "A long sentence" : `${long.length} long sentences`, `Over ${LONG_SENTENCE} words. Consider splitting.`, long));
  if (paras.length) out.push(finding(d, "long-paragraphs", "readability", "note", paras.length === 1 ? "A long paragraph" : `${paras.length} long paragraphs`, `Over ${LONG_PARAGRAPH} words. Consider splitting.`, paras));
  return out;
}
