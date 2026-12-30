// Checks against the author's own style guide, plus what code can read off a sample.
import { times } from "../../../shared/counts";
import type { CheckFinding, Mechanics, StyleGuide } from "../../../shared/checks";
import { prose, wordsOf, type DocModel } from "./model";
import { changes, editOf, escapeRe, finding, headingCase, matchCase, percents, quantities, spellingHits, type Hit } from "./rules";

const CONTRACTION = /(?<!\p{L})(?:(?:is|are|was|were|do|does|did|has|have|had|could|would|should|must|might|need)n['’]t|can['’]t|won['’]t|(?:I|you|we|they|he|she|it|that|there|who|what)['’](?:ll|re|ve|d|m)|(?:it|that|there|here|what|who|let)['’]s)(?!\p{L})/giu;

const OPENING = /^(?:(?:however|therefore|then|first|second|finally|also|instead|here|today|now|thus|still|next)$|(?:when|if|after|before|while|once|unless|until|although|though|because|since|as|in|on|at|for|with|to|by|from|during)\b)/i;

/** Lists of three or more short items, by whether a comma comes before the last "and" or "or". */
export function serialCommas(d: DocModel) {
  const item = "[^,;:.!?()\\n\\uFFFC]{1,40}";
  const re = new RegExp(`(?<![^\\s(])((?:${item}, ){2,}?)(${item}?)(,?) (and|or) (?=[\\p{L}\\p{N}])`, "gu");
  const withComma: Hit[] = [];
  const without: Hit[] = [];
  const short = (s: string, n = 3) => s.trim().split(/\s+/).length <= n;
  // An item with a verb or a connector is a clause, not a list item.
  const clause = /\b(?:is|are|was|were|be|has|have|had|can|will|which|that|who|when|if|because|so|but|then|it|they|we|you|I)\b/i;
  for (const b of prose(d)) {
    if (b.kind === "heading") continue;
    for (const m of b.text.matchAll(re)) {
      // "A, B, and C": the regex may take "B, " as an item and leave the last slot empty.
      const items = m[1].split(", ").filter(Boolean);
      const last = m[2].trim();
      const all = last ? [...items, last] : items;
      const at = m.index + m[0].length - m[4].length - 2 - (m[3] ? 1 : 0);
      if (all.slice(1).some((x) => !short(x) || clause.test(x)) || all.length < 2 || /\b(?:and|or)\b/.test(all.slice(1).join(" "))) continue;
      if (m[3]) {
        withComma.push({ b, start: at, end: at + 1 });
      } else if (all.length >= 3 && last) without.push({ b, start: at - 1, end: at });
    }
    // Two items, then ", and": "red, green, and blue". An opening like "When it rains," isn't an item.
    for (const m of b.text.matchAll(new RegExp(`(?<=^|[.:;(\\n]\\s*)(${item.replace("{1,40}", "{1,80}")}), (${item}), (and|or) (?=[\\p{L}\\p{N}])`, "gu"))) {
      const at = m.index + m[1].length + 2 + m[2].length;
      if (!short(m[2]) || clause.test(m[2]) || OPENING.test(m[1].trim()) || withComma.some((h) => h.b === b && h.start === at)) continue;
      withComma.push({ b, start: at, end: at + 1 });
    }
  }
  return { withComma, without };
}

const show = (h: Hit) => h.b.full.slice(h.start, h.end);

export function styleChecks(d: DocModel, g: StyleGuide): CheckFinding[] {
  const out: CheckFinding[] = [];
  const m = g.mechanics;
  const blocks = prose(d);
  const say = (key: string, title: string, detail: string, hits: Hit[], fix?: { label: string; to: (h: Hit, i: number) => string }) => {
    if (hits.length) out.push(finding(d, `style:${key}`, "style", "suggestion", title, detail, hits, fix ? [{ label: `${fix.label} (${changes(hits.length)})`, edits: hits.map((h, i) => editOf(h, fix.to(h, i))) }] : []));
  };

  for (const t of g.terms)
    for (const not of t.not) {
      const hits: Hit[] = [];
      const sameWord = not.toLowerCase() === t.use.toLowerCase();
      const tail = /[\p{L}\p{N}]$/u.test(not) ? "(s?)" : "()";
      const re = new RegExp(`(?<![\\p{L}\\p{N}-])${escapeRe(not.trim()).replace(/\s+/g, "[ \\u00a0]")}${tail}(?![\\p{L}\\p{N}]|-\\p{L})`, sameWord ? "gu" : "giu");
      const preferred = sameWord ? [] : blocks.flatMap((b) => [...b.text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(t.use.trim())}(?![\\p{L}\\p{N}])`, "giu"))].map((x) => ({ b, start: x.index, end: x.index + x[0].length })));
      for (const b of blocks)
        for (const x of b.text.matchAll(re)) {
          const h = { b, start: x.index, end: x.index + x[0].length };
          // "log in" inside "log in to", when the longer form is the preferred one.
          if (preferred.some((p) => p.b === b && p.start <= h.start && p.end >= h.end)) continue;
          hits.push(h);
        }
      say(`term:${not.toLowerCase()}>${t.use}`, `Write “${t.use}”, not “${not}”`, t.note, hits, {
        label: `Use “${t.use}”`,
        to: (h) => {
          const was = show(h);
          const plural = was.length > not.trim().length && /s$/i.test(was) && !/s$/i.test(t.use) ? "s" : "";
          return sameWord ? t.use + plural : matchCase(t.use, was.length <= 6 && was === was.toUpperCase() ? was.toLowerCase() : was) + plural;
        },
      });
    }

  if (m.spelling) {
    const s = spellingHits(d);
    const wrong = m.spelling === "us" ? [...s.uk, ...s.ise] : m.spelling === "uk" ? [...s.us, ...s.ize] : [...s.us, ...s.ise];
    const name = m.spelling === "us" ? "American" : "British";
    say("spelling", `Not ${name} spelling${m.spelling === "oxford" ? " with -ize" : ""}`, [...new Set(wrong.map((x) => show(x.h)))].slice(0, 4).map((w) => `“${w}”`).join(", "), wrong.map((x) => x.h), { label: "Correct", to: (_h, i) => wrong[i].to });
  }
  if (m.serialComma) {
    const s = serialCommas(d);
    if (m.serialComma === "always") say("serial-comma", "The serial comma is missing", "Your style puts a comma before the last “and” or “or” in a list.", s.without, { label: "Add it", to: (h) => `${show(h)},` });
    else say("serial-comma", "A serial comma", "Your style has no comma before the last “and” or “or” in a list.", s.withComma, { label: "Remove it", to: () => "" });
  }
  if (m.headings) {
    const hits = blocks.filter((b) => b.kind === "heading" && headingCase(b.text) === (m.headings === "sentence" ? "title" : "sentence")).map((b) => ({ b, start: 0, end: b.full.length }));
    say("headings", m.headings === "sentence" ? "Headings should be in sentence case" : "Headings should be in title case", "", hits);
  }
  if (m.contractions === "avoid") say("contractions", "Contractions", "Your style writes them out.", blocks.flatMap((b) => [...b.text.matchAll(CONTRACTION)].map((x) => ({ b, start: x.index, end: x.index + x[0].length }))));
  if (m.person === "impersonal")
    say("person", "First person", "Your style is impersonal.", blocks.flatMap((b) => wordsOf(b).filter((w) => /^(?:i|we|our|ours|us|my|mine)$/.test(w.lower) && w.w !== "US" && w.w !== "MY").map((w) => ({ b, start: w.start, end: w.end }))));
  if (m.unitSpace) {
    const qs = quantities(d).filter((q) => q.symbol.length > 1 && !q.symbol.startsWith("°") && !/^\p{Ll}{3,}$/u.test(q.symbol) && (m.unitSpace === "space" ? !q.gap : !!q.gap));
    say("unit-space", m.unitSpace === "space" ? "A space is missing before the unit" : "No space before the unit", qs[0] ? `“${show(qs[0].h)}”` : "", qs.map((q) => q.h), { label: m.unitSpace === "space" ? "Add it" : "Remove it", to: (_h, i) => (m.unitSpace === "space" ? `${qs[i].number}\u00a0${qs[i].symbol}` : `${qs[i].number}${qs[i].symbol}`) });
  }
  if (m.percent) {
    const p = percents(d);
    const wrong = m.percent === "symbol" ? p.word : p.symbol;
    say("percent", m.percent === "symbol" ? "Write %, not “percent”" : "Write “percent”, not %", "", wrong.map((x) => x.h), { label: m.percent === "symbol" ? "Use %" : "Use “percent”", to: (_h, i) => wrong[i].to });
  }
  if (m.units) {
    const wrong = quantities(d).filter((q) => q.unit.system && q.unit.system !== m.units && !/[(/]\s*(?:about |approximately |~)?$/.test(q.h.b.text.slice(Math.max(0, q.h.start - 16), q.h.start)));
    say("units", `Not ${m.units} units`, "", wrong.map((q) => q.h));
  }
  return out;
}

/** What a sample document's own habits say about style, read off by code. */
export function readMechanics(d: DocModel): { key: keyof Mechanics; value: string; why: string }[] {
  const out: { key: keyof Mechanics; value: string; why: string }[] = [];
  const clear = (a: number, b: number, min = 3) => a >= min && a >= b * 9;
  const s = spellingHits(d);
  const words = (l: { h: Hit }[]) => [...new Set(l.map((x) => show(x.h).toLowerCase()))].slice(0, 3).map((w) => `“${w}”`).join(", ");
  const uk = s.uk.length + s.ise.length;
  if (clear(uk, s.us.length + (s.ise.length ? s.ize.length : 0), 2)) out.push({ key: "spelling", value: s.ize.length && !s.ise.length ? "oxford" : "uk", why: words([...s.uk, ...s.ise]) });
  else if (clear(s.us.length, uk, 2)) out.push({ key: "spelling", value: "us", why: words(s.us) });
  const c = serialCommas(d);
  if (clear(c.withComma.length, c.without.length)) out.push({ key: "serialComma", value: "always", why: `used ${times(c.withComma.length)}` });
  else if (clear(c.without.length, c.withComma.length)) out.push({ key: "serialComma", value: "never", why: `left out ${times(c.without.length)}` });
  const cases = d.blocks.filter((b) => b.kind === "heading").map((b) => headingCase(b.text));
  const n = (x: string) => cases.filter((y) => y === x).length;
  if (clear(n("sentence"), n("title"))) out.push({ key: "headings", value: "sentence", why: `${n("sentence")} headings` });
  else if (clear(n("title"), n("sentence"))) out.push({ key: "headings", value: "title", why: `${n("title")} headings` });
  const qs = quantities(d).filter((q) => q.symbol.length > 1 && !q.symbol.startsWith("°") && !/^\p{Ll}{3,}$/u.test(q.symbol));
  const gaps = qs.filter((q) => q.gap).length;
  if (clear(gaps, qs.length - gaps)) out.push({ key: "unitSpace", value: "space", why: `“${show(qs.find((q) => q.gap)!.h)}”` });
  else if (clear(qs.length - gaps, gaps)) out.push({ key: "unitSpace", value: "none", why: `“${show(qs.find((q) => !q.gap)!.h)}”` });
  const p = percents(d);
  if (clear(p.symbol.length, p.word.length)) out.push({ key: "percent", value: "symbol", why: `“${show(p.symbol[0].h)}”` });
  else if (clear(p.word.length, p.symbol.length)) out.push({ key: "percent", value: "word", why: `“${show(p.word[0].h)}”` });
  return out;
}
