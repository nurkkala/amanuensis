// What a figure was drawn from, and whether that has changed since.
import type { Node as PMNode } from "@tiptap/pm/model";
import { usedColumns, type ChartSpec } from "../../../shared/chart/spec";
import { isChartable, tidyTable, toCsv, type DataTable } from "../../../shared/chart/table";
import { figureLanguage } from "../../../shared/figures";
import type { Basis, DocBlock } from "../../../shared/studio";
import { atomSource } from "../../editor/markdown/serialize";
import { getKv, readInfo } from "../codeinfo";
import { kindOf } from "../crossref";
import { parseAttrs } from "../pandoc";

const leaf = (n: PMNode) => (n.type.name === "hardBreak" ? " " : (atomSource(n.type.name, n.attrs) ?? ""));
const tidy = (s: string) => s.replace(/\s+/g, " ").trim();
const wordsOf = (n: PMNode) => tidy(n.textBetween(0, n.content.size, " ", leaf));

interface Piece {
  text: string;
  /** Which top-level block it's in. */
  top: number;
  from: number;
  to: number;
}

/** The document's paragraphs, list items, cells and headings, in order. Figures and captions aren't text to draw from. */
function pieces(doc: PMNode): Piece[] {
  const out: Piece[] = [];
  doc.forEach((block, offset, top) => {
    const add = (n: PMNode, pos: number) => {
      if (["codeBlock", "tableCaption", "sectionNote"].includes(n.type.name)) return;
      const text = wordsOf(n);
      if (text) out.push({ text, top, from: pos, to: pos + n.nodeSize });
    };
    if (block.isTextblock) add(block, offset);
    else
      block.descendants((n, pos) => {
        if (n.isTextblock) add(n, offset + 1 + pos);
        return !n.isTextblock;
      });
  });
  return out;
}

/** The text in a range. A paragraph only partly selected gives just the part that is, and additions to the rest of it don't count as a change. */
export function basisFromRange(doc: PMNode, from: number, to: number, whole = false): Basis | null {
  const within = pieces(doc).filter((p) => p.from + 1 < to && p.to - 1 > from);
  const complete = whole || within.every((p) => from <= p.from + 1 && to >= p.to - 1);
  const parts = within.map((p) => (complete ? p.text : tidy(doc.textBetween(Math.max(from, p.from + 1), Math.min(to, p.to - 1), " ", leaf)))).filter(Boolean);
  return parts.length ? { kind: "text", parts: parts.slice(0, 400), whole: complete } : null;
}

/** The section a position is in: from its heading to the next one. The whole document when it has no headings. */
export function sectionRange(doc: PMNode, pos: number): { from: number; to: number; title: string } {
  let from = 0;
  let to = doc.content.size;
  let title = "";
  doc.forEach((n, offset) => {
    if (n.type.name !== "heading") return;
    if (offset < pos) [from, title] = [offset, n.textContent];
    else to = Math.min(to, offset);
  });
  return { from, to, title };
}

// ------------------------------------------------------------------ tables

export interface FoundTable {
  pos: number;
  end: number;
  label: string;
  caption: string;
  data: DataTable;
}

export function readTable(node: PMNode): DataTable {
  const rows = node.children.map((r) => r.children.map((c) => wordsOf(c)));
  return tidyTable({ columns: rows[0] ?? [], rows: rows.slice(1) });
}

export function findTables(doc: PMNode): FoundTable[] {
  const out: FoundTable[] = [];
  doc.descendants((n, pos, parent, index) => {
    if (n.type.name !== "table") return !n.isTextblock;
    let caption: PMNode | null = null;
    for (const step of [1, -1]) {
      let i = index + step;
      while (parent?.maybeChild(i)?.type.name === "paragraph" && !parent.child(i).content.size) i += step;
      const beside = parent?.maybeChild(i);
      if (!caption && beside?.type.name === "tableCaption") caption = beside;
    }
    const id = caption ? parseAttrs(caption.attrs.pandocAttrs).id : "";
    out.push({ pos, end: pos + n.nodeSize, label: kindOf(id) === "tbl" ? id : "", caption: caption ? wordsOf(caption) : "", data: readTable(n) });
    return false;
  });
  return out;
}

export const tableBasis = (t: FoundTable): Basis => ({ kind: "table", label: t.label, data: t.data });
/** What to call a table in a list. */
export const tableName = (t: FoundTable) => t.caption || t.data.columns.join(", ");

export const basisText = (b: Basis | null) => (!b ? "" : b.kind === "text" ? b.parts.join("\n\n") : toCsv(b.data));
export const basisName = (b: Basis) => (b.kind === "table" ? "table" : "text");

// ------------------------------------------------------------------ has it changed?

export type Freshness = { state: "fresh" } | { state: "changed"; now: Basis } | { state: "gone" };

const tokens = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
/** How much of `a` is still in `b`, from 0 to 1, less a little for what's new. */
function likeness(a: string, b: string): number {
  const left = tokens(a);
  const right = new Set(tokens(b));
  if (!left.length || !right.size) return 0;
  const kept = left.filter((t) => right.has(t)).length;
  return kept / left.length - 0.15 * Math.max(0, 1 - kept / right.size);
}
const ENOUGH = 0.4;

