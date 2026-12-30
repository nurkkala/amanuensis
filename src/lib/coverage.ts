import { sectionRole, sectionTone } from "../../shared/sectionRoles";
import { marked, type Tokens } from "marked";
import { assessmentOf, levelOf, outcomesLevel } from "../../shared/curriculum";
import { stages, type Stage, type OutcomeLink } from "../../shared/workshop";
import { headingAttrs } from "../editor/markdown/lexer";
import { parseAttrs } from "./pandoc";
import { computeDocument } from "../../shared/quantities";
import { readFrontMatter } from "./frontmatter";
import type { Alignment } from "../../shared/schemas";
import { hash } from "./store";

export type Chapter = { id: string; title: string; body: string; order: number; audience: string; problem?: string };
export function chapterFromMarkdown(d: { id: string; markdown: string; order: number }): Chapter {
  let markdown = d.markdown,
    problem;
  try {
    markdown = computeDocument(markdown);
  } catch (error) {
    problem = String(error);
  }
  const { body, data } = readFrontMatter(markdown);
  return { id: d.id, order: d.order, body, title: String(data.title || d.id), audience: String(data.audience ?? ""), problem };
}
type Location = { role?: string; tone?: string; lessonId?: string; sectionId?: string; chapter: Chapter; lesson: string; section: string; heading: number };
export type Outcome = Location & { text: string };
export type Evidence = Location & { stage: Stage | null; text: string; stamp: string };
type Heading = {
  classes: string[];
  role: string;
  tone: string;
  id: string;
  title: string;
  depth: number;
  kind: string | null;
  stage: Stage | null;
  heading: number;
  assessment: boolean;
};
function headingOf(token: Tokens.Heading, heading: number): Heading {
  const { text, attrs } = headingAttrs(token.text);
  const parsed = parseAttrs(attrs);
  const { classes, id } = parsed;
  const purpose = assessmentOf(classes);
  const practice =
    classes.some((c) => ["practice", "exercise", "lab"].includes(c)) ||
    /^(?:lab|exercises?|practice|activity|worked practice)\b/i.test(text);
  return {
    classes,
    role: sectionRole(parsed),
    tone: sectionTone(parsed),
    title: text,
    id,
    depth: token.depth,
    kind: levelOf(text, classes),
    heading,
    assessment: !!purpose,
    stage:
      purpose === "unspecified"
        ? null
        : purpose === "formative"
          ? "Formative"
          : purpose === "summative"
            ? "Summative"
            : practice
              ? "Practice"
              : "Teaching",
  };
}
const plain = (s: string) => s.replace(/[*_`]/g, "").replace(/\s+/g, " ").trim();
export function extract(chapter: Chapter) {
  const outcomes: Outcome[] = [],
    evidence: Evidence[] = [];
  const owners: { chapter: Chapter; title: string; heading: number }[] = [];
  const parts: (Location & { depth: number; kind: string | null; classes: string[]; stamp: string; stage: Stage | null; text: string; outcomes: string[]; title: string })[] = [];
  const stack: Heading[] = [];
  let heading = -1,
    led = false;
  let chunks: string[] = [];
  function location(): Location {
    const lesson = stack.findLast((h) => h.kind === outcomesLevel());
    return {
      chapter,
      role: stack.at(-1)?.role,
      tone: stack.at(-1)?.tone,
      lessonId: lesson?.id || undefined,
      sectionId: stack.at(-1)?.id || undefined,
      heading,
      section: stack.map((h) => h.title).join(" › ") || "Opening",
      lesson: lesson
        ? stack
            .slice(0, stack.indexOf(lesson) + 1)
            .map((h) => h.title)
            .join(" › ")
        : chapter.title,
    };
  }
  function finish() {
    const text = chunks.join("\n\n").trim();
    chunks = [];
    const special = stack.findLast((h) => h.assessment || h.stage === "Practice");
    const stamp = hash(JSON.stringify([special?.stage, text]));
    const goals = outcomes.filter((o) => o.heading === heading).map((o) => o.text);
    if (text || goals.length || heading >= 0)
      parts.push({
        ...location(),
        depth: stack.at(-1)?.depth ?? 0,
        kind: stack.at(-1)?.kind ?? null,
        classes: stack.at(-1)?.classes ?? [],
        stamp,
        stage: special ? special.stage : "Teaching",
        text,
        outcomes: goals,
        title: stack.at(-1)?.title ?? "Opening",
      });
    if (!text) return;
    evidence.push({ ...location(), text, stage: special ? special.stage : "Teaching", stamp });
  }
  for (const token of marked.lexer(chapter.body)) {
    if (token.type === "space") continue;
    if (token.type === "heading") {
      finish();
      const h = headingOf(token as Tokens.Heading, ++heading);
      while (stack.length && stack.at(-1)!.depth >= h.depth) stack.pop();
      stack.push(h);
      if (h.kind === outcomesLevel()) owners.push({ chapter, title: location().lesson, heading });
      led = false;
      continue;
    }
    const under = /\b(outcomes|objectives)\b/i.test(stack.at(-1)?.title ?? "");
    if (token.type === "list" && (led || under) && !stack.some((h) => h.assessment)) {
      if (led) chunks.pop();
      for (const item of (token as Tokens.List).items) {
        const text = plain(item.text.split("\n")[0]);
        if (text) outcomes.push({ ...location(), text });
      }
      led = false;
      continue;
    }
    led = token.type === "paragraph" && /\b(able to|outcomes|objectives)\b[^.]*$/i.test(token.raw);
    if (token.type !== "html") chunks.push(token.raw.trim());
  }
  finish();
  return { parts, outcomes, evidence, empty: owners.filter((l) => !outcomes.some((o) => o.lesson === l.title)) };
}

export function linkFor(o: Outcome, e: Evidence, stage: Stage): OutcomeLink {
  return {
    owner: o.chapter.id,
    lessonId: o.lessonId,
    sectionId: e.sectionId,
    lesson: o.lesson,
    outcome: o.text,
    audience: o.chapter.audience,
    source: e.chapter.id,
    section: e.section,
    stamp: e.stamp,
    stage,
    order: o.chapter.order,
    sourceOrder: e.chapter.order,
  };
}
const sameOutcome = (l: OutcomeLink, o: Outcome) =>
  l.owner === o.chapter.id && (l.lessonId ? l.lessonId === o.lessonId : l.lesson === o.lesson) && l.outcome === o.text;
const sameSection = (l: OutcomeLink, e: Evidence) =>
  l.source === e.chapter.id && (l.sectionId ? l.sectionId === e.sectionId : l.section === e.section);
const stem = (w: string) => w.toLowerCase().replace(/s$/, "");
const stop = new Set(
  "the and for with from this that able will can using how explain identify describe understand know demonstrate compare apply design use define list analyze".split(
    " ",
  ),
);
function terms(text: string) {
  return new Set((text.match(/[\p{L}\d-]{3,}/gu) ?? []).map(stem).filter((t) => !stop.has(t)));
}
export function checkLinks(outcomes: Outcome[], evidence: Evidence[], links: OutcomeLink[]) {
  return links.map((link) => {
    const matches = outcomes.filter((o) => sameOutcome(link, o));
    const sources = evidence.filter((e) => sameSection(link, e));
    const outcome = matches.length === 1 ? matches[0] : undefined;
    const source = sources.length === 1 ? sources[0] : undefined;
    const changes: string[] = [];
    if (!outcome) changes.push(matches.length ? "Repeated outcome" : "Outcome changed or removed");
    if (!source) changes.push(sources.length ? "Repeated heading" : "Section moved or removed");
    if (outcome && outcome.chapter.audience !== link.audience) changes.push("Audience changed");
    if (source && source.stamp !== link.stamp) changes.push("Passage changed");
    if (source && outcome && (source.chapter.order !== link.sourceOrder || outcome.chapter.order !== link.order))
      changes.push("Chapter order changed");
    return { link, outcome, source, changes };
  });
}
export function coverage(chapters: Chapter[], links: OutcomeLink[]) {
  const extracted = chapters
    .slice()
    .sort((a, b) => a.order - b.order)
    .map(extract);
  const outcomes = extracted.flatMap((c) => c.outcomes),
    evidence = extracted.flatMap((c) => c.evidence);
  const words = evidence.map((e) => terms(e.text));
  const checked = checkLinks(outcomes, evidence, links);
  const current = checked.filter((c) => !c.changes.length);
  const rows = outcomes.map((outcome) => {
    const linked = current.filter((c) => c.outcome === outcome);
    const gaps = stages.filter((s) => !linked.some((c) => c.link.stage === s));
    const keys = Array.from(terms(outcome.text));
    const suggestions = evidence
      .flatMap((source, i) => {
        if (!source.stage || !gaps.includes(source.stage)) return [];
        const shared = keys.filter((k) => words[i].has(k));
        if (!shared.length || shared.length < Math.min(2, keys.length)) return [];
        return [{ source, shared }];
      })
      .sort((a, b) => b.shared.length - a.shared.length);
    const warnings: string[] = [];
    if (/^(know|understand|learn|be familiar|appreciate)\b/i.test(outcome.text))
      warnings.push("Specify what learners will do to show this.");
    const assessed = linked.filter((c) => c.link.stage === "Formative" || c.link.stage === "Summative");
    if (assessed.length && gaps.includes("Teaching")) warnings.push("Assessed without confirmed teaching.");
    if (assessed.length && gaps.includes("Practice")) warnings.push("No confirmed practice before assessment.");
    for (const a of assessed) {
      const at = evidence.indexOf(a.source!);
      if (!gaps.includes("Teaching") && !linked.some((c) => c.link.stage === "Teaching" && evidence.indexOf(c.source!) <= at))
        warnings.push("Assessment precedes teaching in the reading order.");
      if (
        /^(diagnose|build|implement|debug|design|construct|resolve|configure|apply)\b/i.test(outcome.text) &&
        /\b(define|name|list|recall|identify)\b/i.test(a.source!.text) &&
        !/\b(diagnose|build|implement|debug|design|construct|resolve|configure|apply)\b/i.test(a.source!.text)
      )
        warnings.push("Check whether this task asks for recall when the outcome requires performance.");
    }
    return { outcome, linked, gaps, suggestions, warnings: [...new Set(warnings)] };
  });
  return {
    rows,
    evidence,
    empty: extracted.flatMap((x) => x.empty),
    changes: checked.filter((c) => c.changes.length),
    unmapped: evidence.filter((e) => e.stage !== "Teaching" && !current.some((c) => c.source === e)),
  };
}

// A saved model finding is only a lead. Both the learning outcome and
// the quoted text must still appear in this manuscript.
export function alignmentLead(report: Alignment | undefined, o: Outcome, stage: Stage, evidence: Evidence[]) {
  const norm = (s: string) => plain(s).toLowerCase();
  const matches = report?.outcomes.filter((x) => x.stated && norm(x.outcome) === norm(o.text));
  if (matches?.length !== 1) return;
  const item = matches[0];
  const quote = { Teaching: item.taught, Practice: item.practised, Formative: item.formative, Summative: item.summative }[stage];
  if (!quote?.trim()) return;
  const hits = evidence.filter((e) => e.chapter.id === o.chapter.id && norm(e.text).includes(norm(quote)));
  return { quote, source: hits.length === 1 ? hits[0] : undefined };
}
