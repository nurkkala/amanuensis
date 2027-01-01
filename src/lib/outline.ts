import { leavingPassage } from "./navigation";
// The outline is the document's own headings: there is no separate outline to keep in
// sync. A planned section is a heading with a hidden intent note and nothing else yet.
import type { Editor, JSONContent } from "@tiptap/core";
import { Fragment, type Node as PMNode } from "@tiptap/pm/model";
import { counted } from "../../shared/counts";
import { activities,assessmentOf, betterWord, docLevel, isLevel, kindFromWord, kindWord, levelName, levelOf, levels, numberParts, outcomesLevel, partLevels, PURPOSES, topLevel, withoutPrefix, type Level } from "../../shared/curriculum";
import type { Outline, OutlineAction, OutlineGaps, OutlineOp, PlannedSection, Restructure } from "../../shared/schemas";
import { picked, tickBlocks } from "../editor/picks";
import { propose } from "./amanuensis";
import { api } from "./api";
import { app, bumpActivity, docContext, editorRef, toast } from "./app";
import { formatAttrs, parseAttrs } from "./pandoc";
import { keepBefore } from "./saving";
import { createStore, uid } from "./store";

export interface SectionInfo {
  /** Position before the heading. */
  pos: number;
  /** End of the section, subsections included. */
  end: number;
  /** End of the section's own text, before its first subsection. */
  bodyEnd: number;
  level: number;
  title: string;
  /** Curriculum: a course, unit, lesson or topic, from its class or its title. */
  kind: Level | null;
  /** Curriculum: set when the section is an assessment. */
  activity?:string;
  assessment: ReturnType<typeof assessmentOf>;
  intent: string;
  /** Position of the intent note, if there is one. */
  notePos: number | null;
  /** Words in the section's own text (not its subsections). */
  words: number;
}