function checkText(doc: PMNode, basis: Extract<Basis, { kind: "text" }>): Freshness {
  const now = pieces(doc);
  const found: (number | null)[] = [];
  const claimed = new Set<number>();
  let last = -1;
  // Look onwards from the last one first, so that repeated lines pair up in order.
  for (const part of basis.parts) {
    const fits = (p: Piece, i: number) => !claimed.has(i) && (basis.whole ? p.text === part : p.text.includes(part));
    let i = now.findIndex((p, k) => k > last && fits(p, k));
    if (i < 0) i = now.findIndex(fits);
    found.push(i < 0 ? null : i);
    if (i >= 0) {
      claimed.add(i);
      last = i;
    }
  }
  let changed = false;
  basis.parts.forEach((part, k) => {
    if (found[k] !== null) return;
    changed = true;
    let best = -1;
    let score = ENOUGH;
    now.forEach((p, i) => {
      const s = claimed.has(i) ? 0 : likeness(part, p.text);
      if (s > score) [best, score] = [i, s];
    });
    if (best < 0) return;
    found[k] = best;
    claimed.add(best);
  });
  const at = found.filter((i): i is number => i !== null).sort((a, b) => a - b);
  if (!at.length) return { state: "gone" };
  // Something new among them, such as a step added to a list.
  const lists = new Set(at.map((i) => now[i].top));
  const extra = now.flatMap((p, i) => (!claimed.has(i) && ((basis.whole && lists.has(p.top)) || (basis.parts.length > 1 && i > at[0] && i < at.at(-1)! && at.at(-1)! - at[0] < at.length * 2 + 4)) ? [i] : []));
  if (!changed && !extra.length) return { state: "fresh" };
  return { state: "changed", now: { kind: "text", whole: basis.whole, parts: [...at, ...extra].sort((a, b) => a - b).map((i) => now[i].text) } };
}

/** The same table now, by its label, or else the one most like it. */
export function sameTable(tables: FoundTable[], basis: Extract<Basis, { kind: "table" }>): FoundTable | null {
  const labeled = basis.label && tables.find((t) => t.label === basis.label);
  if (labeled) return labeled;
  const cells = (d: DataTable) => [...d.columns, ...d.columns, ...d.rows.flat()].map((c) => c.toLowerCase()).filter(Boolean);
  const old = cells(basis.data);
  let best: FoundTable | null = null;
  let score = 0.5;
  for (const t of tables) {
    const left = new Map<string, number>();
    for (const c of cells(t.data)) left.set(c, (left.get(c) ?? 0) + 1);
    const kept = old.filter((c) => (left.get(c) ?? 0) > 0 && left.set(c, left.get(c)! - 1)).length;
    if (kept / old.length > score) [best, score] = [t, kept / old.length];
  }
  return best;
}

function checkTable(tables: FoundTable[], basis: Extract<Basis, { kind: "table" }>, spec: ChartSpec | null): Freshness {
  const table = sameTable(tables, basis);
  if (!table) return { state: "gone" };
  // A chart cares only about the columns it draws.
  const named = spec ? usedColumns(spec) : [];
  const columns = named.length ? named : basis.data.columns;
  const pick = (d: DataTable) => JSON.stringify([columns.map((c) => d.columns.includes(c)), d.rows.map((r) => columns.map((c) => r[d.columns.indexOf(c)] ?? ""))]);
  const same = pick(table.data) === pick(basis.data) && (named.length > 0 || table.data.columns.length === basis.data.columns.length);
  return same ? { state: "fresh" } : { state: "changed", now: tableBasis(table) };
}

export function checkBasis(doc: PMNode, basis: Basis, spec: ChartSpec | null = null): Freshness {
  return basis.kind === "text" ? checkText(doc, basis) : checkTable(findTables(doc), basis, spec);
}

// ------------------------------------------------------------------ for suggestions

/** The document as numbered blocks. Long ones are shortened so that a small model can read it all. */
export function docBlocks(doc: PMNode, room = 60_000): { blocks: DocBlock[]; places: Map<number, { from: number; to: number }> } {
  const all: (DocBlock & { from: number; to: number })[] = [];
  doc.forEach((node, offset) => {
    const at = { n: all.length + 1, from: offset, to: offset + node.nodeSize };
    const name = node.type.name;
    if (name === "table") {
      const data = readTable(node);
      all.push({ ...at, kind: isChartable(data) ? "number-table" : "table", text: toCsv({ ...data, rows: data.rows.slice(0, 8) }) + (data.rows.length > 8 ? `\n(${data.rows.length} rows)` : "") });
    } else if (name === "codeBlock") {
      const info = readInfo(node.attrs.info, node.attrs.language);
      const drawn = info && figureLanguage(info.classes);
      all.push({ ...at, kind: drawn ? "figure" : "other", text: (info && getKv(info, "caption")) || (drawn ? "Untitled figure" : "Code") });
    } else if (name === "image") all.push({ ...at, kind: "figure", text: String(node.attrs.alt || "Picture") });
    else if (["horizontalRule", "sectionNote"].includes(name)) return;
    else {
      const text = node.isTextblock ? wordsOf(node) : pieces(doc.type.create(null, [node])).map((p) => p.text).join("\n");
      if (text) all.push({ ...at, kind: name === "heading" ? "heading" : name === "blockMath" ? "other" : "text", text });
    }
  });
  const each = Math.max(80, Math.min(1500, Math.floor(room / Math.max(1, all.length))));
  return {
    blocks: all.map(({ n, kind, text }) => ({ n, kind, text: text.length > each ? `${text.slice(0, each)}…` : text })),
    places: new Map(all.map((b) => [b.n, { from: b.from, to: b.to }])),
  };
}
