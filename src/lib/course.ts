import { chapterFromMarkdown, checkLinks, extract } from "./coverage";
import type { CourseChapter, OutcomeLink } from "../../shared/workshop";

export type Step = ReturnType<typeof extract>["parts"][number] & {
  key: string;
  defines: Map<string, string>;
  requires: string[];
  mentions: string[];
  misconceptions: string[];
};
const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");
const visible = (s: string) => s.replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1.*$/gm, "").replace(/\*\*/g, "");
const terms = (s: string) => s.split(/[,;]/).map(normalize).filter(Boolean);
export function course(chapters: CourseChapter[]) {
  const repeats = new Map<string, number>();
  const steps: Step[] = [];
  const definitions = new Map<string, Step[]>();
  const links = chapters.flatMap((d) => d.links);
  const extracted: ReturnType<typeof extract>[] = [];
  for (const d of chapters.slice().sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))) {
    const chapter = chapterFromMarkdown(d);
    const content = extract(chapter);
    extracted.push(content);
    for (const p of content.parts) {
      const path = JSON.stringify([d.id, p.sectionId || p.section]);
      const n = repeats.get(path) ?? 0;
      repeats.set(path, n + 1);
      const step: Step = { ...p, key: path + n, defines: new Map(), requires: [], mentions: [], misconceptions: [] };
      steps.push(step);
      for (const line of visible(p.text).split("\n")) {
        const match = line.trim().match(/^(?:[-*+] )?([\p{L}][\p{L}\d -]{0,60}?)(?: means | is defined as |:\s+)(.+)$/iu);
        if (!match) continue;
        const term = normalize(match[1]),
          meaning = match[2].trim();
        if (["requires", "prerequisites"].includes(term)) {
          step.requires.push(...terms(meaning));
          continue;
        }
        if (["misconception", "common misconception"].includes(term)) {
          step.misconceptions.push(meaning);
          continue;
        }
        if (
          p.stage !== "Teaching" ||
          /^(example|note|answer|feedback|solution|learning outcomes?|self-check|warning|hint|goal|outcomes?)$/.test(term)
        )
          continue;
        step.defines.set(term, meaning);
        definitions.set(term, [...(definitions.get(term) ?? []), step]);
      }
    }
  }
  // Index terms once so a phrase can be traced across chapters.
  const width = Math.min(12, Math.max(1, ...[...definitions.keys()].map((k) => k.split(" ").length)));
  for (const s of steps) {
    const words =
      visible(s.text)
        .toLowerCase()
        .match(/[\p{L}\d-]+/gu) ?? [];
    const seen = new Set<string>();
    for (let i = 0; i < words.length; i++) {
      let phrase = "";
      for (let j = i; j < Math.min(words.length, i + width); j++) {
        phrase += (phrase ? " " : "") + words[j];
        if (definitions.has(phrase) && !s.defines.has(phrase) && !s.requires.includes(phrase)) seen.add(phrase);
      }
    }
    s.mentions = [...seen];
  }
  const checkedLinks = checkLinks(
    extracted.flatMap((c) => c.outcomes),
    extracted.flatMap((c) => c.evidence),
    links,
  );
  const currentLinks = checkedLinks
    .filter((c) => !c.changes.length)
    .map((c) => ({ ...c.link, lesson: c.outcome!.lesson, section: c.source!.section }));
  return { steps, definitions, links, currentLinks, checkedLinks };
}
export type Course = ReturnType<typeof course>;
export function simulate(model: Course, index: number, prior: string) {
  const known = new Set(terms(prior));
  const seen = new Map<string, Step>(),
    gaps = new Map<string, { step: Step; explicit: boolean }>();
  const misconceptions: { step: Step; text: string }[] = [];
  const path = model.steps.slice(0, index + 1);
  for (const step of path) {
    for (const term of [...step.requires, ...step.mentions]) {
      if (!known.has(term) && !seen.has(term) && (!gaps.has(term) || (step.requires.includes(term) && !gaps.get(term)?.explicit)))
        gaps.set(term, { step, explicit: step.requires.includes(term) });
    }
    for (const term of step.defines.keys()) seen.set(term, step);
    for (const text of step.misconceptions) misconceptions.push({ step, text });
  }
  const challenges = [...gaps].map(([term, g]) => ({
    ...g,
    term,
    definition: model.definitions.get(term)?.[0],
    later: seen.has(term),
  }));
  const progress = path.flatMap((step) =>
    step.outcomes.map((outcome) => {
      const matches = model.currentLinks.filter(
        (l) => l.owner === step.chapter.id && l.lesson === step.lesson && l.outcome === outcome,
      );
      const stages = matches
        .filter((l) => path.some((p) => p.chapter.id === l.source && p.section === l.section && p.stamp === l.stamp))
        .map((l) => l.stage);
      return { step, outcome, stages: [...new Set(stages)] };
    }),
  );
  return { known, seen, challenges, misconceptions, progress, path };
}
type Impact = { step: Step; reason: string; via: Step };
type Change = { before?: Step; after?: Step; reasons: string[]; impacts: Impact[] };
export function edges(model: Course) {
  const out = new Map<string, Impact[]>();
  function add(from: Step, to: Step, reason: string) {
    if (from === to) return;
    const list = out.get(from.key) ?? [];
    if (!list.some((x) => x.step === to && x.reason === reason)) list.push({ step: to, reason, via: from });
    out.set(from.key, list);
  }
  for (const s of model.steps) {
    for (const term of [...s.requires, ...s.mentions])
      for (const def of model.definitions.get(term) ?? [])
        add(def, s, (s.requires.includes(term) ? "Requires " : "Mentions ") + term);
  }
  const grouped = new Map<string, { link: OutcomeLink; source: Step }[]>();
  for (const link of model.links) {
    const source = model.steps.find(
      (s) => s.chapter.id === link.source && (link.sectionId ? s.sectionId === link.sectionId : s.section === link.section),
    );
    const target = model.steps.find(
      (s) =>
        s.chapter.id === link.owner &&
        (link.lessonId ? s.lessonId === link.lessonId : s.lesson === link.lesson) &&
        s.outcomes.includes(link.outcome),
    );
    if (!source || !target) continue;
    add(target, source, link.stage + " for " + link.outcome);
    const k = JSON.stringify([link.owner, link.lesson, link.outcome]);
    grouped.set(k, [...(grouped.get(k) ?? []), { link, source }]);
  }
  for (const links of grouped.values())
    for (const a of links)
      for (const b of links) {
        if (
          (a.link.stage === "Teaching" && b.link.stage !== "Teaching") ||
          (a.link.stage === "Practice" && ["Formative", "Summative"].includes(b.link.stage))
        )
          add(a.source, b.source, "Shared learning outcome · " + a.link.outcome);
      }
  return out;
}
export function changes(before: Course, after: Course): Change[] {
  const old = new Map(before.steps.map((s) => [s.key, s])),
    now = new Map(after.steps.map((s) => [s.key, s]));
  const a = edges(before),
    b = edges(after);
  const out: Change[] = [];
  const order = (model: Course) => model.steps.filter((s) => old.has(s.key) && now.has(s.key)).map((s) => s.key);
  const positions = (m: Course) => new Map(order(m).map((key, i) => [key, i]));
  const previous = positions(before),
    next = positions(after);
  function associated(c: Course, p: Step) {
    return JSON.stringify(
      c.links.filter((l) => l.source === p.chapter.id && (l.sectionId ? l.sectionId === p.sectionId : l.section === p.section)),
    );
  }
  for (const key of new Set([...old.keys(), ...now.keys()])) {
    const first = old.get(key),
      last = now.get(key),
      reasons: string[] = [];
    if (!first || !last) reasons.push(first ? "Removed" : "Added");
    else {
      if (first.section !== last.section) reasons.push("Heading or parent changed");
      if (first.text !== last.text) reasons.push("Passage changed");
      if (first.stage !== last.stage) reasons.push("Activity type changed");
      if (first.chapter.audience !== last.chapter.audience) reasons.push("Audience changed");
      if (first.chapter.order !== last.chapter.order || previous.get(key) !== next.get(key))
        reasons.push("Reading order changed");
      if (JSON.stringify(first.outcomes) !== JSON.stringify(last.outcomes)) reasons.push("Learning outcomes changed");
      if (associated(before, first) !== associated(after, last)) reasons.push("Outcome links changed");
    }
    if (!reasons.length) continue;
    const impacts: Impact[] = [],
      visited = new Set([key]);
    const queue = [key];
    for (let i = 0; i < queue.length; i++)
      for (const impact of [...(b.get(queue[i]) ?? []), ...(a.get(queue[i]) ?? [])]) {
        const k = impact.step.key;
        if (visited.has(k)) continue;
        visited.add(k);
        queue.push(k);
        if (now.has(k)) impacts.push({ ...impact, step: now.get(k)! });
      }
    out.push({ before: first, after: last, reasons, impacts });
  }
  return out;
}
