import { outcomesLevel } from "../../shared/curriculum";
import type { Packet, ReadName } from "../../shared/investigation";
import { buildAtlas, subtree, type Hit } from "./atlas";
import { changes, edges, type Course, type Step } from "./course";
import { workload } from "./curriculumReview";
import type { Passage } from "./evidenceMap";

export type Inquiry = "writing" | "readiness" | "alignment" | "dependencies";
export type Finding = { step: Step; label: string; detail: string; inferred?: boolean; outgoing?: boolean };
export type Report = {
  answer: string;
  next: string;
  findings: Finding[];
  gaps: string[];
  facts: Packet["facts"];
  practice?: string;
};
const unique = (terms: string[]) => Array.from(new Set(terms));
const same = (s: Step, loc?: { chapter: { id: string }; heading: number }) =>
  s.chapter.id === loc?.chapter.id && s.heading === loc.heading;
const clean = (text: string) =>
  text
    .replace(/^\x60\x60\x60[^\n]*\n[\s\S]*?^\x60\x60\x60.*$/gm, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s+/g, " ")
    .trim();

export function analyze(
  model: Course,
  root: Step,
  kind: Inquiry,
  options: {
    before?: Course;
    text?: string;
    scope?: Step[];
  } = {},
): Report {
  const { steps } = model;
  const group = options.scope ?? subtree(steps, root);
  const findings: Finding[] = [],
    gaps: string[] = [],
    facts: Packet["facts"] = [];
  function fact(tool: ReadName, lines: string[]) {
    const result = lines.join("\n") || "No matches in scope.";
    facts.push({ tool, result: result.length > 4000 ? result.slice(0, 3960) + " … (truncated)" : result });
  }
  const report = (answer: string, next: string, practice?: string) => ({
    answer,
    next,
    findings,
    facts,
    gaps,
    practice,
  });
  if (kind === "writing") {
    const passages =
      options.text !== undefined
        ? [{ step: root, text: options.text }]
        : group.map((step) => ({ step, text: step.text }));
    let sentences = 0;
    for (const { step, text } of passages) {
      const parts = clean(text)
        .split(/(?<=[.?!])\s+/)
        .filter(Boolean);
      sentences += parts.length;
      for (const sentence of parts) {
        const count = sentence.split(/\s+/).length;
        if (count >= 30) findings.push({ step, label: count + " words", detail: sentence, inferred: true });
      }
    }
    findings.sort((a, b) => parseInt(b.label) - parseInt(a.label));
    for (const f of findings) gaps.push(f.step.title + " · " + f.detail.slice(0, 50));
    fact(
      "inspectPassage",
      findings.length
        ? findings.map((f) => f.step.title + " · " + f.label + " · " + f.detail)
        : passages.map((p) => clean(p.text)),
    );
    return report(
      !sentences
        ? "I found no prose to check."
        : findings.length
          ? findings.length + " of " + sentences + " sentences reach 30 words. Length is one clue to clarity."
          : "I found no sentences of 30 words or more.",
      findings.length
        ? "Read the longest one aloud. Could you separate the claim from its explanation?"
        : "Read the first sentence in isolation. Does it tell the reader what to look for?",
    );
  }
  const atlas = kind !== "alignment" ? buildAtlas(steps) : undefined;
  const order = new Map(steps.map((step, i) => [step, i]));
  const at = order.get(root)!;
  const earlier = (s: Step) => order.get(s)! < at;
  const hits = (term: string) => atlas?.hits.get(term) ?? [];
  const valid = model.checkedLinks.filter((c) => !c.changes.length);
  if (kind === "dependencies" && atlas) {
    const targets = new Set(group);
    const graph = edges({ ...model, links: valid.map((c) => c.link) });
    const found = new Map<Step, Finding>();
    const add = (step: Step, label: string, detail: string, inferred: boolean) => {
      if (targets.has(step) || !order.has(step)) return;
      const prior = found.get(step);
      if (!prior || (!inferred && prior.inferred))
        found.set(step, { step, label, detail, inferred, outgoing: true });
    };
    for (const [term, defs] of atlas.definitions)
      if ([...defs.keys()].some((s) => targets.has(s)))
        for (const h of hits(term))
          if (h.relation !== "Defines")
            add(
              h.step,
              h.relation === "Uses" ? "Used by" : "Required by",
              term + " · " + h.snippet,
              h.relation === "Uses",
            );
    for (const s of group)
      for (const e of graph.get(s.key) ?? []) add(e.step, "Supports", e.reason, e.reason.startsWith("Mentions"));

    if (options.before) {
      const edits = changes(options.before, model).filter((c) => c.after && targets.has(c.after));
      const lines = edits.map((c) => c.after!.title + " · " + c.reasons.join(", "));
      fact("compareVersions", lines);
      for (const c of edits) for (const impact of c.impacts) add(impact.step, "Check again", impact.reason, true);
    }
    findings.push(...found.values());
    fact(
      "findAffectedPassages",
      findings.map((f) => f.step.title + " · " + f.detail),
    );
    return report(
      findings.length
        ? findings.length +
            (findings.length === 1 ? " other section" : " other sections") +
            " may depend on this material."
        : "I found no linked sections or uses of definitions outside this passage.",
      findings.length
        ? "Check the first dependency against your change."
        : "Check the wording of any renamed terms manually.",
    );
  }
  const lesson = steps
    .slice(0, at + 1)
    .findLast((s) => s.chapter.id === root.chapter.id && s.kind === outcomesLevel() && s.lesson === root.lesson);
  const owners = kind === "alignment" && group.some((s) => s.outcomes.length) ? group : lesson ? [lesson] : [root];
  const coverage: string[] = [];
  for (const owner of owners)
    for (const outcome of owner.outcomes) {
      const links = valid.filter((c) => same(owner, c.outcome) && c.outcome?.text === outcome);
      const stages = new Set(links.map((c) => c.link.stage));
      const missing = [
        !stages.has("Teaching") && "teaching",
        !stages.has("Practice") && "practice",
        !stages.has("Formative") && "formative assessment",
        !stages.has("Summative") && "summative assessment",
      ].filter(Boolean);
      const detail =
        kind === "readiness"
          ? outcome
          : outcome +
            " · " +
            (missing.length ? "No confirmed " + missing.join(", ") : "All four stages confirmed");
      coverage.push(detail);

      findings.push({ step: owner, label: "Outcome", detail });
      if (kind === "alignment" && missing.length) gaps.push(detail);
      for (const c of links) {
        const step = steps.find((s) => same(s, c.source));
        if (step && (kind === "alignment" || step === root || earlier(step))) {
          coverage.push(c.link.stage + " · " + step.section);
          findings.push({ step, label: c.link.stage, detail: outcome, outgoing: !earlier(step) });
        }
      }
    }
  if (!atlas) {
    fact("checkOutcomeCoverage", coverage);
    const count = owners.reduce((n, s) => n + s.outcomes.length, 0);
    const summary = !count
      ? "I found no learning outcomes here."
      : !gaps.length
        ? count === 1
          ? "This learning outcome has all four confirmed links."
          : "All " + count + " learning outcomes have all four confirmed links."
        : gaps.length +
          " of " +
          count +
          (count === 1 ? " learning outcome lacks" : " learning outcomes lack") +
          " at least one confirmed link.";
    return report(
      summary,
      !count
        ? "Add a learning outcome to the lesson or choose another passage."
        : gaps.length
          ? "Check the first missing link before adding material."
          : "Compare the task with the action the learning outcome asks students to perform.",
    );
  }
  // Earlier sibling topics provide context, never a declaration of the lab's requirements.
  const topics = lesson
    ? steps.slice(order.get(lesson)! + 1, at).filter((s) => s.stage === "Teaching" && s.lesson === root.lesson)
    : [];
  const direct = unique(group.flatMap((s) => s.requires));
  const terms = unique([
    ...direct,
    ...atlas.terms.filter((t) => [...(atlas.definitions.get(t)?.keys() ?? [])].some((s) => topics.includes(s))),
    ...atlas.terms.filter((t) => hits(t).some((h) => group.includes(h.step) && h.relation === "Uses")),
    ...topics.flatMap((s) => s.requires),
  ]);
  const requirements: string[] = [],
    definitions: string[] = [],
    practice: string[] = [];
  const proof: Finding[] = [];
  let candidate: string | undefined;
  let concern = "";
  for (const t of terms) {
    const inferred = !direct.includes(t);
    const origin = inferred
      ? topics.find((s) => s.requires.includes(t) || atlas.definitions.get(t)?.has(s))
      : undefined;
    const def = hits(t).findLast((h) => earlier(h.step) && h.relation === "Defines");
    const task = hits(t).findLast(
      (h) => earlier(h.step) && h.step.stage === "Practice" && (!def || order.get(h.step)! > order.get(def.step)!),
    );
    const source = inferred ? "Inferred" + (origin ? " from " + origin.title : " from wording") : "Declared";
    requirements.push(t + " · " + source);
    definitions.push(t + " · " + (def ? def.step.title + " · " + def.snippet : "No earlier definition"));
    practice.push(t + " · " + (task ? task.step.title + " · " + task.snippet : "No earlier practice match"));
    if (!def) {
      gaps.push(t + " · no earlier definition");
      concern ||= "I found no earlier definition for “" + t + "”.";
    }
    if (!task) {
      gaps.push(t + " · no earlier practice match");
      if (!concern && def) {
        concern =
          "I found a definition of “" + t + "” in “" + def.step.title + "”, but no earlier practice match.";
        candidate = t;
      }
    }
    proof.push({
      step: def?.step ?? origin ?? root,
      label: def ? "Defines" : "Check term",
      detail: t + " · " + source + " · " + (def?.snippet ?? "No earlier definition"),
      inferred,
    });
    if (task) proof.push({ step: task.step, label: "Practice", detail: t + " · " + task.snippet, inferred: true });
  }
  findings.unshift(...proof);
  const load = workload(model)[at - 1];
  fact("findPrerequisites", requirements);
  fact("findEarlierPractice", practice);
  fact("findDefinitions", definitions);
  fact("checkOutcomeCoverage", coverage);
  const pending = load?.pending ?? [];
  fact("inspectPassage", [root.title, ...group.map((s) => s.text)]);
  fact("checkConceptLoad", [
    "Terms awaiting practice before the task: " + (pending.join(", ") || "none detected"),
  ]);
  if (load && pending.length)
    findings.push({
      step: load.step,
      label: "Concept load",
      detail: "Still awaiting practice before this task · " + pending.join(", "),
      inferred: true,
    });
  return report(
    !terms.length
      ? "I couldn’t identify prerequisites for this task."
      : gaps.length
        ? concern
        : "I found an earlier definition and a practice match for each candidate term.",
    !terms.length
      ? "Add a Requires line naming what students should already know."
      : candidate
        ? "Consider a short exercise on “" + candidate + "” before the task."
        : gaps.length
          ? "Confirm the prerequisite and introduce it before the task."
          : "Read the earlier exercises to judge whether they prepare students for this task.",
    candidate,
  );
}

