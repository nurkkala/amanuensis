// Learning from what the author accepts and dismisses, with consent: this counts, and
// when a habit is clear it proposes a rule. Only the author adds it.
//
// What's kept is a count per topic ("passive voice") or per short word swap
// ("utilize" → "use"). Passages, explanations and document names are never kept.
import { z } from "zod";
import type { Suggestion } from "./schemas.js";

export const HabitSchema = z.object({
  /** "topic:passive" or "swap:utilize>use". */
  key: z.string().max(140),
  accepted: z.number().int().min(0),
  dismissed: z.number().int().min(0),
  /** The author said no to a rule about this. */
  declined: z.boolean().default(false),
  updated: z.number(),
});
export const LearningSchema = z.object({ habits: z.array(HabitSchema).max(400).default([]) });
export type Habit = z.infer<typeof HabitSchema>;
export type Learning = z.infer<typeof LearningSchema>;

export type Outcome = "accepted" | "dismissed";
export const REPEATS = 3;

interface Topic {
  key: string;
  /** After "You keep dismissing suggestions about …". */
  label: string;
  /** The rule offered. */
  rule: string;
  match: RegExp;
}

// Matched against the suggestion's explanation, which the model writes for the author.
const TOPICS: Topic[] = [
  { key: "passive", label: "the passive voice", rule: "The passive voice is fine; don't suggest changing it.", match: /\bpassive\b|\bactive voice\b/i },
  { key: "contractions", label: "contractions", rule: "Leave contractions as they are.", match: /\bcontractions?\b/i },
  { key: "serial-comma", label: "the serial comma", rule: "Don't suggest changes to serial (Oxford) commas.", match: /\b(?:serial|oxford) comma\b/i },
  { key: "first-person", label: "the first person", rule: "The first person is fine; don't suggest removing it.", match: /\bfirst[- ]person\b/i },
  { key: "sentence-length", label: "sentence length", rule: "Don't suggest splitting long sentences.", match: /\b(?:long|run-on) sentence\b|\bsplit(?:ting)? (?:the|this|it)\b.*\bsentence|\bsentence (?:is|runs) (?:too |rather |quite )?long\b/i },
  { key: "intensifiers", label: "words like “very” and “quite”", rule: "Intensifiers such as “very” are fine; don't suggest removing them.", match: /\bintensifiers?\b/i },
  { key: "hedging", label: "hedging", rule: "Don't suggest removing hedges such as “may” or “appears”.", match: /\bhedg(?:e|es|ing)\b/i },
  { key: "nominalisation", label: "nominalisations", rule: "Don't suggest replacing nominalisations.", match: /\bnominali[sz]ation/i },
  { key: "define-terms", label: "defining terms", rule: "Don't suggest defining terms; readers know them.", match: /\b(?:define|defining|spell(?:ing)? out|expand(?:ing)?)\b.*\b(?:term|acronym|abbreviation|jargon|first use)/i },
  { key: "examples", label: "adding examples", rule: "Don't suggest adding examples.", match: /\b(?:add|adding|give|giving|include|including|provide|providing)\b.{0,30}\bexamples?\b|\bconcrete example\b/i },
  { key: "citations", label: "adding sources", rule: "Don't suggest adding citations or sources.", match: /\b(?:add|adding|needs?|give|cite|citing|include|missing)\b.{0,30}\b(?:citations?|sources?|references?)\b/i },
];

const KIND_TOPICS: Record<string, { label: string; rule: string }> = {
  enhancement: { label: "additions (cards marked “Idea”)", rule: "Don't suggest additions, only corrections and clearer wording." },
  concision: { label: "concision", rule: "Don't suggest shorter wording." },
  style: { label: "style", rule: "Don't suggest changes of style alone." },
};

