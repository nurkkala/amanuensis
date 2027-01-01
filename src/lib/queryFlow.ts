import type { CapabilityId } from "./capabilities";
import type { TermCheck } from "./investigations";
import type { CheckId } from "./flowCatalog";
import type { Interpretation, Packet, ReadName } from "../../shared/investigation";
import { createStore } from "./store";

export const readNames: Record<ReadName, string> = {
  inspectPassage: "Passage text",
  findDefinitions: "Definitions",
  findPrerequisites: "Prerequisites",
  findEarlierPractice: "Earlier practice",
  checkConceptLoad: "Concept load",
  checkOutcomeCoverage: "Learning outcome coverage",
  findAffectedPassages: "Affected passages",
  compareVersions: "Version comparison",
  checkEvidence: "Saved evidence",
};

export interface Check {
  capability: CheckId;
  terms?: TermCheck[];
  heading?: number;
  canAsk?: boolean;
  next?: string;
  origin?: "shortcut" | "question";
  focus: string;
  question: string;
  facts: Packet["facts"];
  answer: string;
}
export interface LocalFlow extends Check {
  kind: "local";
  recheck: boolean;
  follow?: boolean;
}
export interface InvestigationContext {
  check: Check;
  previous: Round[];
}
export interface Round {
  id: string;
  question: string;
  offered: ReadName[];
  limit: number;
  reply?: Interpretation;
}
export interface RequestFlow {
  kind: "request";
  id: string;
  label: string;
  question: string;
  status: "running" | "done" | "error" | "aborted";
  investigation: boolean;
  capability?: CapabilityId;
  context?: InvestigationContext;
  round?: Round;
}
type Route = { kind: "route"; label: string; question: string; capability?: CapabilityId; shortcut?: boolean };
export type QueryFlow = LocalFlow | RequestFlow | Route;
export const queryFlow = createStore<{ current?: QueryFlow }>({});

// Only the latest foreground request in this document visit belongs in the pane.
// Do not send the question, excerpts, filenames or tab identity as trace metadata.
const actions: Record<string, string> = {
  "/api/chat": "Conversation",
  "/api/private/plan": "Plan lessons",
  "/api/private/research": "Research public headings",
  "/api/scholarship/resolve": "Look up reference",
  "/api/scholarship/search": "Search papers",
  "/api/scholarship/check": "Check citation",
  "/api/investigate": "Ask about findings",
  "/api/compose": "Draft",
  "/api/transform": "Revision preview",
  "/api/outline": "Outline",
  "/api/docreview": "Manuscript review",
  "/api/factcheck": "Fact check",
  "/api/checks/ai": "Document checks",
  "/api/research": "Research",
  "/api/alignment": "Alignment",
  "/api/rewrite/parts": "Coordinated revision",
};
// Some endpoints serve multiple tools. Only associate unambiguous routes.
const destinations: Partial<Record<string, CapabilityId>> = {
  "/api/private/plan": "private",
  "/api/private/research": "private",
  "/api/scholarship/resolve": "sources",
  "/api/scholarship/search": "sources",
  "/api/scholarship/check": "sources",
  "/api/outline": "outline",
  "/api/docreview": "review",
  "/api/checks/ai": "checks",
  "/api/research": "research",
  "/api/alignment": "Outcomes",
  "/api/rewrite/parts": "Revisions",
};
export async function trackQuery<T>(
  url: string,
  body: unknown,
  signal: AbortSignal | undefined,
  run: (headers: Record<string, string>) => Promise<T>,
  context?: InvestigationContext,
) {
  const action = url.startsWith("/api/private/research/") ? "/api/private/research" : url;
  const label = actions[action];
  if (!label) return run({});
  const b = body as { instruction?: string; question?: string; messages?: { content: string }[] };
  const id = crypto.randomUUID();
  const question = b?.messages?.at(-1)?.content ?? b?.instruction ?? b?.question ?? label;
  // The full local analysis lives only in this tab. Only the author-approved
  // packet goes through run(), including the subset of results offered.
  const packet = url === "/api/investigate" && context ? (body as Packet) : undefined;
  const flow: RequestFlow = {
    kind: "request",
    id,
    label,
    question: question.slice(0, 1200),
    status: "running",
    investigation: url === "/api/investigate",
    capability: context?.check.capability ?? destinations[action],
    context,
    round: packet && {
      id,
      question,
      offered: packet.facts.map((f) => f.tool),
      limit: packet.limit ?? packet.facts.length,
    },
  };
  queryFlow.set({ current: flow });
  function finish(status: RequestFlow["status"], reply?: Interpretation) {
    if (queryFlow.get().current === flow)
      queryFlow.set({ current: { ...flow, status, round: flow.round && { ...flow.round, reply } } });
  }
  try {
    const value = await run({ "x-am-flow": id });
    finish("done", packet ? (value as Interpretation) : undefined);
    return value;
  } catch (error) {
    finish(signal?.aborted ? "aborted" : "error");
    throw error;
  }
}
