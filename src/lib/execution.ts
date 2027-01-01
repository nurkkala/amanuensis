import type { TraceEntry } from "../../shared/schemas";
import type { CapabilityId } from "./capabilities";

// What an author can ask a tool to do is separate from what a trace proves ran.
export type Execution =
  "code" | "local" | "cloud" | "web" | "demo" | "unknown" | "optional" | "ai" | "research" | "pending" | "answer";
const code = { kind: "code", access: "Local code", detail: "This tool works locally without a model." } as const;
const optional = (detail: string) => ({ kind: "optional", access: "Local code · optional AI", detail }) as const;
const ai = (detail: string) => ({ kind: "ai", access: "Model on request", detail }) as const;
const findings = optional(
  "The check runs locally. Ask about findings lets the writer model request individual results you choose to offer.",
);
const web = (detail: string) => ({ kind: "research", access: "Optional AI and web access", detail }) as const;

export const profiles = {
  writing: optional(
    "Sentence length is checked locally. Previewing a rewrite or asking about findings uses the writer model.",
  ),
  readiness: optional(
    "Readiness and all six findings are computed locally. Asking about findings or previewing a new exercise uses the writer model.",
  ),
  alignment: findings,
  dependencies: findings,
  graph: findings,
  evidence: findings,
  findings: optional("Read saved findings locally. Requesting a fresh review uses a model."),
  revise: ai("Generating or refining a revision uses the writer model. Comparing and applying edits are local."),
  draft: ai("Generating text uses the writer model. Reviewing and inserting it are local."),
  combine: ai("Selecting passages is local. Generating a merged passage uses a model."),
  private: {
    kind: "research",
    access: "Local AI planning · optional cloud research",
    detail:
      "Plan lessons uses a trusted local model. Research uses a cloud model with web access after approval of the public lesson and topic headings. Private outcomes stay local.",
  },
  Memory: optional("Editing saved preferences is local. Asking for a proposed rule uses a model."),
  Revisions: ai("Generating or refining a plan uses a model. Reviewing and applying edits are local."),
  review: ai("Sending the manuscript for a review uses the selected writer model."),
  checks: optional("Local checks run in code. Requesting an AI check sends the selected material to a model."),
  margin: optional("Reading saved notes is local. AI reviews, replies and proposed edits use a model."),
  Contradictions: optional(
    "Code compares wording and numbers. A model can also compare meaning across the manuscript.",
  ),
  Profiles: optional("Manage reader profiles locally. Simulating a reader uses a model."),
  Reviewers: ai("Asking reviewers for their assessments uses the configured models."),
  Debate: ai("Each perspective and the moderator use model calls. Reading a saved discussion is local."),
  path: code,
  impact: code,
  Atlas: optional(
    "The term index is local. Compare definitions sends the definitions and document titles to the selected writer.",
  ),
  Reading: code,
  Learner: optional("Code follows the reading order. Requesting a novice review uses a model."),
  Replay: code,
  scenes: code,
  "Concept load": optional(
    "Code counts terms awaiting practice. You can separately request a model-generated repair plan.",
  ),
  "Try a lab": optional("Inspect the available material locally. Running a student simulation uses a model."),
  Debug: optional(
    "Warnings are computed locally. Generating teaching alternatives or a repair plan uses a model.",
  ),
  overview: code,
  Materials: optional("Read saved resources locally. Generating or refreshing teaching materials uses a model."),
  "Assessment quality": optional(
    "The first comparison is local. You can ask a model to review the task or draft a revision.",
  ),
  coverage: code,
  Outcomes: optional(
    "Compare and confirm links locally. An AI alignment review or a draft for a missing stage uses a model.",
  ),
  All: code,
  Argument: code,
  Sources: code,
  sources: web(
    "Search your library locally. Looking up references can use the web. Asking about a source or checking a citation can use a model.",
  ),
  research: web(
    "Read saved reports locally. New research can use models and external lookups. External requests require approval.",
  ),
  Changes: code,
  Variables: code,
  Experiments: code,
  outline: optional(
    "Inspect or move headings locally. Generating an outline or requesting a rewrite uses a model.",
  ),
  Canvas: optional("Reordering sections is local. Generate unit from outline and revision plans use a model."),
  Branches: code,
  Project: code,
  Notes: code,
  Preflight: code,
  Editions: optional(
    "Filtering by audience is local. Adapt filtered text with AI sends the filtered text to a model.",
  ),
  export: code,
} satisfies Record<CapabilityId, { kind: Execution; access: string; detail: string }>;

export function recordedExecution(entry: TraceEntry): Execution {
  switch (entry.destination) {
    case "Local code":
      return "code";
    case "Web":
      return "web";
    case "Demo":
      return "demo";
    case "Local model":
      return "local";
    case "External model":
      return "cloud";
    default:
      return "unknown";
  }
}
