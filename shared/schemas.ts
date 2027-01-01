// Data shapes shared by the server and the browser.
// Every schema is "strict-friendly": all fields required, no optionals, so the same
// JSON Schema works for local OpenAI-compatible servers' strict mode,
// Ollama's `format`, `claude --json-schema` and `codex --output-schema`.
import { z } from "zod";
import { kindWords, type Hierarchy, type Level } from "./curriculum.js";

export const SUGGESTION_KINDS = [
  "clarity",
  "concision",
  "correctness",
  "grammar",
  "terminology",
  "consistency",
  "structure",
  "evidence",
  "style",
  "enhancement",
] as const;

export const SuggestionSchema = z.object({
  kind: z.enum(SUGGESTION_KINDS),
  severity: z.enum(["info", "suggest", "important"]),
  quote: z
    .string()
    .describe("An exact, verbatim substring of the passage that the suggestion is about. Keep it short: the smallest span that makes sense."),
  replacement: z
    .string()
    .describe("Text to replace the quote with. Empty string when the suggestion is advice rather than a rewrite."),
  explanation: z.string().describe("One or two sentences explaining why, addressed to the author."),
});

export const ClaimSchema = z.object({
  quote: z.string().describe("Exact verbatim substring of the passage containing the claim."),
  claim: z.string().describe("The claim restated as a self-contained, checkable proposition."),
  checkworthiness: z.enum(["high", "medium", "low"]),
});

export const ReviewSchema = z.object({
  suggestions: z.array(SuggestionSchema),
  claims: z.array(ClaimSchema),
});

export const SourceSchema = z.object({
  title: z.string(),
  url: z.string(),
  quote: z.string().describe("A short excerpt from the source that bears on the point. Empty string if none."),
  stance: z.enum(["supports", "contradicts", "context"]),
});

export const FactCheckSchema = z.object({
  verdict: z.enum(["supported", "partially_supported", "disputed", "refuted", "unverifiable"]),
  confidence: z.number().describe("How sure you are of the verdict, as a fraction from 0 to 1 (e.g. 0.85)."),
  summary: z.string().describe("Two or three sentences on what the evidence says."),
  correction: z.string().describe("A corrected version of the claim's wording if it is wrong or imprecise, else empty string."),
  sources: z.array(SourceSchema),
});

export const FindingSchema = z.object({
  point: z.string().describe("Headline of the finding, under 15 words."),
  detail: z.string().describe("What the evidence shows and why it strengthens the passage."),
  suggestedText: z.string().describe("A sentence or two the author could add to the passage, in the document's voice. Empty if not applicable."),
  sources: z.array(SourceSchema),
});

export const ResearchSchema = z.object({
  summary: z.string(),
  findings: z.array(FindingSchema),
});

export const DocReviewSchema = z.object({
  overall: z.string().describe("A short paragraph assessing the document as a whole."),
  strengths: z.array(z.string()),
  issues: z.array(
    z.object({
      section: z.string().describe("Heading or location the issue concerns."),
      issue: z.string(),
      suggestion: z.string(),
      priority: z.enum(["high", "medium", "low"]),
    }),
  ),
});

const Location = z
  .string()
  .describe("Where in the document, as a short verbatim quote (at most 12 words, copied character for character) from that place; empty string if nowhere.");

/** Curriculum: how learning outcomes line up with teaching, practice and assessment. */
export const AlignmentSchema = z.object({
  summary: z.string().describe("Two or three sentences on how well the material is aligned overall."),
  outcomes: z.array(
    z.object({
      outcome: z.string().describe("The learning outcome as written in the document, verbatim; or, if the document states none, a concise outcome inferred from the content."),
      lesson: z.string().describe("The exact heading of the lesson it belongs to; empty string if the document is itself a single lesson, or has no lessons."),
      stated: z.boolean().describe("True if the document states this outcome explicitly."),
      measurable: z.boolean().describe("True if it uses an observable, assessable verb (configure, explain, diagnose…), not 'understand', 'know' or 'learn about'."),
      rewrite: z.string().describe("A specific, measurable rewording if it is not measurable or is vague; otherwise an empty string."),
      taught: Location.describe("Where the material teaches this outcome: a short verbatim quote from there, or empty if it is never taught."),
      practised: Location.describe("Where the learner practises it (exercise, lab, activity): a short verbatim quote, or empty."),
      formative: Location.describe("Where a formative assessment checks it during learning, to give feedback: a short verbatim quote, or empty."),
      summative: Location.describe("Where a summative assessment judges it, usually at the end of a unit or course: a short verbatim quote, or empty."),
      gap: z.string().describe("What is missing or weak for this outcome, in one sentence; empty if it is fully covered."),
    }),
  ),
  orphans: z
    .array(
      z.object({
        quote: Location.describe("A short verbatim quote from the orphaned item."),
        problem: z.string().describe("Why it is orphaned, e.g. an assessment that tests something no outcome covers, or a long section that serves no outcome."),
      }),
    )
    .describe("Practice, assessment or substantial content that does not map to any outcome."),
  suggestions: z.array(
    z.object({
      priority: z.enum(["high", "medium", "low"]),
      suggestion: z.string().describe("A concrete change that would improve alignment."),
    }),
  ),
});

