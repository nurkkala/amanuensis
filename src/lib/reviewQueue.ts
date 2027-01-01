import type { Passage } from "./evidenceMap";
import type { CheckFinding } from "../../shared/checks";
import type { Annotation } from "../editor/annotations";
import type { ResearchItem } from "./app";
import type { coverage } from "./coverage";
import type { Course } from "./course";
import type { SectionInfo } from "./outline";
import { hash } from "./store";

export type Finding = { source: string; title: string; detail: string; pos?: number; key: string; heading?: number };
export function reviewQueue(
  id: string,
  headings: SectionInfo[],
  checks: CheckFinding[],
  annotations: Annotation[],
  reports: ResearchItem[],
  map?: ReturnType<typeof coverage>,
  model?: Course,
  passages: Passage[] = [],
) {
  const list: Finding[] = [];
  function add(source: string, title: string, detail: string, pos?: number, heading?: number) {
    const key = hash(JSON.stringify([source, title, detail, pos]));
    if (!seen.has(key)) {
      seen.add(key);
      list.push({ source, title, detail, pos, key, heading });
    }
  }
  const seen = new Set<string>();
  for (const p of passages)
    if (p.attention && !p.claimId)
      add(
        "Evidence",
        p.title,
        p.links
          .filter((l) => l.attention)
          .map((l) => l.name + " · " + l.status)
          .join(", "),
        p.pos,
      );
  for (const f of checks) add(f.author ? "AI checks" : "Checks", f.title, f.detail, f.places[0]?.from);
  for (const a of annotations) {
    if (a.withdrawn || (a.claim && a.confirmedAt && !a.fact)) continue;
    add(
      a.suggestion ? "Suggestion" : "Claim",
      a.text,
      a.suggestion?.explanation ?? a.fact?.result?.verdict ?? "Check this claim against its sources.",
      a.from,
    );
  }
  const locate = (name: string) => {
    const matches = headings.filter((h) => h.title.trim().toLowerCase() === name.trim().toLowerCase());
    return matches.length === 1 ? matches[0].pos + 1 : undefined;
  };
  for (const r of reports) {
    for (const f of r.review?.issues ?? [])
      add("Reviewer", f.issue, r.title + " · " + f.section + " · " + f.suggestion, locate(f.section));
    for (const f of r.alignment?.outcomes ?? []) if (f.gap) add("Alignment", f.outcome, f.gap, locate(f.lesson));
    for (const f of r.alignment?.orphans ?? []) add("Alignment", f.quote, f.problem);
    for (const f of r.alignment?.suggestions ?? []) add("Alignment", f.suggestion, r.title);
  }
  const position = (h: number) => (headings[h] ? headings[h].pos + 1 : undefined);
  for (const row of map?.rows ?? []) {
    const o = row.outcome;
    if (o.chapter.id !== id) continue;
    if (row.gaps.length || row.warnings.length)
      add(
        "Outcomes",
        o.text,
        [row.gaps.length ? "Unconfirmed stages · " + row.gaps.join(", ") : "", ...row.warnings].filter(Boolean).join(" "),
        position(o.heading),
        o.heading,
      );
  }
  for (const c of map?.changes ?? [])
    if (c.link.owner === id || c.link.source === id) {
      const h = c.source?.chapter.id === id ? c.source.heading : c.outcome?.chapter.id === id ? c.outcome.heading : undefined;
      add(
        "Outcomes",
        "Recheck " + c.link.stage + " · " + c.link.outcome,
        c.changes.join(", "),
        h === undefined ? undefined : position(h),
        h,
      );
    }
  if (model)
    for (const step of model.steps) {
      if (step.chapter.id !== id) continue;
      for (const term of new Set([...step.requires, ...step.mentions])) {
        const def = model.definitions.get(term)?.[0];
        if (!def || model.steps.indexOf(def) > model.steps.indexOf(step))
          add(
            "Reading",
            term + " · " + step.title,
            def ? "Introduced later in " + def.title : "Required here without a definition.",
            position(step.heading),
            step.heading,
          );
      }
    }
  // Unique findings follow the passage. Repeated findings retain location-specific keys.
  const keys = list.map((f) => hash(JSON.stringify([f.source, f.title, f.detail])));
  const unique = new Set<string>(),
    repeated = new Set<string>();
  for (const k of keys)
    if (unique.has(k)) repeated.add(k);
    else unique.add(k);
  list.forEach((f, i) => {
    if (!repeated.has(keys[i])) f.key = keys[i];
  });
  return list.sort((a, b) => (a.pos ?? Infinity) - (b.pos ?? Infinity));
}
