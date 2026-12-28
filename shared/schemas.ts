// Data shapes shared by the server and the browser.
// Every schema is "strict-friendly": all fields required, no optionals, so the same
// JSON Schema works for local OpenAI-compatible servers' strict mode,
// Ollama's `format`, `claude --json-schema` and `codex --output-schema`.
import { z } from "zod";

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
  confidence: z.number().describe("0 to 1"),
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

export const QueriesSchema = z.object({ queries: z.array(z.string()) });

export type Suggestion = z.infer<typeof SuggestionSchema>;
export type Claim = z.infer<typeof ClaimSchema>;
export type Review = z.infer<typeof ReviewSchema>;
export type Source = z.infer<typeof SourceSchema>;
export type FactCheck = z.infer<typeof FactCheckSchema>;
export type Finding = z.infer<typeof FindingSchema>;
export type Research = z.infer<typeof ResearchSchema>;
export type DocReview = z.infer<typeof DocReviewSchema>;

export const WRITING_MODES = ["technical", "scientific", "engineering", "creative", "general"] as const;
export type WritingMode = (typeof WRITING_MODES)[number];

/** What the browser tells the server about the document being written. */
export interface DocContext {
  title: string;
  mode: WritingMode;
  audience: string;
  styleNotes: string;
  outline: string[]; // headings, in order
}

/** "openai" means a local server that speaks the OpenAI-compatible protocol (oMLX, LM Studio…), never a cloud API. */
export type BackendKind = "ollama" | "openai" | "claude-cli" | "codex-cli" | "demo";
export type Role = "watcher" | "researcher" | "writer";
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
}

export interface Settings {
  backends: BackendConfig[];
  roles: Record<Role, string>; // role -> backend id
  watch: { mode: WatchMode; delayMs: number; autoFactCheck: boolean };
  search: { provider: SearchProviderKind; baseUrl: string; apiKey: string };
}

export interface BackendStatus {
  id: string;
  ok: boolean;
  detail: string;
  models: string[];
  nativeWeb: boolean;
}

/** Streamed events for chat and transform (one JSON object per SSE message). */
export type StreamEvent =
  | { type: "text"; text: string }
  | { type: "status"; text: string }
  | { type: "source"; source: Source }
  | { type: "error"; message: string }
  | { type: "done" };

/** One exchange behind the scenes: a model call, a web search or a page read. */
export interface TraceEntry {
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