const OutlineSection = z.object({
  level: z.number().int().describe("Heading level, 1 to 4."),
  title: z.string().describe("The heading text, without any # marks."),
  intent: z.string().describe("One sentence on what this section must achieve for the reader (its purpose, not a summary)."),
});

/** A proposed outline, or the subsections of one section. */
export const OutlineSchema = z.object({
  note: z.string().describe("One or two sentences explaining the structure you chose."),
  sections: z.array(OutlineSection),
});

/** Sections the document lacks. */
export const OutlineGapsSchema = z.object({
  summary: z.string().describe("One or two sentences on the structure as a whole."),
  additions: z.array(
    OutlineSection.extend({
      after: z.string().describe("The exact text of the existing heading this new section should follow; empty string to put it at the end."),
      why: z.string().describe("Why the document needs this section, in one sentence."),
    }),
  ),
});

/**
 * The same shapes for curriculum material, where every section says what it is. They're made when
 * they're needed, because the levels are the author's choice.
 */
const curriculumSection = () => OutlineSection.extend({
  level: z.number().int().describe("Heading level, 1 to 6."),
  kind: z.enum(kindWords()).describe(`What this section is: ${kindWords().slice(0, -3).join(", ")}; a formative or summative assessment; or none for anything else (outcomes, prerequisites, a summary…).`),
});
export const curriculumOutlineSchema = () => OutlineSchema.extend({ sections: z.array(curriculumSection()) });
export const curriculumGapsSchema = () => OutlineGapsSchema.extend({ additions: z.array(curriculumSection().extend(OutlineGapsSchema.shape.additions.element.pick({ after: true, why: true }).shape)) });

/** A better order for existing sections. */
export const RestructureSchema = z.object({
  summary: z.string().describe("One or two sentences on why the new order reads better; say so if the current order is fine."),
  moves: z.array(
    z.object({
      section: z.string().describe("The exact text of the heading to move (it moves with everything under it)."),
      before: z.string().describe("The exact text of the heading it should come before, at the same level; empty string to move it to the end of its parent."),
      why: z.string(),
    }),
  ),
});

export const QueriesSchema = z.object({ queries: z.array(z.string()) });

export type Suggestion = z.infer<typeof SuggestionSchema>;
export type Claim = z.infer<typeof ClaimSchema>;
export type Review = z.infer<typeof ReviewSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type FactCheck = z.infer<typeof FactCheckSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type Research = z.infer<typeof ResearchSchema>;
export type DocReview = z.infer<typeof DocReviewSchema>;
export type Alignment = z.infer<typeof AlignmentSchema>;
export type Outline = { note: string; sections: PlannedSection[] };
/** `kind` is there for curriculum material only. */
export type PlannedSection = z.infer<typeof OutlineSection> & { kind?: string };
export type OutlineGaps = { summary: string; additions: (PlannedSection & { after: string; why: string })[] };
export type Restructure = z.infer<typeof RestructureSchema>;
export type OutlineAction = "propose" | "expand" | "missing" | "restructure" | "revise";

/** A change to the document's outline that chat can propose, applied with one click. */
export type OutlineOp =
  | { op: "add"; title: string; level?: number; intent?: string; after?: string; kind?: string }
  | { op: "move"; section: string; before?: string }
  | { op: "rename"; section: string; title: string }
  | { op: "note"; section: string; intent: string }
  | { op: "split"; section: string; into: { title: string; intent?: string; kind?: string }[] }
  | { op: "delete"; section: string };

export const WRITING_MODES = ["technical", "scientific", "engineering", "curriculum", "creative", "general"] as const;
export type WritingMode = (typeof WRITING_MODES)[number];

/** What the browser tells the server about the document being written. */
export interface DocContext {
  title: string;
  mode: WritingMode;
  purpose: string;
  audience: string;
  styleNotes: string;
  /** Curriculum only: the level of the document as a whole, such as a course. */
  level?: Level;
  outline: string[]; // headings, in order
  /** Lets the server draw on the document's library and style guide. */
  docId?: string;
  /** The author's style guide as prompt lines, filled in by the server. */
  style?: string;
}

