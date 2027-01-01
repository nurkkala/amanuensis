import { marked } from "marked";
import { nameHeadings } from "./publishedHeadings";
import { partLevels, levelsAboveOutcomes, levelOf, outcomesLevel } from "../../shared/curriculum";
import { headingAttrs } from "../editor/markdown/lexer";
import { parseAttrs } from "./pandoc";
import { readFrontMatter, writeFrontMatter } from "./frontmatter";
import { computeDocument } from "../../shared/quantities";
import type { Plan } from "../../shared/production";
import { hash } from "./store";
import { isPrivate, privateTitle, withoutAnswers, withoutComments, withoutPrivateBlocks } from "./studentText";

export type Part = {
  index: number;
  title: string;
  depth: number;
  kind: string | null;
  classes: string[];
  text: string;
  end: number;
  path: string;
};
export function partition(markdown: string) {
  const { source, body } = readFrontMatter(markdown);
  const parts: Part[] = [];
  const stack: Part[] = [];
  let at = 0,
    search = 0;
  const start = (title: string, depth: number, classes: string[]) => {
    while (stack.length && stack.at(-1)!.depth >= depth) stack.pop()!.end = parts.length;
    const part = {
      index: parts.length,
      title,
      depth,
      classes,
      kind: depth ? levelOf(title, classes) : null,
      text: "",
      end: 0,
      path: [...stack.map((h) => h.title), title].join(" › "),
    };
    parts.push(part);
    if (depth) stack.push(part);
  };
  for (const t of marked.lexer(body)) {
    const pos = body.indexOf(t.raw, search);
    if (pos >= 0) search = pos + t.raw.length;
    if (t.type !== "heading") continue;
    if (pos < 0) throw Error("Could not locate a section. Check Markdown headings.");
    if (!parts.length && body.slice(0, pos).trim()) start("Opening", 0, []);
    if (parts.length) parts.at(-1)!.text = body.slice(at, pos);
    if (parts.length) at = pos;
    const h = headingAttrs(t.text);
    start(h.text, t.depth, parseAttrs(h.attrs).classes);
  }
  if (!parts.length) start("Manuscript", 0, []);
  parts.at(-1)!.text += body.slice(at);
  for (const p of parts) if (!p.end) p.end = p.depth ? parts.length : p.index + 1;
  const wrap = (content: string) => writeFrontMatter(source, new Map(), content);
  const slice = (p: Part) =>
    parts
      .slice(p.index, p.end)
      .map((x) => x.text)
      .join("");
  return {
    parts,
    wrap,
    slice,
    lessons: parts.filter((p) => p.kind === outcomesLevel()),
    units: parts.filter((p) => p.kind === levelsAboveOutcomes()[0]),
  };
}
export function anchorHeadings(book: ReturnType<typeof partition>) {
  return book.wrap(
    book.parts
      .map((p) =>
        !p.depth
          ? p.text
          : p.text.replace(/^( {0,3}#{1,6} +)(.+)$/m, (line, lead, text) => {
              const h = headingAttrs(text);
              if (parseAttrs(h.attrs).id) return line;
              const tag = "#am-" + crypto.randomUUID();
              return lead + h.text + " " + (h.attrs ? h.attrs.replace("{", "{" + tag + " ") : "{" + tag + "}");
            }),
      )
      .join(""),
  );
}
export type Book = ReturnType<typeof partition>;
export const stamp = (s: string) => hash(s.trim());
export function validatePlan(plan: Plan, book: Book) {
  const seen = new Set<number>();
  for (const change of plan.edits) {
    if (!book.parts[change.index] || seen.has(change.index))
      throw Error("The plan has a missing or repeated section. Regenerate it.");
    seen.add(change.index);
  }
  return plan;
}
export function revised(book: Book, plan: Plan, selected: number[]) {
  validatePlan(plan, book);
  const proposals = new Map(plan.edits.filter((e) => selected.includes(e.index)).map((e) => [e.index, e.replacement]));
  return book.wrap(book.parts.map((p) => (proposals.has(p.index) ? proposals.get(p.index)!.trim() + "\n\n" : p.text)).join(""));
}
export function moveLesson(book: Book, lesson: Part, destination: Part, before?: Part) {
  if (!book.lessons.includes(lesson) || !book.units.includes(destination) || lesson.depth !== destination.depth + 1)
    throw Error("Choose a compatible unit.");
  const target = before?.index ?? destination.end;
  if (target <= destination.index || target > destination.end || (target > lesson.index && target < lesson.end))
    throw Error("Choose another position.");
  const blocks = book.parts.map((p) => p.text);
  const moved = blocks.splice(lesson.index, lesson.end - lesson.index);
  blocks.splice(target >= lesson.end ? target - moved.length : target, 0, ...moved);
  return book.wrap(
    blocks.map((s, i) => (i === blocks.length - 1 || s.endsWith("\n\n") ? s : s + (s.endsWith("\n") ? "\n" : "\n\n"))).join(""),
  );
}
export function minutes(book: Book, p: Part) {
  const explicit = p.text.match(/^(?:Duration|Time):\s*(\d+)\s*min/im);
  const reading = Math.ceil(
    book
      .slice(p)
      .replace(/<!--[^]*?-->/g, "")
      .split(/\s+/).length / 175,
  );
  const activities = book.parts
    .slice(p.index + 1, p.end)
    .reduce(
      (n, s) =>
        n +
        (Number(s.text.match(/^Duration:\s*(\d+)\s*min/im)?.[1]) ||
          (s.classes.includes("lab") ? 25 : s.classes.includes("assessment") ? 10 : 0)),
      0,
    );
  return { all: Number(explicit?.[1]) || reading + activities, estimate: reading + activities, explicit: !!explicit };
}
export const editions = ["Instructor", "Student", "Self-paced", "Accelerated", "Accessible", "LMS"] as const;
/** `unsure` is told about each passage the author should check before sharing the result. */
export function edition(markdown: string, mode: string, unsure?: (passage: string) => void) {
  // Comments go first, since one can contain headings.
  const teacher = mode === "Instructor";
  const source = withoutComments(computeDocument(markdown));
  const book = partition(teacher ? source : withoutPrivateBlocks(source, unsure));
  let skip = 0;
  return book.parts
    .map((p) => {
      if (p.index < skip) return "";
      const restricted =
        isPrivate(p.classes) ||
        privateTitle(p.title);
      if (
        (!teacher && restricted) ||
        (mode === "Accelerated" && p.classes.includes("optional")) ||
        (p.classes.includes("self-paced") && mode !== "Self-paced" && !teacher)
      ) {
        skip = p.end;
        return "";
      }
      let text = p.text;
      if (!teacher) text = withoutAnswers(text, unsure);
      if (mode === "Self-paced" && book.lessons.includes(p))
        text += "\n\n> Before you continue, explain the main idea in your own words and identify one question.\n\n";
      if (mode === "Accessible")
        text = text
          .replace(
            /^(#{1,6})\s+(.+)/,
            (_, marks: string, title: string) =>
              "#".repeat(Math.max(1, marks.length - (book.parts.find((h) => h.depth)?.depth ?? 1) + 1)) + " " + title,
          )
          .replace(/!\[([^\]]+)\]\(([^)]+)\)/g, "![$1]($2)\n\nImage description — $1");
      return text;
    })
    .join("")
    .trim();
}

/** Filter the edition before numbering so omitted sections leave no gaps. */
export function publishedEdition(markdown: string, mode: string, unsure?: (passage: string) => void) {
  const { data } = readFrontMatter(markdown);
  const parts = partLevels({ mode: String(data.mode ?? ""), level: String(data["curriculum-level"] ?? "") });
  return nameHeadings(edition(markdown, mode, unsure), parts);
}
