import { activityOf } from "../../shared/curriculum";
import type { Step } from "./course";

export type Relation = {
  from: string;
  to: string;
  label: "Requires" | "Mentions" | "Shares term";
  evidence: Step;
};
export type Hit = {
  step: Step;
  relation: "Defines" | "Requires" | "Uses";
  type: string;
  snippet: string;
  early: boolean;
};

export function subtree(steps: Step[], parent: Step) {
  const at = steps.indexOf(parent);
  if (at < 0) return [];
  let end = at + 1;
  while (end < steps.length && steps[end].chapter.id === parent.chapter.id && steps[end].depth > parent.depth) end++;
  return steps.slice(at, end);
}

export const normalizeTerm = (s: string) => s.toLowerCase().trim().replace(/\s+/g, " ");
const withoutCode = (s: string) => s.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1.*$/gm, "");
const words = (s: string) => normalizeTerm(s).match(/[\p{L}\d-]+/gu) ?? [];
// Only pluralize the last word of a known term. Never match substrings such as key in monkey.
function forms(term: string) {
  const plural = /[^aeiou]y$/.test(term) ? term.slice(0, -1) + "ies" : /(?:ch|sh|x|z)$/.test(term) ? term + "es" : term + "s";
  return /s$/.test(term) ? [term] : [term, plural];
}

export function buildAtlas(steps: Step[], library = false, vocabulary: string[] = []) {
  const definitions = new Map<string, Map<Step, string>>();
  const terms = new Set<string>();
  const families = new Map<string, Set<string>>();
  const links = new Map<string, Relation>();
  const hits = new Map<string, Hit[]>();
  function connect(r: Relation) {
    if (r.from === r.to) return;
    const key = JSON.stringify([r.from, r.to, r.label]);
    if (!links.has(key)) links.set(key, r);
  }
  function define(term: string, step: Step, meaning: string) {
    terms.add(term);
    const sources = definitions.get(term) ?? new Map<Step, string>();
    sources.set(step, meaning);
    definitions.set(term, sources);
  }
  const passages = steps.map((step) => {
    const raw = withoutCode(step.text);
    const text = raw.replace(/\*\*/g, "");
    for (const [term, meaning] of step.defines) define(term, step, meaning);
    if (step.stage === "Teaching") {
      for (const m of raw.matchAll(/\*\*([\p{L}][\p{L}\d -]{0,60})\*\* (?:is |are )([^\n.]+)/giu))
        define(normalizeTerm(m[1]), step, m[2]);
    }
    for (const term of step.requires) terms.add(term);
    return { step, lines: [...text.split("\n"), ...step.outcomes, step.title].map((l) => l.trim()).filter(Boolean) };
  });
  for (const term of definitions.keys()) {
    const tokens = term.split(" ");
    if (tokens.length < 2) continue;
    const tail = tokens.at(-1)!;
    if (tail.length < 3 || /^(and|the|for|with|from|into)$/.test(tail)) continue;
    const children = families.get(tail) ?? new Set<string>();
    children.add(term);
    families.set(tail, children);
  }
  for (const [tail, children] of families) {
    if (children.size < 2 && !terms.has(tail)) continue;
    terms.add(tail);
    for (const child of children)
      connect({ from: child, to: tail, label: "Shares term", evidence: [...definitions.get(child)!.keys()][0] });
  }
  const names = new Map<string, string>();
  const searchable = new Set([...terms, ...vocabulary]);
  let width = 1;
  for (const term of searchable) {
    width = Math.min(32, Math.max(width, term.split(" ").length));
    for (const form of forms(term)) names.set(form, searchable.has(form) ? form : term);
  }
  function scan(line: string) {
    const tokens = words(line);
    const matches = new Set<string>();
    for (let i = 0; i < tokens.length; i++) {
      let phrase = "";
      for (let j = i; j < Math.min(tokens.length, i + width); j++) {
        phrase += (phrase ? " " : "") + tokens[j];
        const match = names.get(phrase);
        if (match) matches.add(match);
      }
    }
    return matches;
  }
  for (const [term, sources] of definitions) {
    for (const [step, meaning] of sources) {
      for (const to of step.requires) connect({ from: term, to, label: "Requires", evidence: step });
      for (const to of scan(meaning.split(/[.!?]\s/)[0])) {
        if (term.endsWith(" " + to) || step.requires.includes(to)) continue;
        connect({ from: term, to, label: "Mentions", evidence: step });
      }
    }
  }
  const order = new Map(steps.map((step, i) => [step, i]));
  function add(step: Step, term: string, line: string) {
    terms.add(term);
    const sources = definitions.get(term);
    const meaning = sources?.get(step);
    const required = step.requires.includes(term);
    const relation = meaning ? "Defines" : required ? "Requires" : "Uses";
    const activity = activityOf(step.classes, step.title);
    const type = meaning
      ? "Definition"
      : activity === "Lab"
        ? "Lab"
        : step.stage === "Practice"
          ? "Exercise"
          : step.stage === "Summative" || step.stage === "Formative" || activity === "Assessment"
            ? "Assessment"
            : step.outcomes.includes(line)
              ? "Outcome"
              : /\b(example|for instance|such as)\b/i.test(line + " " + step.title)
                ? "Example"
                : "Explanation";
    const first = sources && [...sources.keys()].find((s) => !library || s.chapter.id === step.chapter.id);
    const early = !!first && order.get(step)! < order.get(first)!;
    const list = hits.get(term) ?? [];
    list.push({ step, type, relation, early, snippet: meaning ?? line });
    hits.set(term, list);
  }
  for (const { step, lines } of passages) {
    const found = new Map<string, string>();
    for (const line of lines) for (const term of scan(line)) if (!found.has(term)) found.set(term, line);
    for (const term of [...step.requires, ...step.defines.keys()]) if (!found.has(term)) found.set(term, term);
    for (const [term, line] of found) add(step, term, line);
  }
  const sorted = [...terms].sort((a, b) => a.localeCompare(b));
  const relations = [...links.values()];
  const incoming = new Map<string, Relation[]>();
  for (const r of relations) {
    if (r.label === "Shares term") continue;
    const edges = incoming.get(r.to) ?? [];
    edges.push(r);
    incoming.set(r.to, edges);
  }
  function impact(term: string) {
    const distance = new Map([[term, 0]]);
    const paths: Relation[] = [];
    const queue = [term];
    const affected = new Set<Step>();
    for (const item of queue) {
      for (const h of hits.get(item) ?? []) if (h.relation !== "Defines") affected.add(h.step);
      for (const r of incoming.get(item) ?? []) {
        const depth = distance.get(item)! + 1;
        if (!distance.has(r.from)) {
          distance.set(r.from, depth);
          queue.push(r.from);
        }
        // Retain all shortest paths, even when several branches converge.
        if (distance.get(r.from) === depth) {
          paths.push(r);
          affected.add(r.evidence);
        }
      }
    }
    return { terms: queue.slice(1), paths, distance, steps: [...affected].sort((a, b) => order.get(a)! - order.get(b)!) };
  }
  return { terms: sorted, definitions, hits, relations, impact };
}
export type AtlasIndex = ReturnType<typeof buildAtlas>;
