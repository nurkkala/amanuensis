import type { ChatMessage } from "./app";
import type { Step } from "./course";
import type { Accepted } from "./settled";
import { hash } from "./store";

export function conventions(accepted: Accepted[], messages: ChatMessage[]) {
  const rules = new Map<string, Set<string>>();
  function add(rule: string, evidence: string) {
    const examples = rules.get(rule) ?? new Set<string>();
    examples.add(evidence);
    rules.set(rule, examples);
  }
  for (const a of accepted) {
    if (!a.was.trim() || !a.now.trim() || Math.max(a.was.length, a.now.length) > 55) continue;
    add("Prefer “" + a.now + "” over “" + a.was + "”.", a.before + "[" + a.was + " → " + a.now + "]" + a.after);
  }
  const patterns: [RegExp, string][] = [
    [
      /\b(?:shorten|condense|tighten|more concise|cut the length)\b/i,
      "Keep explanations concise and remove repeated points.",
    ],
    [
      /\b(?:start|begin|lead|open) with (?:a |an |the )?(?:worked |concrete )?example\b/i,
      "Start explanations with a concrete example before the abstraction.",
    ],
    [
      /\b(?:for (?:a |the )?(?:beginners?|novices?)|simpler language|plain (?:english|language))\b/i,
      "Introduce unfamiliar terms in plain language for a novice.",
    ],
    [/\b(?:use|switch to|write in) (?:the )?active voice\b/i, "Use active voice where the actor is known."],
  ];
  const reviewed = new Set<string>();
  for (const [i, m] of messages.entries()) {
    const prompt = messages[i - 1];
    if (!m.applied || !m.thread || prompt?.role !== "user" || prompt.thread !== m.thread) continue;
    for (const [pattern, rule] of patterns)
      if (pattern.test(prompt.content) && !reviewed.has(rule + m.content)) {
        reviewed.add(rule + m.content);
        add(rule, prompt.content.slice(0, 140) + " · " + m.content.slice(0, 120));
      }
  }
  return [...rules]
    .filter(([, v]) => v.size >= 2)
    .map(([rule, evidence]) => ({ rule, evidence: [...evidence] }))
    .sort((a, b) => b.evidence.length - a.evidence.length);
}

export type Bookmark = { at: number; place: string; changes: string[]; marks: Record<string, string> };
export const marker = (step: Step) => hash(step.key);
export function bookmark(steps: Step[], here: Step | undefined, previous?: Bookmark): Bookmark {
  const marks = Object.fromEntries(steps.map((s) => [marker(s), hash(JSON.stringify([s.title, s.text, s.outcomes]))]));
  const changes = previous ? Object.keys(marks).filter((k) => previous.marks[k] !== marks[k]) : [];
  return {
    at: Date.now(),
    place: here ? marker(here) : "",
    marks,
    changes: [...new Set([...changes, ...(previous?.changes ?? [])])].slice(0, 8),
  };
}

export function nextPassage(steps: Step[], prior: Bookmark) {
  const last = steps.find((s) => marker(s) === prior.place);
  for (const key of prior.changes) {
    const changed = steps.find((s) => marker(s) === key);
    if (!changed) continue;
    const terms = Array.from(changed.defines.keys());
    const related = steps
      .slice(steps.indexOf(changed) + 1)
      .find(
        (s) =>
          !prior.changes.includes(marker(s)) &&
          s.stage !== "Teaching" &&
          (terms.some((t) => s.requires.includes(t) || s.mentions.includes(t)) ||
            ((changed.lessonId || changed.lesson !== changed.chapter.title) && s.lesson === changed.lesson)),
      );
    if (related) return { last, changed, related };
  }
  return { last, changed: steps.find((s) => marker(s) === prior.changes[0]), related: undefined };
}

// Match directly opposed statements or conflicting numeric claims about the same subject.
// Discard questions, fenced examples and fragments. Semantic comparison is opt-in.
export function conflicts(steps: Step[]) {
  const claims = new Map<string, { step: Step; quote: string; value: string }>();
  const findings = [];
  for (const step of steps) {
    for (const sentence of step.text
      .replace(/^(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^\1.*$/gm, "")
      .replace(/\*\*/g, "")
      .split(/(?<=[.!?])\s+|\n+/)) {
      const quote = sentence.trim();
      if (quote.length > 280 || quote.endsWith("?")) continue;
      const line = quote.toLowerCase().replace(/[.!]$/, "").replace(/\s+/g, " ");
      const match = line.match(
        /^(.{3,100}?) (is|are|must|can|cannot|requires?|has|have|will|should) (not |never )?(.+)$/,
      );
      if (!match) continue;
      const [, subject, verb, negative, predicate] = match;
      const key =
        subject + " " + (verb === "cannot" ? "can" : verb) + " " + predicate.replace(/\b\d+(?:\.\d+)?\b/g, "#");
      const value = (negative || verb === "cannot" ? "no" : "yes") + predicate;
      const earlier = claims.get(key);
      if (earlier && earlier.value !== value) findings.push({ earlier, step, quote });
      else if (!earlier) claims.set(key, { step, quote, value });
    }
  }
  return findings;
}
