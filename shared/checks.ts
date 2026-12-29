// The style guide, the learning record and whole-document findings: shapes shared by
// the server and the browser, and the pure logic both sides need.
import { z } from "zod";
import type { Author, WritingMode } from "./schemas.js";

// ------------------------------------------------------------------ findings

export type FindingGroup = "repeats" | "contradiction" | "argument" | "terms" | "style" | "acronyms" | "spelling" | "references" | "structure" | "units" | "requirements" | "leftovers" | "readability";

export const GROUP_LABEL: Record<FindingGroup, string> = {
  repeats: "Repeated passages",
  contradiction: "Contradictions",
  argument: "Promises and conclusions",
  terms: "One thing, several names",
  style: "Style guide",
  leftovers: "Leftovers and slips",
  references: "References and links",
  structure: "Headings and sections",
  acronyms: "Acronyms",
  spelling: "Spelling and terms",
  units: "Units and numbers",
  requirements: "Requirements",
  readability: "Long passages",
};

/** One spot in the document. `text` is what was there when it was found. */
export interface Place {
  from: number;
  to: number;
  text: string;
  /** A few words around it, for the list. */
  before: string;
  after: string;
  section: string;
}

export interface Edit {
  from: number;
  to: number;
  old: string;
  insert: string;
}

export interface Fix {
  label: string;
  edits: Edit[];
}

export interface CheckFinding {
  /** Stable across edits, so "always ignore" keeps working. */
  key: string;
  group: FindingGroup;
  /** Notes are mild: shown last, and never counted. */
  level: "problem" | "suggestion" | "note";
  title: string;
  detail: string;
  places: Place[];
  fixes: Fix[];
  /** Terms an AI thinks mean the same, offered to the style guide. */
  names?: string[];
  /** The places are copies of one passage. Fix n keeps copy n. */
  copies?: boolean;
  author?: Author;
}

// ------------------------------------------------------------------ style guide

const id = z.string().min(1).max(60);

export const TermRuleSchema = z.object({
  id,
  use: z.string().min(1).max(80),
  not: z.array(z.string().min(1).max(80)).max(20).default([]),
  note: z.string().max(300).default(""),
});

export const GlossaryEntrySchema = z.object({
  id,
  term: z.string().min(1).max(80),
  /** What an acronym stands for; empty for ordinary terms. */
  expansion: z.string().max(160).default(""),
  definition: z.string().max(600).default(""),
});

export const PlainRuleSchema = z.object({
  id,
  text: z.string().min(1).max(300),
  /** Suggestions this rule silences, by topic (see learning.ts); empty for ordinary rules. */
  quiet: z.string().max(140).default(""),
});

export const MECHANICS = {
  spelling: ["", "uk", "oxford", "us"],
  serialComma: ["", "always", "never"],
  headings: ["", "sentence", "title"],
  contractions: ["", "avoid", "fine"],
  person: ["", "we", "you", "impersonal"],
  voice: ["", "active", "passive"],
  unitSpace: ["", "space", "none"],
  percent: ["", "symbol", "word"],
  units: ["", "metric", "imperial"],
} as const;
export type MechanicKey = keyof typeof MECHANICS;

export const MechanicsSchema = z.object({
  spelling: z.enum(MECHANICS.spelling).catch("").default(""),
  serialComma: z.enum(MECHANICS.serialComma).catch("").default(""),
  headings: z.enum(MECHANICS.headings).catch("").default(""),
  contractions: z.enum(MECHANICS.contractions).catch("").default(""),
  person: z.enum(MECHANICS.person).catch("").default(""),
  voice: z.enum(MECHANICS.voice).catch("").default(""),
  unitSpace: z.enum(MECHANICS.unitSpace).catch("").default(""),
  percent: z.enum(MECHANICS.percent).catch("").default(""),
  units: z.enum(MECHANICS.units).catch("").default(""),
});
export type Mechanics = z.infer<typeof MechanicsSchema>;
const NO_MECHANICS: Mechanics = { spelling: "", serialComma: "", headings: "", contractions: "", person: "", voice: "", unitSpace: "", percent: "", units: "" };

export const StyleGuideSchema = z.object({
  mechanics: MechanicsSchema.default(NO_MECHANICS),
  terms: z.array(TermRuleSchema).max(500).default([]),
  glossary: z.array(GlossaryEntrySchema).max(500).default([]),
  rules: z.array(PlainRuleSchema).max(100).default([]),
});

