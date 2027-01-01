import type { ReadName } from "../../shared/investigation";
import { available, ids, tools, type CapabilityId } from "./capabilities";
import { readNames } from "./queryFlow";

export type CheckId = "readiness" | "alignment" | "dependencies" | "writing" | "graph" | "evidence";

// Only these relationships describe results a check can actually produce.
// An entry in related is a way to explore the subject, never a recorded call.
interface Operation {
  checks: CheckId[];
  related: CapabilityId[];
  method: string;
  caution: string;
}
export const operations: Record<ReadName, Operation> = {
  findPrerequisites: {
    checks: ["readiness"],
    related: ["path", "Learner", "Reading"],
    method: "Start with Requires lines. Add terms from earlier teaching in the lesson and terms used in the task.",
    caution: "Declared requirements come from the author. Check inferred ones against the instructions.",
  },
  findDefinitions: {
    checks: ["readiness", "graph"],
    related: ["Atlas", "path"],
    method: "Use the term index to find passages that define the concept.",
    caution: "An informal explanation or a synonym can escape the index.",
  },
  findEarlierPractice: {
    checks: ["readiness"],
    related: ["graph", "Concept load", "Try a lab"],
    method:
      "Look for each term in a practice activity before the task. If there is a definition, require practice after the latest earlier definition.",
    caution: "A mention can be incidental. An exercise using different words can go undetected.",
  },
  checkOutcomeCoverage: {
    checks: ["readiness", "alignment"],
    related: ["Outcomes", "coverage", "overview", "Assessment quality"],
    method:
      "Compare learning outcomes with confirmed links to teaching, practice and assessment. Flag links that need review.",
    caution: "A missing link can mean the author has yet to confirm an existing activity.",
  },
  checkConceptLoad: {
    checks: ["readiness"],
    related: ["Concept load", "Debug"],
    method:
      "Take the terms still awaiting practice just before this task and count the ones it requires. Four or more suggest splitting the task.",
    caution:
      "This uses the same calculation as Concept load. The threshold is a writing prompt. It cannot measure student mastery.",
  },
  inspectPassage: {
    checks: ["readiness", "writing"],
    related: ["revise", "evidence"],
    method: "Collect the task and the material nested under it.",
    caution: "Review the excerpt for private material before sharing. Long results can be shortened.",
  },
  findAffectedPassages: {
    checks: ["dependencies", "graph"],
    related: ["impact", "Atlas"],
    method: "Look for sections connected by term use, requirements or confirmed links.",
    caution: "A shared term suggests a place to inspect. The passage may still stand on its own.",
  },
  compareVersions: {
    checks: ["dependencies"],
    related: ["impact", "Changes", "Replay"],
    method:
      "When a checkpoint is available, compare the selected material with it and trace potential effects of edits.",
    caution: "Changes outside the chosen comparison can still matter.",
  },
  checkEvidence: {
    checks: ["evidence"],
    related: ["All", "Sources", "sources", "research"],
    method: "Match claims and references in the selected passage to saved sources and annotations.",
    caution: "A saved source can still fail to support a claim. This check does no web research.",
  },
};
export const operationIds = Object.keys(operations) as ReadName[];
export function explain(read: ReadName, owner?: CapabilityId) {
  const op = operations[read];
  if (read === "inspectPassage" && owner === "writing")
    return {
      ...op,
      method: "Count words in prose sentences and flag those with 30 or more words.",
      caution: "Sentence length is only one clue to clarity.",
    };
  if (read === "findDefinitions" && owner === "readiness")
    return { ...op, method: "Find the last indexed definition of each possible prerequisite before this task." };
  if (read === "findAffectedPassages" && owner === "graph")
    return { ...op, method: "Collect uses and requirements of the chosen term from the index." };
  return op;
}

// Cross-category links for discovery. Topics are deliberately separate from
// operations so a semantic connection can never appear as execution evidence.
export const topics: Record<string, CapabilityId[]> = {
  "Passage edits": ["revise", "draft", "combine", "Revisions", "writing", "Memory"],
  "Review decisions": ["findings", "review", "margin", "checks", "Notes", "Memory"],
  "Reader perspectives": ["Profiles", "Reviewers", "Debate", "review", "Learner", "Try a lab"],
  "Claims and support": ["Contradictions", "Argument", "All", "evidence", "Preflight"],
  "Sources and citations": ["sources", "Sources", "research", "evidence", "Preflight"],
  "Quantitative claims": ["Variables", "Experiments", "Changes", "checks"],
  "Reading order": ["Reading", "path", "Learner", "Atlas", "Canvas", "Project", "outline"],
  "Practice and pacing": ["Concept load", "readiness", "Try a lab", "Debug", "Materials"],
  "Learning outcomes": ["overview", "alignment", "Outcomes", "coverage", "Assessment quality", "private"],
  "Course design": ["private", "Canvas", "Materials", "Debug", "overview", "outline"],
  "Draft history": ["Branches", "Replay", "impact", "Changes", "Revisions", "dependencies"],
  Publication: ["Preflight", "Editions", "export", "Materials"],
  "Model exchanges": ["scenes", "research", "Reviewers", "revise", "draft", "Debate"],
};
export function relatedTools(read: ReadName, owner: CapabilityId | undefined, curriculum: boolean) {
  const op = operations[read];
  return [...op.checks, ...op.related].filter((k) => k !== owner && available(k, curriculum));
}
export function relationships(id: CapabilityId, curriculum: boolean) {
  const results = operationIds
    .filter((op) => operations[op].checks.some((k) => k === id))
    .map((op) => ({
      name: readNames[op],
      read: op as ReadName | undefined,
      peers: relatedTools(op, id, curriculum),
    }));
  const groups = Object.entries(topics)
    .filter(([, members]) => members.includes(id))
    .map(([name, members]) => ({
      name,
      read: undefined,
      peers: members.filter((k) => k !== id && available(k, curriculum)),
    }));
  return [...results, ...groups.filter((g) => g.peers.length)];
}
export function byCategory(curriculum: boolean, category: string) {
  return ids.filter((k) => available(k, curriculum) && tools[k].category === category);
}
