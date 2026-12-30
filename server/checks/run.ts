// The whole-document AI checks. No prompt ever holds everything: each part of the
// document is read once into short records, code picks the records worth comparing,
// and the model judges those few side by side.
import {
  CompareSchema,
  ConfirmSchema,
  ExtractSchema,
  FollowSchema,
  LearnStyleSchema,
  SameTermsSchema,
  type AiCheckResult,
  type AiFinding,
  type CheckSection,
  type LearnedStyle,
} from "../../shared/checks.js";
import { counted } from "../../shared/counts.js";
import type { WritingMode } from "../../shared/schemas.js";
import type { Backend, Effort } from "../backends/types.js";
import * as P from "../prompts/checks.js";
import { currentActivity } from "../trace.js";
import { around, distinctNames, relatedGroups, relatedPassages, sentenceWith, showPart, split, stems, verbatim, type Statement } from "./text.js";

interface Budget {
  part: number; // characters read at a time
  parts: number;
  facts: number; // records per part
  groups: number;
  groupSize: number;
  perCall: number; // groups or pairs judged in one call
  whole: number; // characters up to which the whole document is shown for promises
  terms: number;
  parallel: number;
}
const LOCAL: Budget = { part: 2200, parts: 80, facts: 14, groups: 40, groupSize: 2, perCall: 3, whole: 9000, terms: 24, parallel: 1 };
const CLOUD: Budget = { part: 14_000, parts: 40, facts: 25, groups: 60, groupSize: 6, perCall: 12, whole: 60_000, terms: 50, parallel: 3 };
const budgetFor = (b: Backend) => (b.config.kind === "ollama" || b.config.kind === "openai" ? LOCAL : CLOUD);

/** Run jobs a few at a time; a failed one is counted, not fatal, unless all fail. */
async function each<T, R>(items: T[], parallel: number, signal: AbortSignal | undefined, fn: (x: T, i: number) => Promise<R>) {
  const results: (R | null)[] = items.map(() => null);
  let next = 0;
  let failed = 0;
  let error: unknown;
  await Promise.all(
    Array.from({ length: Math.min(parallel, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        signal?.throwIfAborted();
        try {
          results[i] = await fn(items[i], i);
        } catch (err) {
          if (signal?.aborted) throw err;
          failed++;
          error = err;
        }
      }
    }),
  );
  if (items.length && failed === items.length) throw error;
  return { results: results.filter((r): r is R => r !== null), failed };
}

const batches = <T>(list: T[], n: number) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