/** What one document adds to, or switches off from, the app-wide guide. */
export const DocStyleSchema = StyleGuideSchema.extend({
  /** Ids of app-wide entries that don't apply to this document. */
  off: z.array(z.string().max(60)).max(1000).default([]),
  /** Findings the author asked never to see again in this document. */
  ignored: z.array(z.object({ key: z.string().max(400), title: z.string().max(300) })).max(1000).default([]),
});

export type TermRule = z.infer<typeof TermRuleSchema>;
export type GlossaryEntry = z.infer<typeof GlossaryEntrySchema>;
export type PlainRule = z.infer<typeof PlainRuleSchema>;
export type StyleGuide = z.infer<typeof StyleGuideSchema>;
export type DocStyle = z.infer<typeof DocStyleSchema>;

export const emptyGuide = (): StyleGuide => ({ mechanics: { ...NO_MECHANICS }, terms: [], glossary: [], rules: [] });
export const emptyDocStyle = (): DocStyle => ({ ...emptyGuide(), off: [], ignored: [] });

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** The guide that applies to a document: its own entries win over the app-wide ones. */
export function effectiveGuide(app: StyleGuide, doc: DocStyle): StyleGuide {
  const off = new Set(doc.off);
  const mechanics = { ...app.mechanics };
  for (const k of Object.keys(MECHANICS) as MechanicKey[]) if (doc.mechanics[k]) (mechanics as Record<string, string>)[k] = doc.mechanics[k];
  // A document's rule displaces an app-wide one about any of the same words.
  const words = new Set(doc.terms.flatMap((t) => [t.use, ...t.not]).map((w) => w.trim().toLowerCase()));
  return {
    mechanics,
    terms: [...doc.terms, ...app.terms.filter((t) => !off.has(t.id) && ![t.use, ...t.not].some((w) => words.has(w.trim().toLowerCase())))],
    glossary: [...doc.glossary, ...app.glossary.filter((g) => !off.has(g.id) && !doc.glossary.some((d) => same(d.term, g.term)))],
    rules: [...doc.rules, ...app.rules.filter((r) => !off.has(r.id) && !doc.rules.some((d) => same(d.text, r.text)))],
  };
}

export const isEmptyGuide = (g: StyleGuide) => !g.terms.length && !g.glossary.length && !g.rules.length && !Object.values(g.mechanics).some(Boolean);

// ------------------------------------------------------------------ in prompts