/** What a paragraph review should leave alone. */
export interface Settled {
  /** Suggestions turned down, as “quote → replacement”. */
  dismissed: string[];
  /** Suggested changes the author has made. */
  accepted: { was: string; now: string }[];
  /** For a second look: the sentences that are new since the last one. */
  changed?: string[];
}

/** "openai" means a local server that speaks the OpenAI-compatible protocol (oMLX, LM Studio…), never a cloud API. */
export type BackendKind = "ollama" | "openai" | "claude-cli" | "codex-cli" | "demo";
export type Role = "watcher" | "researcher" | "writer" | "figures";
/** Role -> backend id. Figures are drawn by the writer unless another backend is chosen for them. */
export type Roles = Record<Exclude<Role, "figures">, string> & { figures?: string };
export const backendIdFor = (roles: Roles, role: Role): string => (role === "figures" ? roles.figures || roles.writer : roles[role]);
export type WatchMode = "off" | "pauses" | "active";
export type SearchProviderKind = "wikipedia" | "searxng" | "brave" | "tavily" | "none";

export interface BackendConfig {
  id: string;
  kind: BackendKind;
  label: string;
  model: string;
  baseUrl: string; // ollama / openai-compatible
  apiKey: string; // openai-compatible (masked when sent to the browser)
  command: string; // CLI backends: path to the executable
  /** Ollama: let thinking-capable models reason before answering (slower; off by default). */
  think?: boolean;
}

export interface Settings {
  offline?: boolean;
  backends: BackendConfig[];
  roles: Roles;
  watch: { mode: WatchMode; delayMs: number; autoFactCheck: boolean };
  /** `scholarly`: search Crossref, OpenAlex, PubMed and arXiv too. "auto" (the default) does so when the topic calls for it. */
  /** The levels of curriculum material, if the author has changed them. */
  curriculum?: Hierarchy;
  search: { provider: SearchProviderKind; baseUrl: string; apiKey: string; scholarly?: "auto" | "always" | "off" };
}

export interface BackendStatus {
  id: string;
  ok: boolean;
  detail: string;
  models: string[];
  /** What it uses when Settings names no model, when that can be told. */
  defaultModel?: string;
  /** A line about some of the models. */
  about?: Record<string, string>;
  nativeWeb: boolean;
}

/** Streamed events for chat and transform (one JSON object per SSE message). */
export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "status"; text: string }
  | { type: "source"; source: Source }
  | { type: "error"; message: string }
  /** Who wrote it, once it's finished. */
  | { type: "author"; author: Author }
  | { type: "done" };

/** Which AI produced a result, shown on its card. */
export interface Author {
  backend: string; // the backend's label, e.g. "Claude Code CLI"
  kind: BackendKind;
  model?: string; // the model that answered, when known
  at?: number; // when it finished; missing from results kept before this was recorded
}

/** One exchange behind the scenes: a model call, a web search or a page read. */
export interface TraceEntry {
  /** Opaque correlation key for the requesting browser's Live flow. */
  flowId?: string;
  destination?: "Demo" | "Local model" | "External model" | "Local code" | "Web";
  /** Configured HTTP origin only. Never include credentials, paths or query parameters. */
  endpointOrigin?: string;
  id: string;
  /** Groups the calls made for one user-level action, e.g. one fact-check. */
  activityId: string;
  activity: string;
  kind: "model" | "search" | "read";
  /** What this exchange is for, e.g. "review", "fact_check", "Search: …". */
  step: string;
  mode?: "json" | "stream";
  backendId?: string;
  backendLabel?: string;
  backendKind?: BackendKind;
  model?: string;
  web?: boolean;
  effort?: string;
  startedAt: number;
  endedAt?: number;
  status: "running" | "done" | "error" | "aborted";
  /** Exact command line (CLI backends) or HTTP request line. */
  command?: string;
  /** What was written to the process's stdin, or the HTTP request body. */
  stdin?: string;
  system?: string;
  prompt?: string;
  messages?: { role: string; content: string }[];
  schema?: unknown;
  /** Everything the model or tool sent back, verbatim (stdout, stream events, response body). */
  raw: string;
  /** The text the user sees, assembled from the stream. */
  output: string;
  stderr?: string;
  exitCode?: number | null;
  /** The validated, structured result. */
  result?: unknown;
  notes: string[];
  error?: string;
  /** Token usage reported by the CLI, when it reports any. */
  usage?: { input: number; output: number; cached: number; costUsd?: number; turns?: number };
}
