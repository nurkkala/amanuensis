import { edges, type Course, type Step } from "./course";

export function assessmentCoverage(model: Course) {
  const links = model.checkedLinks.filter(
    (l) => !l.changes.length && (l.link.stage === "Formative" || l.link.stage === "Summative"),
  );
  const same = (s: Step, loc?: { chapter: { id: string }; heading: number }) =>
    s.chapter.id === loc?.chapter.id && s.heading === loc.heading;
  const rows = model.steps.flatMap((step) =>
    step.outcomes.map((text) => ({
      step,
      text,
      links: links.filter((l) => same(step, l.outcome) && l.outcome?.text === text),
    })),
  );
  const tests = model.steps.filter(
    (s) =>
      s.stage === "Formative" || s.stage === "Summative" || s.stage === null || links.some((l) => same(s, l.source)),
  );
  return {
    tests,
    rows,
    missing: rows.filter((r) => !r.links.length),
    forTest: (test: Step) => rows.filter((r) => r.links.some((l) => same(test, l.source))),
  };
}

type Connection = { from: Step; to: Step; label: string; inferred: boolean };
export function pathways(model: Course, root: Step, before?: Course) {
  const current = new Map(model.steps.map((s) => [s.key, s]));
  const order = new Map(model.steps.map((s, i) => [s.key, i]));
  const distance = new Map([[root.key, 0]]);
  const queue = [root];
  const routes = new Map<string, Connection>();
  const missing: string[] = [];
  const graphs = before ? [edges(model), edges(before)] : [];
  function connect(from: Step, to: Step, label: string, inferred: boolean) {
    if (from.key === to.key) return;
    const dependency = before ? to : from;
    const anchor = before ? from : to;
    if (!distance.has(dependency.key)) {
      distance.set(dependency.key, distance.get(anchor.key)! + 1);
      queue.push(dependency);
    }
    const key = JSON.stringify([from.key, to.key]);
    const route = routes.get(key);
    if (!route || (route.inferred && !inferred)) routes.set(key, { from, to, label, inferred });
  }
  for (const step of queue) {
    if (before) {
      for (const graph of graphs)
        for (const edge of graph.get(step.key) ?? []) {
          connect(step, current.get(edge.step.key) ?? edge.step, edge.reason, edge.reason.startsWith("Mentions"));
        }
    } else {
      for (const term of [...step.requires, ...step.mentions]) {
        const defs = model.definitions.get(term) ?? [];
        const def = defs.find((d) => d !== step);
        if (!def) {
          if (!defs.length) missing.push(term);
          continue;
        }
        const late = order.get(def.key)! > order.get(step.key)!;
        const explicit = step.requires.includes(term);
        connect(def, step, (late ? "Defined later · " : explicit ? "Required · " : "Mentioned · ") + term, !explicit);
      }
    }
  }
  const steps = before ? queue : queue.sort((a, b) => order.get(a.key)! - order.get(b.key)!);
  return {
    steps,
    routes: [...routes.values()],
    distance,
    missing: [...new Set(missing)],
    current,
  };
}
