import type { Packet, ReadName } from "../../shared/investigation";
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

export interface LocalFlow {
  kind: "local";
  label: string;
  focus: string;
  question: string;
  facts: Packet["facts"];
  answer: string;
  recheck: boolean;
}
export interface RequestFlow {
  kind: "request";
  id: string;
  label: string;
  question: string;
  status: "running" | "done" | "error" | "aborted";
  investigation: boolean;
}
type Route = { kind: "route"; label: string; question: string };
export type QueryFlow = LocalFlow | RequestFlow | Route;
export const queryFlow = createStore<{ current?: QueryFlow }>({});

// Only the latest foreground request in this document visit belongs in the pane.
// Do not send the question, excerpts, filenames or tab identity as trace metadata.
const actions: Record<string, string> = {
  "/api/chat": "Conversation",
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
export async function trackQuery<T>(
  url: string,
  body: unknown,
  signal: AbortSignal | undefined,
  run: (headers: Record<string, string>) => Promise<T>,
) {
  const label = actions[url];
  if (!label) return run({});
  const b = body as { instruction?: string; question?: string; messages?: { content: string }[] };
  const id = crypto.randomUUID();
  const question = b?.messages?.at(-1)?.content ?? b?.instruction ?? b?.question ?? label;
  const flow: RequestFlow = {
    kind: "request",
    id,
    label,
    question: question.slice(0, 1200),
    status: "running",
    investigation: url === "/api/investigate",
  };
  queryFlow.set({ current: flow });
  function finish(status: RequestFlow["status"]) {
    if (queryFlow.get().current === flow) queryFlow.set({ current: { ...flow, status } });
  }
  try {
    const value = await run({ "x-am-flow": id });
    finish("done");
    return value;
  } catch (error) {
    finish(signal?.aborted ? "aborted" : "error");
    throw error;
  }
}