/** How each mechanical choice reads in a prompt. */
export const MECHANIC_TEXT: Record<MechanicKey, Record<string, string>> = {
  spelling: { uk: "British spelling (-ise)", oxford: "British spelling with -ize (Oxford)", us: "American spelling" },
  serialComma: { always: "use the serial (Oxford) comma", never: "no serial (Oxford) comma" },
  headings: { sentence: "headings in sentence case", title: "headings in title case" },
  contractions: { avoid: "no contractions", fine: "contractions are fine" },
  person: { we: "write as “we”", you: "address the reader as “you”", impersonal: "impersonal: no “I” or “we”" },
  voice: { active: "prefer the active voice", passive: "the passive voice is fine" },
  unitSpace: { space: "a space between number and unit (5 ms)", none: "no space between number and unit (5ms)" },
  percent: { symbol: "write % after numbers", word: "write “percent”, not %" },
  units: { metric: "metric units", imperial: "imperial/US customary units" },
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whether a term appears in the text as a whole word (plural included). */
export function mentions(text: string, term: string): boolean {
  const t = term.trim();
  if (!t) return false;
  return new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(t).replace(/\s+/g, "\\s+")}(?:s|es)?(?![\\p{L}\\p{N}])`, "iu").test(text);
}

export const STYLE_LIMIT = 1200;

/**
 * The style guide as a few lines for a prompt, at most `limit` characters so it doesn't
 * crowd out the text for a small model. With `focus` (the passage at hand), only the terms
 * and glossary entries that occur in it are included.
 */
export function stylePrompt(guide: StyleGuide, focus: string, limit = STYLE_LIMIT): string {
  const lines: string[] = [];
  let used = 0;
  const add = (line: string) => {
    if (used + line.length + 1 > limit) return false;
    lines.push(line);
    used += line.length + 1;
    return true;
  };
  const mech = (Object.keys(MECHANICS) as MechanicKey[]).map((k) => MECHANIC_TEXT[k][guide.mechanics[k]]).filter(Boolean);
  if (mech.length) add(`- ${mech.join("; ")}.`);
  // Rules in the author's words come before terms: code can check terms, only a model can follow these.
  for (const r of guide.rules) add(`- ${r.text}`);
  const relevant = (words: string[]) => !focus.trim() || words.some((w) => mentions(focus, w));
  for (const t of guide.terms) if (t.not.length && relevant([t.use, ...t.not])) add(`- Write “${t.use}”, not ${t.not.map((n) => `“${n}”`).join(" or ")}.`);
  for (const g of guide.glossary)
    if (relevant([g.term, g.expansion])) {
      const meaning = [g.expansion, g.definition].filter(Boolean).join(": ");
      if (meaning && !add(`- “${g.term}” means ${meaning}`)) add(`- “${g.term}” means ${(g.expansion || g.definition).slice(0, 80)}`);
    }
  return lines.join("\n");
}

// ------------------------------------------------------------------ AI checks

export const FACT_TYPES = ["quantity", "date", "definition", "claim", "promise", "conclusion"] as const;

/** Step 1, per part of the document: what it states, as small self-contained records. */
export const ExtractSchema = z.object({
  facts: z.array(
    z.object({
      type: z.enum(FACT_TYPES),
      about: z.string().describe("What it is about, in 2 to 6 words, always naming the thing (\"sampling rate of the sensor\", not \"it\")."),
      quote: z.string().describe("The sentence or phrase that says it, copied from the text character for character, at most 30 words."),
    }),
  ),
  terms: z.array(z.string()).describe("Up to 10 names this text uses for its own parts, roles, products or concepts, exactly as written."),
});

/** Step 2, per group of related records. */
export const CompareSchema = z.object({
  conflicts: z.array(
    z.object({
      a: z.number().int().describe("Number of one statement."),
      b: z.number().int().describe("Number of the statement it conflicts with."),
      why: z.string().describe("What disagrees, in one sentence."),
    }),
  ),
});

/** Step 3: a second look at each candidate, with the text around both statements. */
export const ConfirmSchema = z.object({
  verdicts: z.array(
    z.object({
      n: z.number().int(),
      reasoning: z.string().describe("In one or two sentences: could both statements be true as written?"),
      contradiction: z.boolean().describe("True only if they cannot both be true."),
      explanation: z.string().describe("For the author, one sentence: what the two places say differently. Empty if there is no contradiction."),
    }),
  ),
});

/** Promises kept, conclusions supported. */
export const FollowSchema = z.object({
  verdicts: z.array(
    z.object({
      n: z.number().int(),
      reasoning: z.string().describe("In one or two sentences: where the document does this, or what is missing."),
      ok: z.boolean().describe("True if the document delivers it, even partly or in other words. False only if it clearly doesn't."),
      explanation: z.string().describe("For the author, one sentence: what is missing. Empty if ok."),
    }),
  ),
});

export const SameTermsSchema = z.object({
  groups: z.array(
    z.object({
      names: z.array(z.string()).describe("Two or more names from the list, copied exactly, that mean one and the same thing."),
      why: z.string().describe("One sentence for the author."),
    }),
  ),
});

export type ExtractedFact = z.infer<typeof ExtractSchema>["facts"][number];

/** A section of the document as the browser sends it. */
export interface CheckSection {
  title: string;
  text: string;
}

/** An AI finding as the server sends it: quotes already verified against the text. */
export interface AiFinding {
  kind: "contradiction" | "promise" | "conclusion" | "terms";
  explanation: string;
  /** Verbatim, with the index of the section each came from. */
  quotes: { section: number; text: string }[];
  names?: string[];
}

export interface AiCheckResult {
  findings: AiFinding[];
  author?: Author;
  /** Parts of the document that weren't read (too long, or the model's answer was unusable). */
  skipped: number;
  parts: number;
  /** Quotes the model gave that weren't in the text; their records were dropped. */
  dropped: number;
}

export type AiCheckEvent = { type: "status"; text: string } | { type: "result"; result: AiCheckResult };

// ------------------------------------------------------------------ learning a style from a sample

export const LearnStyleSchema = z.object({
  rules: z.array(
    z.object({
      rule: z.string().describe("A style rule an editor could follow, in one short sentence, e.g. \"Introduce each table with a sentence.\""),
      example: z.string().describe("A short quote from the text that shows it, copied character for character."),
    }),
  ),
  terms: z.array(
    z.object({
      use: z.string().describe("The term as the text writes it."),
      not: z.string().describe("The most likely variant to avoid."),
    }),
  ),
  glossary: z.array(
    z.object({
      term: z.string().describe("A specialised term or acronym the text itself defines."),
      expansion: z.string().describe("What the acronym stands for; empty if it isn't one."),
      definition: z.string().describe("Its meaning according to the text, in under 25 words."),
    }),
  ),
});
export type LearnedStyle = z.infer<typeof LearnStyleSchema>;

export const TECHNICAL_MODES: WritingMode[] = ["technical", "scientific", "engineering", "curriculum"];