export async function checkDocument(backend: Backend, sections: CheckSection[], mode: WritingMode, onStatus: (s: string) => void, signal?: AbortSignal): Promise<AiCheckResult> {
  const budget = budgetFor(backend);
  const ask = <T>(name: string, prompt: string, schema: Parameters<typeof backend.generateJson<T>>[0]["schema"], effort: Effort = "low") => backend.generateJson<T>({ system: P.CHECK_SYSTEM, prompt, schema, name, web: false, effort, signal }).then((r) => r.data);
  const text = sections.map((s) => s.text).join("\n");
  const allParts = split(sections, budget.part);
  const parts = allParts.slice(0, budget.parts);

  // 1. Read each part once.
  let read = 0;
  let dropped = 0;
  onStatus(parts.length > 1 ? `Reading part 1 of ${parts.length}…` : "Reading the document…");
  const extracted = await each(parts, budget.parallel, signal, async (part) => {
    const data = await ask("check_extract", P.extractPrompt(showPart(part, sections), mode, budget.facts), ExtractSchema);
    if (++read < parts.length) onStatus(`Reading part ${read + 1} of ${parts.length}…`);
    const facts: Statement[] = [];
    for (const f of data.facts.slice(0, budget.facts * 2)) {
      let hit: Statement | null = null;
      for (const p of part) {
        const quote = verbatim(p.text, f.quote);
        if (quote) {
          hit = { type: f.type, about: f.about, quote, section: p.section };
          break;
        }
      }
      if (hit) facts.push(hit);
      else dropped++;
    }
    return { facts, terms: data.terms };
  });
  const facts = extracted.results.flatMap((r) => r.facts).filter((f, i, all) => all.findIndex((g) => g.quote === f.quote && g.type === f.type) === i);

  // 2. The three judgements don't depend on each other.
  onStatus("Comparing what the sections say…");
  let failed = 0;
  const guard = async <T>(p: Promise<T>, empty: T): Promise<T> => {
    try {
      return await p;
    } catch (err) {
      if (signal?.aborted) throw err;
      failed++;
      return empty;
    }
  };
  const contradictions = async (): Promise<AiFinding[]> => {
    const items = facts.filter((f) => f.type !== "promise");
    const groups = relatedGroups(items, budget.groups, budget.groupSize);
    const numbered = groups.map((g) => g.map((i) => ({ n: i + 1, section: sections[items[i].section].title, quote: items[i].quote })));
    const found = await each(batches(numbered, budget.perCall), budget.parallel, signal, (b) => ask("check_compare", P.comparePrompt(b), CompareSchema, "medium"));
    failed += found.failed;
    const seen = new Set<string>();
    const pairs: { a: Statement; b: Statement; why: string }[] = [];
    for (const c of found.results.flatMap((r) => r.conflicts)) {
      const [i, j] = [c.a - 1, c.b - 1].sort((x, y) => x - y);
      // Only pairs that were shown side by side; numbers can't be invented.
      if (i === j || seen.has(`${i}:${j}`) || !groups.some((g) => g.includes(i) && g.includes(j))) continue;
      seen.add(`${i}:${j}`);
      pairs.push({ a: items[i], b: items[j], why: c.why });
    }
    if (!pairs.length) return [];
    onStatus(`Double-checking ${counted(pairs.length, "possible contradiction")}…`);
    const side = (s: Statement) => ({ section: sections[s.section].title, quote: s.quote, around: around(sections[s.section].text, s.quote) });
    const candidates = pairs.slice(0, 40).map((p, i) => ({ n: i + 1, a: side(p.a), b: side(p.b), why: p.why }));
    const sure = await each(batches(candidates, budget.perCall), budget.parallel, signal, (b) => ask("check_confirm", P.confirmPrompt(b, budget === LOCAL ? "narrow" : "open"), ConfirmSchema, "medium").then((r) => r.verdicts.filter((v) => b.some((c) => c.n === v.n))));
    failed += sure.failed;
    const kept = new Map<number, string>();
    for (const v of sure.results.flat()) if (v.contradiction) kept.set(v.n, v.explanation);
    return [...kept].map(([n, why]) => {
      const p = pairs[n - 1];
      return { kind: "contradiction" as const, explanation: why || p.why, quotes: [p.a, p.b].map((s) => ({ section: s.section, text: s.quote })) };
    });
  };

  const follow = async (): Promise<AiFinding[]> => {
    if (mode === "creative") return [];
    const items = [...facts.filter((f) => f.type === "promise").slice(0, 12), ...facts.filter((f) => f.type === "conclusion").slice(-6)];
    if (!items.length) return [];
    const whole = text.length <= budget.whole ? sections.map((s) => `${s.title ? `## ${s.title}\n` : ""}${s.text}`).join("\n\n") : "";
    const list: P.FollowItem[] = items.map((f, i) => ({ n: i + 1, kind: f.type as "promise" | "conclusion", section: sections[f.section].title, quote: f.quote, excerpts: whole ? [] : relatedPassages(sections, f, 4, budget === LOCAL ? 900 : 2500) }));
    const outline = sections.map((s) => s.title).filter(Boolean);
    const r = await each(batches(list, budget === LOCAL ? 3 : 18), budget.parallel, signal, (b) => ask("check_follow", P.followPrompt(b, outline, whole), FollowSchema, "medium").then((x) => x.verdicts.filter((v) => b.some((c) => c.n === v.n))));
    failed += r.failed;
    const bad = new Map(r.results.flat().filter((v) => !v.ok).map((v) => [v.n, v.explanation || v.reasoning]));
    return [...bad].map(([n, why]) => ({ kind: items[n - 1].type as "promise" | "conclusion", explanation: why, quotes: [{ section: items[n - 1].section, text: items[n - 1].quote }] }));
  };

  const terms = async (): Promise<AiFinding[]> => {
    if (mode === "creative") return [];
    const count = new Map<string, { name: string; n: number }>();
    for (const raw of extracted.results.flatMap((r) => r.terms)) {
      const name = raw.trim().replace(/^["“]|["”]$/g, "");
      if (name.length < 3 || name.split(/\s+/).length > 5 || !stems(name).length) continue;
      const n = text.toLowerCase().split(name.toLowerCase()).length - 1;
      if (n && !count.has(name.toLowerCase())) count.set(name.toLowerCase(), { name, n });
    }
    const names = [...count.values()].sort((a, b) => b.n - a.n).slice(0, budget.terms).flatMap((t) => {
      const example = sentenceWith(text, t.name);
      return example ? [{ name: t.name, example }] : [];
    });
    if (names.length < 2) return [];
    const { groups } = await ask("check_terms", P.sameTermsPrompt(names), SameTermsSchema, "medium");
    const out: AiFinding[] = [];
    for (const g of groups) {
      const real = [...new Set(g.names.map((n) => names.find((x) => x.name.toLowerCase() === n.trim().toLowerCase())).filter((x) => !!x))];
      const distinct = real.filter((x, i) => real.slice(0, i).every((y) => distinctNames(x.name, y.name, text)));
      if (distinct.length < 2) continue;
      out.push({
        kind: "terms",
        explanation: g.why,
        names: distinct.map((x) => x.name),
        quotes: distinct.map((x) => ({ section: Math.max(0, sections.findIndex((s) => s.text.includes(x.example))), text: x.example })).filter((q, i, all) => all.findIndex((r) => r.text === q.text) === i),
      });
    }
    return out;
  };

  const steps = [() => guard(contradictions(), []), () => guard(follow(), []), () => guard(terms(), [])];
  // One at a time for a local model; side by side otherwise.
  const found: AiFinding[] = [];
  if (budget.parallel === 1) for (const s of steps) found.push(...(await s()));
  else found.push(...(await Promise.all(steps.map((s) => s()))).flat());
  return { findings: found, author: currentActivity()?.author, skipped: allParts.length - parts.length + extracted.failed + failed, parts: allParts.length, dropped };
}

export async function learnStyle(backend: Backend, sections: CheckSection[], signal?: AbortSignal): Promise<LearnedStyle> {
  const limit = budgetFor(backend) === LOCAL ? 8000 : 40_000;
  const text = sections.map((s) => `${s.title ? `## ${s.title}\n` : ""}${s.text}`).join("\n\n");
  const { data } = await backend.generateJson({ system: P.CHECK_SYSTEM, prompt: P.learnStylePrompt(text.slice(0, limit)), schema: LearnStyleSchema, name: "style_learn", web: false, effort: "medium", signal });
  const has = (s: string) => !!s.trim() && text.toLowerCase().includes(s.trim().toLowerCase());
  return {
    rules: data.rules.flatMap((r) => {
      const example = verbatim(text, r.example);
      return r.rule.trim() && example ? [{ rule: r.rule.trim().slice(0, 300), example: example.slice(0, 200) }] : [];
    }).slice(0, 8),
    // The preferred form must be in the text, and the one to avoid must not.
    terms: data.terms.filter((t) => has(t.use) && t.not.trim() && !has(t.not) && t.use.length <= 80 && t.not.length <= 80).slice(0, 10),
    glossary: data.glossary.filter((g) => has(g.term) && g.term.length <= 80 && (g.expansion || g.definition)).map((g) => ({ term: g.term.trim(), expansion: has(g.expansion) ? g.expansion.slice(0, 160) : "", definition: g.definition.slice(0, 600) })).slice(0, 12),
  };
}
