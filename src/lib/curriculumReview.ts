import { course, type Course, type Step } from "./course";
import { demand } from "./teaching";
import { edition, type Book, type Part } from "./production";
import type { CourseChapter } from "../../shared/workshop";
import { levelsAboveOutcomes, outcomesLevel } from "../../shared/curriculum";
import { assessmentCoverage } from "./deskPaths";

export function workload(model: Course) {
  const waiting = new Set<string>(),
    encountered = new Set<string>();
  const practiced = new Set<string>();
  const links = model.checkedLinks.filter((c) => !c.changes.length);
  const practices = new Map<string, Set<string>>();
  for (const c of links) {
    if (c.link.stage !== "Practice" || !c.source) continue;
    const key = c.source.chapter.id + "-" + c.source.heading;
    const topics = practices.get(key) ?? new Set<string>();
    for (const t of links)
      if (t.outcome === c.outcome && t.link.stage === "Teaching" && t.source) {
        const def = model.steps.find((s) => s.heading === t.source!.heading && s.chapter.id === t.source!.chapter.id);
        for (const term of def?.defines.keys() ?? []) topics.add(term);
      }
    practices.set(key, topics);
  }
  return demand(model).map((row) => {
    const { step } = row;
    const fresh = [...new Set([...step.requires, ...step.mentions, ...step.defines.keys()])].filter(
      (t) => !encountered.has(t),
    );
    for (const t of fresh) {
      encountered.add(t);
      waiting.add(t);
    }
    const practice = new Set(practices.get(step.chapter.id + "-" + step.heading));
    if (step.stage === "Practice") for (const t of [...step.requires, ...step.mentions]) practice.add(t);
    const relieved = [...practice].filter((t) => waiting.has(t));
    for (const t of relieved) {
      waiting.delete(t);
      practiced.add(t);
    }
    return {
      ...row,
      fresh,
      relieved,
      pending: [...waiting],
      practiced: practiced.size,
      load: waiting.size + row.depth + row.density,
    };
  });
}

// A lesson heading often contains only outcomes. Start with the busiest
// teaching passage inside it, keeping the first one on a tie.
export function initialLoad(rows: ReturnType<typeof workload>, id: string, heading?: number) {
  const start = rows.findIndex(({ step }) => step.chapter.id === id && step.heading === heading);
  if (start < 0) return { index: 0 };
  const root = rows[start].step;
  if (!root.kind || ![outcomesLevel(), ...levelsAboveOutcomes()].some((k) => k === root.kind)) return { index: start };
  let index = start;
  for (let i = start + 1; i < rows.length; i++) {
    const { step, load } = rows[i];
    if (step.chapter.id !== id || step.depth <= root.depth) break;
    if (step.stage === "Teaching" && load > rows[index].load) index = i;
  }
  return { index, within: index !== start ? root.title : undefined };
}

export function faults(model: Course) {
  const issues: { step: Step; message: string }[] = [];
  const stack: Step[] = [],
    visited = new Set<Step>();
  function visit(s: Step) {
    if (visited.has(s)) return;
    visited.add(s);
    stack.push(s);
    for (const term of s.requires) {
      const defs = model.definitions.get(term);
      if (!defs?.length) continue;
      if (defs.length > 1) {
        issues.push({ step: s, message: "Ambiguous prerequisite “" + term + "” has several definitions." });
        continue;
      }
      const target = defs[0],
        first = stack.indexOf(target);
      if (first >= 0)
        issues.push({
          step: s,
          message:
            "Circular prerequisite · " +
            stack
              .slice(first)
              .concat(target)
              .map((x) => x.title)
              .join(" → "),
        });
      else visit(target);
    }
    stack.pop();
  }
  const used = new Set(model.steps.flatMap((s) => [...s.requires, ...s.mentions]));
  for (const s of model.steps) {
    visit(s);
    for (const term of s.defines.keys())
      if (!used.has(term))
        issues.push({ step: s, message: "No other section uses “" + term + "”. Check whether to reuse or remove it." });
  }
  const order = new Map(model.steps.map((s, i) => [s.key, i]));
  const links = model.checkedLinks.filter((c) => !c.changes.length);
  for (const row of assessmentCoverage(model).rows) {
    const relevant = links.filter(
      (c) =>
        c.outcome?.chapter.id === row.step.chapter.id &&
        c.outcome.heading === row.step.heading &&
        c.outcome.text === row.text,
    );
    if (!row.links.length && relevant.some((c) => c.link.stage === "Teaching"))
      issues.push({ step: row.step, message: "Taught without a confirmed assessment · " + row.text });
    for (const link of row.links) {
      const target = model.steps.find(
        (s) => s.chapter.id === link.source!.chapter.id && s.heading === link.source!.heading,
      );
      if (!target) continue;
      const practice = relevant.filter((c) => c.link.stage === "Practice");
      if (
        practice.length &&
        !practice.some((c) =>
          model.steps.some(
            (s) =>
              s.chapter.id === c.source!.chapter.id &&
              s.heading === c.source!.heading &&
              order.get(s.key)! < order.get(target.key)!,
          ),
        )
      )
        issues.push({ step: target, message: "Assessment before confirmed practice · " + row.text });
    }
  }
  return issues;
}

