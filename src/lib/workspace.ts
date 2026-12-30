import type { Editor } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { levelsAboveOutcomes, outcomesLevel } from "../../shared/curriculum";
import type { DocReview } from "../../shared/schemas";
import type { Desk } from "../../shared/workshop";
import { picked, pickedRuns } from "../editor/picks";
import { sections } from "./outline";
import { app, docContext, documentSignal } from "./app";
import { call } from "./api";
import { readFrontMatter } from "./frontmatter";
import { uid } from "./store";

export type Range = { from: number; to: number };
export type Target = Range & { title: string };
export function manuscript(doc: Node) {
  const headings = sections(doc);
  const paragraphs: Target[] = [];
  doc.forEach((node, from) => {
    if (node.type.name === "paragraph" && node.textContent.trim())
      paragraphs.push({ from, to: from + node.nodeSize, title: node.textContent });
  });
  const lessons = headings.filter((h) => h.kind === outcomesLevel()).map((h) => ({ from: h.pos, to: h.end, title: h.title }));
  return { headings, paragraphs, lessons };
}
export function contextAt(editor: Editor, model: ReturnType<typeof manuscript>) {
  const { from, to, empty } = editor.state.selection;
  const path = model.headings.filter((h) => h.pos <= from && h.end > from);
  const current = path.at(-1);
  const paragraph = model.paragraphs.find((p) => p.from <= from && p.to > from);
  const pickedBlocks = picked(editor.state).apart;
  const runs = pickedRuns(editor.state);
  const ranges: Record<string, Range[]> = {};
  if (runs.length) ranges.Selection = runs;
  else if (pickedBlocks.length) ranges.Selection = pickedBlocks;
  else if (!empty) ranges.Selection = [{ from, to }];
  if (paragraph) ranges.Paragraph = [paragraph];
  for (const [label, h] of [
    ["Section", current],
    ["Lesson", path.findLast((h) => h.kind === outcomesLevel())],
    ["Unit", path.findLast((h) => h.kind === levelsAboveOutcomes()[0])],
  ] as const)
    if (h) ranges[label] = [{ from: h.pos, to: h.end }];
  ranges.Document = [{ from: 0, to: editor.state.doc.content.size }];
  return { path, current, heading: current ? model.headings.indexOf(current) : -1, ranges, paragraph, from, to };
}
export function combineRanges(items: Target[]) {
  const sorted = items.slice().sort((a, b) => a.from - b.from);
  if (sorted.length < 2 || sorted.some((item, i) => i > 0 && sorted[i - 1].to > item.from)) return [];
  return sorted.map(({ from, to }) => ({ from, to }));
}
export async function deskFor(id: string, inspect = false) {
  return call<Desk>("POST", "/api/workshop/" + id, { op: inspect ? "inspect" : "list" }, documentSignal());
}
export function projectText(markdown: string, desk: Desk) {
  return [{ order: desk.order, markdown }, ...desk.members]
    .sort((a, b) => a.order - b.order)
    .map((d) => {
      const { body, data } = readFrontMatter(d.markdown);
      return "# " + String(data.title || "Untitled") + "\n\n" + body;
    })
    .join("\n\n");
}
export async function requestReview(markdown: string, scope: string, backend: string, reviewer: string, instruction: string) {
  const id = uid(),
    signal = documentSignal();
  const title = (reviewer || "Suggestions") + " · " + scope;
  const focus =
    "Scope: " + scope + ". Assess only the supplied material. Identify each issue by an exact heading when possible. " + instruction;
  app.set((s) => ({
    tab: "review",
    research: [{ id, title, kind: "docreview", passage: "", anchor: null, status: "running" }, ...s.research],
  }));
  try {
    const review = await call<DocReview>(
      "POST",
      "/api/docreview",
      { markdown, backend, reviewer: reviewer || undefined, context: docContext(), focus },
      signal,
    );
    if (!signal.aborted) app.set((s) => ({ research: s.research.map((r) => (r.id === id ? { ...r, status: "done", review } : r)) }));
  } catch (err) {
    if (!signal.aborted)
      app.set((s) => ({ research: s.research.map((r) => (r.id === id ? { ...r, status: "error", error: String(err) } : r)) }));
  }
}