const tidy = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ").replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
const isWords = (s: string) => /^\p{L}[\p{L}'’ -]{1,28}$/u.test(s) && s.split(" ").length <= 3;

/** What a suggestion is about: its topic, its word swap and its kind. */
export function habitKeys(s: Suggestion): string[] {
  const keys: string[] = [];
  const [from, to] = [tidy(s.quote), tidy(s.replacement)];
  if (from !== to && isWords(from) && isWords(to)) keys.push(`swap:${from}>${to}`);
  const topic = TOPICS.find((t) => t.match.test(s.explanation));
  if (topic) keys.push(`topic:${topic.key}`);
  // An error is an error: only matters of taste can become "stop suggesting this kind".
  else if (KIND_TOPICS[s.kind] && s.severity !== "important") keys.push(`kind:${s.kind}`);
  return keys;
}

export function record(state: Learning, s: Suggestion, outcome: Outcome, now = Date.now()): Learning {
  let habits = state.habits;
  for (const key of habitKeys(s)) {
    const old = habits.find((h) => h.key === key) ?? { key, accepted: 0, dismissed: 0, declined: false, updated: now };
    habits = [{ ...old, [outcome]: old[outcome] + 1, updated: now }, ...habits.filter((h) => h.key !== key)];
  }
  return { habits: habits.slice(0, 200) };
}

export type RuleOffer =
  | { key: string; question: string; rule: { text: string; quiet: string } }
  | { key: string; question: string; term: { use: string; not: string[] } };

/** The sentence describing a habit, for the list the author can look through. */
export function describeHabit(key: string): string {
  const [type, rest] = [key.slice(0, key.indexOf(":")), key.slice(key.indexOf(":") + 1)];
  if (type === "swap") return `“${rest.split(">")[0]}” → “${rest.split(">")[1]}”`;
  const label = type === "topic" ? TOPICS.find((t) => t.key === rest)?.label : KIND_TOPICS[rest]?.label;
  return `Suggestions about ${label ?? rest}`;
}

function offerFor(h: Habit): RuleOffer | null {
  if (h.declined) return null;
  const rest = h.key.slice(h.key.indexOf(":") + 1);
  if (h.key.startsWith("swap:")) {
    const [from, to] = rest.split(">");
    if (h.dismissed >= REPEATS && h.accepted === 0) return { key: h.key, question: `You keep “${from}” when Amanuensis suggests “${to}”. Stop suggesting it?`, rule: { text: `Keep “${from}”; don't suggest “${to}” for it.`, quiet: h.key } };
    if (h.accepted >= REPEATS && h.dismissed === 0) return { key: h.key, question: `You've changed “${from}” to “${to}” ${h.accepted} times. Always prefer “${to}”?`, term: { use: to, not: [from] } };
    return null;
  }
  // A whole kind is a blunt rule, so it takes more evidence.
  const need = h.key.startsWith("kind:") ? REPEATS * 2 : REPEATS;
  if (h.dismissed < need || h.accepted * 4 > h.dismissed) return null;
  const t = h.key.startsWith("topic:") ? TOPICS.find((x) => x.key === rest) : KIND_TOPICS[rest];
  return t ? { key: h.key, question: `You keep dismissing suggestions about ${t.label}. Stop making them?`, rule: { text: t.rule, quiet: h.key } } : null;
}

/** The rule to propose now, if any: the most recent clear habit without a rule or a "no". */
export function offer(state: Learning, quiet: string[], terms: { use: string; not: string[] }[] = []): RuleOffer | null {
  for (const h of state.habits) {
    if (quiet.includes(h.key)) continue;
    const o = offerFor(h);
    if (o && !("term" in o && terms.some((t) => tidy(t.use) === o.term.use && t.not.some((n) => tidy(n) === o.term.not[0])))) return o;
  }
  return null;
}

/** Whether a suggestion goes against a rule the author added. Code enforces it, whatever the model does. */
export function isQuiet(s: Suggestion, quiet: string[], terms: { use: string; not: string[] }[] = []): boolean {
  if (quiet.length && habitKeys(s).some((k) => quiet.includes(k))) return true;
  // Replacing the preferred term with one the author rejected.
  const [from, to] = [tidy(s.quote), tidy(s.replacement)];
  return terms.some((t) => tidy(t.use) === from && t.not.some((n) => tidy(n) === to));
}