const levels = [
  ["Recall", /\b(list|name|recall|identify|label|define|state)\b/i],
  ["Explain", /\b(describe|summarize|explain|illustrate|interpret|classify)\b/i],
  ["Apply", /\b(run|solve|execute|apply|implement|write|draw|calculate|use|demonstrate|construct)\b/i],
  ["Analyze", /\b(analyze|compare|contrast|diagnose|debug|distinguish|test|counterexample|differentiate)\b/i],
  ["Evaluate", /\b(justify|evaluate|assess|defend|critique|recommend|prove)\b/i],
  ["Create", /\b(design|create|invent|develop|synthesize|compose)\b/i],
] as const;
export function reasoning(text: string) {
  const clean = text.replace(/^(\x60{3,}|~{3,})[^\n]*\n[\s\S]*?^\1.*$/gm, "").replace(/\x60[^\x60]+\x60/g, "");
  const rank = levels.findLastIndex(([, pattern]) => pattern.test(clean));
  return { rank, level: levels[rank]?.[0] ?? "Unclear", verb: levels[rank]?.[1].exec(clean)?.[0] ?? "" };
}
export function assessmentFit(outcome: string, task: string) {
  const goal = reasoning(outcome),
    actual = reasoning(task);
  const words = (s: string) =>
    [...new Set(s.toLowerCase().match(/[\p{L}]{4,}/gu) ?? [])].filter(
      (w) =>
        !/^(with|that|from|their|your|this|which|each|what|will|able|using|given|into|have|students)$/.test(w) &&
        !levels.some(([, p]) => p.test(w)),
    );
  const given = words(task),
    shared = words(outcome).filter((w) => given.includes(w));
  const prompts: string[] = [];
  if (goal.rank < 0 || actual.rank < 0)
    prompts.push("Specify the observable action and the product the learner submits.");
  else if (actual.rank < goal.rank)
    prompts.push(
      "The prompt may ask for less reasoning than the outcome. Ask the learner to " +
        goal.verb.toLowerCase() +
        " and provide evidence.",
    );
  else if (actual.rank > goal.rank) prompts.push("Check whether the extra reasoning has been taught and practiced.");
  if (!shared.length) prompts.push("No matching content words. Check the topic and any synonyms.");
  if (!/\b(criteria|rubric|points?|correct|must|include|at least|credit|expected|score)\b/i.test(task))
    prompts.push("Make the criteria for a successful response explicit.");
  return { goal, actual, shared, prompts };
}

export function trialText(book: Book, target: Part, prior: CourseChapter[], order: number) {
  if (!book.parts.includes(target)) throw Error("Choose a task in this manuscript.");
  const earlier = prior.filter((c) => c.order < order).sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  const prefix = book.wrap(
    book.parts
      .slice(0, target.end)
      .map((p) => p.text)
      .join(""),
  );
  const through = edition(prefix, "Student");
  const preceding = edition(
    book.wrap(
      book.parts
        .slice(0, target.index)
        .map((p) => p.text)
        .join(""),
    ),
    "Student",
  );
  if (through === preceding) throw Error("This task is hidden from the student edition.");
  return [...earlier.map((d) => edition(d.markdown, "Student")), through].join("\n\n");
}
export function sequence(book: Book, id: string) {
  const model = course([{ id, order: 0, markdown: book.wrap(book.parts.map((p) => p.text).join("")), links: [] }]);
  const offset = book.parts[0]?.depth ? 0 : 1;
  const lessonOf = (step: Step) =>
    book.lessons.find((l) => l.index <= step.heading + offset && l.end > step.heading + offset);
  const edges = new Map<string, { from: Part; to: Part; terms: Set<string> }>();
  for (const step of model.steps) {
    const to = lessonOf(step);
    if (!to) continue;
    for (const term of step.requires) {
      const def = model.definitions.get(term)?.[0],
        from = def && lessonOf(def);
      if (!from || from === to) continue;
      const key = from.index + "-" + to.index;
      const edge = edges.get(key) ?? { from, to, terms: new Set<string>() };
      edge.terms.add(term);
      edges.set(key, edge);
    }
  }
  return [...edges.values()];
}