export function evidenceAnswer(items: Passage[]) {
  const gaps = items.filter((p) => p.attention || !p.links.length);
  const facts: Packet["facts"] = [
    {
      tool: "checkEvidence",
      result:
        items
          .map((p) => p.title + " · " + p.links.map((l) => l.name + " (" + l.status + ")").join(", "))
          .join("\n")
          .slice(0, 4000) || "No saved matches",
    },
  ];
  return {
    facts,
    answer: gaps.length + " of " + items.length + " saved evidence items need a closer look.",
    next: gaps.length
      ? "Compare the flagged claim with its source."
      : "Check the wording against the cited text before relying on it.",
  };
}
export function conceptAnswer(term: string, hits: Hit[]) {
  const def = hits.find((h) => h.relation === "Defines");
  const early = hits.find((h) => h.early);
  const facts: Packet["facts"] = ["findDefinitions", "findAffectedPassages"].map((tool) => ({
    tool: tool as ReadName,
    result:
      hits
        .filter((h) => (h.relation === "Defines") === (tool === "findDefinitions"))
        .map((h) => h.step.title + " · " + h.relation + " · " + h.snippet)
        .join("\n")
        .slice(0, 4000) || "No matches",
  }));
  return {
    facts,
    answer: def
      ? "“" + term + "” is defined in “" + def.step.title + "”. " + def.snippet
      : "No standalone definition found here.",
    next: early
      ? "Check the earlier use in “" + early.step.title + "”."
      : "Follow a passage to compare the wording.",
  };
}