const countWords = (s: string) => (s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;

const kindsOf = (heading: PMNode) => {
  const { classes } = parseAttrs(heading.attrs.pandocAttrs);
  return { kind: levelOf(heading.textContent, classes),activity:activities.find(k=>classes.includes(k)&&!isLevel(k)), assessment: assessmentOf(classes) };
};

/** Every section in the document, in order. */
export function sections(doc: PMNode): SectionInfo[] {
  const blocks: { pos: number; end: number; node: PMNode }[] = [];
  doc.forEach((node, pos) => blocks.push({ pos, end: pos + node.nodeSize, node }));
  const out: SectionInfo[] = [];
  blocks.forEach((b, i) => {
    if (b.node.type.name !== "heading") return;
    const level = b.node.attrs.level as number;
    let j = i + 1;
    let words = 0;
    let bodyEnd = b.end;
    let note: { pos: number; text: string } | null = null;
    let inBody = true;
    for (; j < blocks.length; j++) {
      const n = blocks[j].node;
      if (n.type.name === "heading") {
        if ((n.attrs.level as number) <= level) break;
        inBody = false;
      }
      if (!inBody) continue;
      bodyEnd = blocks[j].end;
      if (n.type.name === "sectionNote") {
        if (!note && j === i + 1) note = { pos: blocks[j].pos, text: n.attrs.text as string };
      } else if (n.type.name !== "rawBlock") words += countWords(n.textContent);
    }
    out.push({
      pos: b.pos,
      end: j > i + 1 ? blocks[j - 1].end : b.end,
      bodyEnd,
      level,
      title: b.node.textContent,
      ...kindsOf(b.node),
      intent: note?.text ?? "",
      notePos: note?.pos ?? null,
      words,
    });
  });
  return out;
}

function ed(): Editor {
  const e = editorRef.current;
  if (!e) throw new Error("The editor isn't ready.");
  return e;
}

/** The section whose heading is at `pos`, freshly computed. */
export function sectionAtHeading(pos: number): SectionInfo | undefined {
  return sections(ed().state.doc).find((s) => s.pos === pos);
}

function findExact(title: string): SectionInfo | undefined {
  return sections(ed().state.doc).find((s) => norm(s.title) === norm(title));
}

export function findSection(title: string): SectionInfo | undefined {
  const t = title.replace(/^#+\s*/, "").trim().toLowerCase();
  const all = sections(ed().state.doc);
  return all.find((s) => s.title.trim().toLowerCase() === t) ?? all.find((s) => s.title.toLowerCase().includes(t) || t.includes(s.title.toLowerCase()));
}

let arrival: Animation | undefined;
export function jumpToSection(pos: number, remember = true) {
  const editor = ed();
  if (remember && (editor.state.selection.from !== pos + 1 || !editor.state.selection.empty)) leavingPassage();
  // Tiptap’s focus command waits a frame and can steal the next keystroke
  // from the assistant or Contents. Focus the view synchronously instead.
  editor.commands.setTextSelection(pos + 1);
  editor.view.focus();
  requestAnimationFrame(() => {
    if (editor.isDestroyed || editor.state.selection.from !== pos + 1) return;
    const dom = editor.view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    dom.scrollIntoView({ block: "center", behavior: reduced ? "instant" : "smooth" });
    // Animate the rendered heading only. Do not add marks or undo history.
    arrival?.cancel();
    const highlight = {
      backgroundColor: "#ffea52",
      color: "#241d00",
      boxShadow: "0 0 0 6px #ffea52, -12px 0 0 6px #ce8e00",
    };
    arrival = dom.animate(
      [highlight, { ...highlight, offset: 0.72 }, reduced ? highlight : { backgroundColor: "transparent", color: "var(--ink)", boxShadow: "none" }],
      { id: "section-arrival", duration: reduced ? 1900 : 2600 },
    );
    arrival.onfinish = () => { arrival = undefined; };
  });
}

export function setIntent(headingPos: number, text: string) {
  const editor = ed();
  const s = sectionAtHeading(headingPos);
  if (!s) return;
  const heading = editor.state.doc.nodeAt(s.pos);
  const after = s.pos + (heading?.nodeSize ?? 0);
  const { tr } = editor.state;
  if (s.notePos !== null) {
    if (text.trim()) tr.setNodeMarkup(s.notePos, undefined, { text: text.trim() });
    else tr.delete(s.notePos, s.notePos + 1);
  } else if (text.trim()) {
    tr.insert(after, editor.schema.nodes.sectionNote.create({ text: text.trim() }));
  }
  editor.view.dispatch(tr);
}

export function renameSection(headingPos: number, title: string) {
  const editor = ed();
  const node = editor.state.doc.nodeAt(headingPos);
  if (!node || node.type.name !== "heading" || !title.trim()) return;
  const { tr } = editor.state;
  tr.replaceWith(headingPos + 1, headingPos + node.nodeSize - 1, editor.schema.text(title.trim()));
  editor.view.dispatch(tr);
}

/** Say what a section of curriculum material is. It's kept as a class on the heading: {.unit} */
export function setKind(headingPos: number, kind: string) {
  const editor = ed();
  const node = editor.state.doc.nodeAt(headingPos);
  if (node?.type.name !== "heading") return;
  const attrs = parseAttrs(node.attrs.pandocAttrs);
  const classes = [...attrs.classes.filter((c) => !kindClasses().includes(c)), ...classesFor(kind)];
  editor.view.dispatch(editor.state.tr.setNodeAttribute(headingPos, "pandocAttrs", formatAttrs({ ...attrs, classes })));
}
const kindClasses = (): string[] => [...levels(), ...activities,...PURPOSES, "assessment"];
const classesFor = (kind = ""): string[] => ((PURPOSES as readonly string[]).includes(kind) ? ["assessment", kind] : ((activities as readonly string[]).includes(kind)||isLevel(kind) && kind !== topLevel()) ? [kind] : []);

type Heads = { pos: number; level: number }[];
/** How many levels a section can go in (1) or out (-1) from where it is; 0 if it can't. `levels` are those of `heads`, in order. */
function step(levels: number[], at: number, dir: 1 | -1): number {
  const own = levels[at];
  if (dir === 1) {
    let deepest = own;
    for (let i = at + 1; i < levels.length && levels[i] > own; i++) deepest = Math.max(deepest, levels[i]);
    // It goes under the section before it, so there has to be one at its level or below.
    return at > 0 && levels[at - 1] >= own && deepest < 6 ? 1 : 0;
  }
  for (let i = at - 1; i >= 0; i--) if (levels[i] < own) return levels[i] - own; // to be a neighbor of the section it's in
  return 0;
}
export const canShift = (all: Heads, pos: number, dir: 1 | -1) => step(all.map((s) => s.level), all.findIndex((s) => s.pos === pos), dir) !== 0;

/** Make sections, with everything under them, part of the section before (1) or a neighbor of the one they're in (-1). */
export function shiftSections(positions: number[], dir: 1 | -1) {
  const editor = ed();
  const { doc, tr } = editor.state;
  const all = sections(doc);
  const now = all.map((s) => s.level);
  for (const pos of positions) {
    const at = all.findIndex((s) => s.pos === pos);
    const by = at < 0 ? 0 : step(now, at, dir);
    if (by) for (let i = at; i < all.length && all[i].pos < all[at].end; i++) now[i] += by;
  }
  if (all.every((s, i) => s.level === now[i])) return;
  const parts = partLevels(app.get().meta);
  const attrs = all.map((s) => parseAttrs(doc.nodeAt(s.pos)!.attrs.pandocAttrs));
  const partsAt = (level: (i: number) => number) => parts && numberParts(all.map((_, i) => ({ level: level(i),classes:attrs[i].classes, unnumbered: attrs[i].classes.includes("unnumbered") })), parts);
  const [before, after] = [partsAt((i) => all[i].level), partsAt((i) => now[i])];
  all.forEach((s, i) => {
    if (s.level === now[i]) return;
    tr.setNodeAttribute(s.pos, "level", now[i]);
    // {.lesson} goes with the level. A mark that said something else stays: the author chose it.
    const was = before?.[i]?.level;
    if (!was || !attrs[i].classes.includes(was)) return;
    const is = after?.[i]?.level;
    tr.setNodeAttribute(s.pos, "pandocAttrs", formatAttrs({ ...attrs[i], classes: attrs[i].classes.flatMap((c) => (c !== was ? [c] : is ? [is] : [])) }));
  });
  const { picks } = picked(editor.state);
  editor.view.dispatch(tr);
  if (picks.length) tickBlocks(editor, picks); // still ticked, to go further
}

/** Titles that call a level by another word, such as "Module 1: Pods" where that's a unit. */
export function otherWords(all: SectionInfo[]): { word: string; name: string; count: number }[] {
  const found = new Map<string, { word: string; name: string; count: number }>();
  for (const s of all) {
    const b = s.assessment ? null : betterWord(s.title);
    if (!b) continue;
    const word = b.word[0].toUpperCase() + b.word.slice(1).toLowerCase();
    const f = found.get(word) ?? { word, name: levelName(b.level), count: 0 };
    found.set(word, { ...f, count: f.count + 1 });
  }
  return [...found.values()];
}

/** Use the level's own name in those titles, and where the text refers to them ("see Module 2"). One step to undo. */
export function applyLevelName(word: string) {
  const editor = ed();
  const { tr } = editor.state;
  const edits: { from: number; to: number; text: string }[] = [];
  const renamed = new Map<string, string>(); // the parts' numbers, and the new name
  const same = (w: string) => w.toLowerCase() === word.toLowerCase();
  const number = String.raw`\s+(\d+(?:\.\d+)*|[ivxIVX]+|[a-zA-Z])(?![\p{L}\p{N}_])`;
  editor.state.doc.forEach((node, pos) => {
    if (node.type.name !== "heading" || kindsOf(node).assessment) return;
    const b = betterWord(node.textContent);
    if (!b || !same(b.word)) return;
    const at = node.textContent.indexOf(b.word);
    edits.push({ from: pos + 1 + at, to: pos + 1 + at + b.word.length, text: b.name });
    const n = new RegExp(`^${number}`, "u").exec(node.textContent.slice(at + b.word.length))?.[1];
    if (n) renamed.set(n.toLowerCase(), levelName(b.level));
  });
  editor.state.doc.descendants((node, pos, parent) => {
    if (!node.isText || !node.text || parent?.type.spec.code || node.marks.some((m) => m.type.spec.code)) return;
    for (const m of node.text.matchAll(new RegExp(`(?<![\\p{L}\\p{N}_])(${word})${number}`, "giu"))) {
      const name = renamed.get(m[2].toLowerCase());
      const from = pos + m.index;
      if (!name || edits.some((e) => e.from === from)) continue;
      edits.push({ from, to: from + m[1].length, text: m[1][0] === m[1][0].toUpperCase() ? name : name.toLowerCase() });
    }
  });
  if (!edits.length) return;
  for (const e of edits.sort((a, b) => b.from - a.from)) tr.insertText(e.text, e.from, e.to);
  editor.view.dispatch(tr);
}

/** The part of the curriculum a position is in, or the document itself. */
export function partAt(doc: PMNode, pos: number): { level: Level; section: SectionInfo | null } {
  const s = [...sections(doc)].reverse().find((x) => x.kind && x.pos <= pos && x.end >= pos);
  return { level: s?.kind ?? docLevel(app.get().meta.level), section: s ?? null };
}

const items = (list: PMNode) => list.children.map((li) => li.firstChild?.textContent.trim() ?? "").filter(Boolean);

/** The lesson a position is in (or that holds its topic), if the document has lessons. "Lesson" is whichever level has the outcomes. */
export function lessonAt(doc: PMNode, pos: number): SectionInfo | undefined {
  return [...sections(doc)].reverse().find((s) => s.kind === outcomesLevel() && s.pos <= pos && s.end >= pos);
}

/**
 * The outcomes of a part of the document, or of all of it: every list under a heading that
 * says so, or after "…will be able to:". Lessons own them, so a unit's are its lessons'.
 */
export function outcomesOf(doc: PMNode, part: SectionInfo | null): string[] {
  const from = part?.pos ?? 0;
  const to = part?.end ?? doc.content.size;
  const found: string[] = [];
  let under = false; // a heading such as "Learning outcomes" is open
  let led = false; // the last paragraph introduced a list of outcomes
  doc.forEach((node, pos) => {
    if (pos < from || pos >= to) return;
    if (node.type.name === "heading") {
      under = /\b(outcomes|objectives)\b/i.test(node.textContent) && !kindsOf(node).assessment;
      led = false;
    } else if (node.type.name === "paragraph") led = /\b(able to|outcomes|objectives)\b[^.]*$/i.test(node.textContent);
    else if (/^(bullet|ordered)List$/.test(node.type.name)) {
      if (under || led) found.push(...items(node));
      under = led = false;
    }
  });
  return [...new Set(found)];
}

/** Move a section (with everything under it) to just before `targetPos`, or to the end. */
export function moveSection(sectionPos: number, targetPos: number | "end") {
  const editor = ed();
  const s = sectionAtHeading(sectionPos);
  if (!s) return;
  const doc = editor.state.doc;
  const target = targetPos === "end" ? doc.content.size : targetPos;
  if (target >= s.pos && target <= s.end) return; // into itself: nothing to do
  const slice = doc.slice(s.pos, s.end);
  const { tr } = editor.state;
  tr.delete(s.pos, s.end);
  tr.insert(tr.mapping.map(target, target === doc.content.size ? 1 : -1), slice.content);
  editor.view.dispatch(tr.scrollIntoView());
}

/** Move several ranges of whole blocks, in their order, to just before `target`. */
export function moveRuns(runs: { from: number; to: number }[], targetPos: number | "end") {
  const editor = ed();
  const { doc, tr } = editor.state;
  const target = targetPos === "end" ? doc.content.size : targetPos;
  if (runs.some((r) => target > r.from && target < r.to) || (runs.length === 1 && (target === runs[0].from || target === runs[0].to))) return;
  const content = runs.reduce((all, r) => all.append(doc.slice(r.from, r.to).content), Fragment.empty);
  // First, while the places are still as they were; what goes in doesn't count as part of what comes out.
  const size = content.size;
  tr.insert(target, content);
  for (const r of [...runs].reverse()) tr.delete(r.from + (r.from >= target ? size : 0), r.to + (r.from >= target ? size : 0));
  editor.view.dispatch(tr.scrollIntoView());
}

export function deleteRuns(runs: { from: number; to: number }[], what: string) {
  const editor = ed();
  const { tr } = editor.state;
  keepBefore(`Before deleting ${what}`, runs.reduce((n, r) => n + r.to - r.from, 0));
  for (const r of [...runs].reverse()) tr.delete(r.from, r.to);
  editor.view.dispatch(tr);
}

export function deleteSection(sectionPos: number) {
  const editor = ed();
  const s = sectionAtHeading(sectionPos);
  if (!s) return;
  keepBefore(`Before deleting “${s.title}”`, s.end - s.pos);
  editor.view.dispatch(editor.state.tr.delete(s.pos, s.end));
}

/** Without # marks or, in curriculum material, "Unit 2:": the label beside the heading says that. */
function plainTitle(title: string): string {
  const text = title.replace(/^#+\s*/, "");
  return (app.get().meta.mode === "curriculum" && withoutPrefix(text)) || text;
}

function sectionNodes(items: PlannedSection[]): JSONContent[] {
  return items.flatMap((it) => [
    { type: "heading", attrs: { level: Math.min(6, Math.max(1, it.level)), pandocAttrs: formatAttrs({ id: "", classes: classesFor(it.kind), kv: [] }) }, content: [{ type: "text", text: plainTitle(it.title) }] },
    ...(it.intent.trim() ? [{ type: "sectionNote", attrs: { text: it.intent.trim() } }] : []),
  ]);
}

/** Insert planned sections (headings with intent notes) at a position. */
export function insertSections(at: number, items: PlannedSection[]) {
  if (!items.length) return;
  ed().chain().focus().insertContentAt(at, sectionNodes(items)).run();
}

// ------------------------------------------------------------------ Amanuensis on the outline

export type OutlinePlan =
  | {
      id: string;
      action: "propose" | "expand";
      status: "running" | "done" | "error";
      target?: number;
      targetTitle?: string;
      data?: Outline;
      error?: string;
      /** A revision requested from the proposal card is under way, or failed. */
      revising?: boolean;
      reviseError?: string;
      /** The author's revision requests so far, newest last. */
      requests?: string[];
    }
  | { id: string; action: "missing"; status: "running" | "done" | "error"; data?: OutlineGaps; error?: string }
  | { id: string; action: "restructure"; status: "running" | "done" | "error"; data?: Restructure; error?: string };

export const outlineStore = createStore<{ plan: OutlinePlan | null }>({ plan: null });

// A new document clears any plan made for the last one.
let lastDoc = app.get().docId;
app.subscribe(() => {
  const { docId } = app.get();
  if (docId !== lastDoc) {
    lastDoc = docId;
    ctl?.abort();
    outlineStore.set({ plan: null });
  }
});

let ctl: AbortController | null = null;

async function ask(action: OutlineAction, target?: SectionInfo, description = "") {
  ctl?.abort();
  const c = (ctl = new AbortController());
  const id = uid();
  const base = { id, action, status: "running" as const, target: target?.pos, targetTitle: target?.title };
  outlineStore.set({ plan: base as OutlinePlan });
  app.set({ tab: "outline" });
  bumpActivity("researching", 1);
  try {
    const data = await api.outline(docContext(), action, ed().getMarkdown(), description || app.get().meta.purpose, target?.title ?? "", c.signal);
    if (outlineStore.get().plan?.id === id) outlineStore.set({ plan: { ...base, status: "done", data } as OutlinePlan });
  } catch (err) {
    if (!c.signal.aborted && outlineStore.get().plan?.id === id) outlineStore.set({ plan: { ...base, status: "error", error: (err as Error).message } as OutlinePlan });
  } finally {
    bumpActivity("researching", -1);
  }
}

export const proposeOutline = (description = "") => ask("propose", undefined, description);

/** A new document created with a description gets an outline proposal once it opens. */
let pendingFor: string | null = null;
export function outlineWhenOpened(docId: string) {
  pendingFor = docId;
}
let pendingJump: {id:string; run:()=>void} | undefined;
export function jumpWhenOpened(id:string,run:()=>void) {
  pendingJump={id,run};
}
export function onDocLoaded(docId: string) {
  const jump=pendingJump;
  pendingJump=undefined;
  if(jump?.id===docId) jump.run();
  if (pendingFor !== docId) return;
  pendingFor = null;
  void proposeOutline();
}
export const expandSection = (pos: number) => {
  const s = sectionAtHeading(pos);
  return s ? ask("expand", s) : undefined;
};
export const findGaps = () => ask("missing");
export const suggestOrder = () => ask("restructure");

/** Ask Amanuensis to revise the proposal on the card, as the author has edited it. */
export async function reviseProposal(instruction: string, items: PlannedSection[]) {
  const plan = outlineStore.get().plan;
  if (!plan || (plan.action !== "propose" && plan.action !== "expand") || !instruction.trim()) return;
  ctl?.abort();
  const c = (ctl = new AbortController());
  const requests = [...(plan.requests ?? []), instruction.trim()];
  outlineStore.set({ plan: { ...plan, revising: true, reviseError: undefined, requests } });
  const proposal = items.map((i) => `${"#".repeat(Math.max(1, i.level))} ${i.title}${i.kind && i.kind !== "none" ? ` [${kindWord(i.kind)}]` : ""}${i.intent ? ` — ${i.intent}` : ""}`).join("\n");
  bumpActivity("researching", 1);
  try {
    const data = await api.outline<Outline>(docContext(), "revise", ed().getMarkdown(), app.get().meta.purpose, plan.targetTitle ?? "", c.signal, { proposal, instruction });
    const now = outlineStore.get().plan;
    if (now?.id === plan.id) outlineStore.set({ plan: { ...now, id: uid(), data, revising: false } as OutlinePlan });
  } catch (err) {
    const now = outlineStore.get().plan;
    if (!c.signal.aborted && now?.id === plan.id) outlineStore.set({ plan: { ...now, revising: false, reviseError: (err as Error).message } as OutlinePlan });
  } finally {
    bumpActivity("researching", -1);
  }
}

// ------------------------------------------------------------------ outline changes proposed in chat

/** Parse a ```outline block from chat: a JSON array of operations (tolerating minor slips). */
export function parseOutlineOps(text: string): OutlineOp[] | null {
  const t = text.trim();
  const start = t.indexOf("[");
  const end = t.lastIndexOf("]");
  if (start < 0 || end <= start) return null;
  try {
    const raw = JSON.parse(t.slice(start, end + 1).replace(/,\s*([\]}])/g, "$1"));
    if (!Array.isArray(raw)) return null;
    const ops = raw.filter((o) => o && typeof o === "object" && typeof o.op === "string") as OutlineOp[];
    return ops.length ? ops : null;
  } catch {
    return null;
  }
}

/** A plain-language description of an operation, for its card. */
export function describeOp(op: OutlineOp): string {
  switch (op.op) {
    case "add":
      return `Add “${op.title}”${op.after ? ` after “${op.after}”` : " at the end"}`;
    case "move":
      return `Move “${op.section}”${op.before ? ` before “${op.before}”` : " to the end of its part"}`;
    case "rename":
      return `Rename “${op.section}” to “${op.title}”`;
    case "note":
      return `Change what “${op.section}” is for`;
    case "split":
      return `Split “${op.section}” into ${counted(op.into.length, "subsection")}`;
    case "delete":
      return `Delete “${op.section}”`;
    default:
      return JSON.stringify(op);
  }
}

/** Apply one operation. Returns an error message, or null when it worked. */
export function applyOp(op: OutlineOp): string | null {
  const need = (title: string) => findSection(title) ?? null;
  switch (op.op) {
    case "add": {
      const after = op.after ? need(op.after) : null;
      if (op.after && !after) return `Couldn't find “${op.after}”.`;
      const at = after ? after.end : ed().state.doc.content.size;
      insertSections(at, [{ level: op.level ?? after?.level ?? (app.get().meta.mode === "curriculum" ? 1 : 2), title: op.title, intent: op.intent ?? "", kind: kindFromWord(op.kind ?? "") }]);
      return null;
    }
    case "move": {
      const s = need(op.section);
      if (!s) return `Couldn't find “${op.section}”.`;
      acceptMove({ section: op.section, before: op.before ?? "", why: "" });
      return null;
    }
    case "rename": {
      const s = need(op.section);
      if (!s) return `Couldn't find “${op.section}”.`;
      renameSection(s.pos, op.title);
      return null;
    }
    case "note": {
      const s = need(op.section);
      if (!s) return `Couldn't find “${op.section}”.`;
      setIntent(s.pos, op.intent);
      return null;
    }
    case "split": {
      const s = need(op.section);
      if (!s) return `Couldn't find “${op.section}”.`;
      insertSections(s.end, op.into.map((x) => ({ level: s.level + 1, title: x.title, intent: x.intent ?? "", kind: kindFromWord(x.kind ?? "") })));
      return null;
    }
    case "delete": {
      const s = need(op.section);
      if (!s) return `Couldn't find “${op.section}”.`;
      deleteSection(s.pos);
      return null;
    }
    default:
      return "Amanuensis proposed a change this version doesn't understand.";
  }
}

export function closePlan() {
  ctl?.abort();
  outlineStore.set({ plan: null });
}

const norm = (t: string) => t.replace(/^#+\s*/, "").trim().toLowerCase();

/** Which proposed sections already exist in the document (same heading text). */
export function existingTitles(): Set<string> {
  const e = editorRef.current;
  return new Set(e ? sections(e.state.doc).map((s) => norm(s.title)) : []);
}

/**
 * Accept proposed sections. Into an empty document, the whole outline goes in. Into one
 * that already has sections (Rethink), only the new sections go in, each placed after the
 * section that precedes it in the proposal. Subsections go at the end of their section.
 */
export function acceptSections(items: PlannedSection[]) {
  const plan = outlineStore.get().plan;
  if (!plan || (plan.action !== "propose" && plan.action !== "expand")) return;
  const editor = ed();
  if (plan.action === "propose" && sections(editor.state.doc).length > 0) {
    let added = 0;
    let anchor: string | null = null; // title of the last proposed section that exists in the document
    for (const it of items) {
      const there = findExact(it.title);
      if (there) {
        anchor = there.title;
        continue;
      }
      const prev = anchor ? findExact(anchor) : undefined;
      // After the previous section (and its subsections); with none before it, at the top.
      const first = sections(editor.state.doc)[0];
      insertSections(prev ? prev.end : first ? first.pos : 0, [it]);
      anchor = it.title;
      added++;
    }
    closePlan();
    toast(added ? `Added ${counted(added, "new section")}. Use Suggest order if you also want the existing ones rearranged.` : "Every proposed section is already in the document.");
    return;
  }
  let at = editor.state.doc.content.size;
  if (plan.action === "expand") {
    const s = (plan.target !== undefined && sectionAtHeading(plan.target)) || (plan.targetTitle ? findSection(plan.targetTitle) : undefined);
    if (!s) return toast("That section has moved or been renamed; try again.");
    at = s.end;
    // Subsections sit one level below their section, whatever levels the model used.
    const top = Math.min(...items.map((i) => i.level));
    items = items.map((i) => ({ ...i, level: s.level + 1 + (i.level - top) }));
  } else if (editor.state.doc.childCount === 1 && !editor.state.doc.firstChild?.textContent.trim()) {
    at = 0; // empty document: replace the empty paragraph
    editor.commands.setContent("", { emitUpdate: false });
  }
  insertSections(at, items);
  closePlan();
  toast(`Added ${counted(items.length, "section")} to the outline.`);
}

export function acceptAddition(a: OutlineGaps["additions"][number]) {
  const editor = ed();
  const after = a.after ? findSection(a.after) : undefined;
  const at = after ? after.end : editor.state.doc.content.size;
  const level = after ? after.level : a.level;
  insertSections(at, [{ level, title: a.title, intent: a.intent, kind: a.kind }]);
  dropFromPlan((p) => p.action === "missing" && p.data ? { ...p, data: { ...p.data, additions: p.data.additions.filter((x) => x !== a) } } : p);
}

export function acceptMove(m: Restructure["moves"][number]) {
  const s = findSection(m.section);
  if (!s) return toast(`Couldn't find the section “${m.section}”.`);
  if (m.before) {
    const t = findSection(m.before);
    if (!t) return toast(`Couldn't find the section “${m.before}”.`);
    moveSection(s.pos, t.pos);
  } else {
    // To the end of its parent: just before the next heading of a higher level, or the end.
    const all = sections(ed().state.doc);
    const parent = [...all].reverse().find((p) => p.pos < s.pos && p.level < s.level);
    moveSection(s.pos, parent ? parent.end : "end");
  }
  dropFromPlan((p) => p.action === "restructure" && p.data ? { ...p, data: { ...p.data, moves: p.data.moves.filter((x) => x !== m) } } : p);
}

function dropFromPlan(f: (p: OutlinePlan) => OutlinePlan) {
  const p = outlineStore.get().plan;
  if (p) outlineStore.set({ plan: f(p) });
}

/** Draft a section's text from its intent note and its neighbours. */
export function draftSection(pos: number) {
  const s = sectionAtHeading(pos);
  if (!s) return;
  const instruction = [
    `Draft the text of the section headed "${s.title}".`,
    s.intent ? `Its purpose, in the author's note: ${s.intent}` : "",
    s.words ? "Continue from what the section already says, without repeating it." : "",
    "Write only the section's own body text (no heading, and don't write its subsections), in the document's voice and register, at a length that suits its purpose.",
  ]
    .filter(Boolean)
    .join(" ");
  return propose(instruction, `Draft: ${s.title}`, { replace: false, range: { from: s.pos + 1, to: Math.max(s.pos + 2, s.bodyEnd - 1) }, insertAt: s.bodyEnd });
}
