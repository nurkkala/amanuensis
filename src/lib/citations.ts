// Where the document cites what, worked out from the document itself.
import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { citationNode, citationSource } from "../editor/citation";
import { allBlocks } from "../editor/textmap";
import { formatCitation, parseCitation } from "./pandoc";

/** Figures, tables and equations use the same `@` syntax but aren't references. */
const CROSSREF = /^(?:fig|tbl|tab|eq|sec|lst|thm|lem|def|exr|exm):/i;
const KEY = /(^|[^\p{L}\p{N}_@])-?@\{?([\p{L}\p{N}_][\w:./-]*)/gu;

const tidyKey = (k: string) => k.replace(/[^\p{L}\p{N}_]+$/u, "");

/** The reference keys in a piece of Pandoc citation syntax. */
export function keysIn(text: string): string[] {
  return [...text.matchAll(KEY)].map((m) => tidyKey(m[2])).filter((k) => k && !CROSSREF.test(k));
}

/** The keys a citation node carries, however its attributes hold them (a key, a list, or raw Pandoc syntax). */
export function nodeKeys(attrs: Record<string, unknown>): string[] {
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v === "string") out.push(...keysIn(v));
    else if (Array.isArray(v)) v.forEach(add);
    else if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      if (typeof (o.key ?? o.id) === "string") out.push(String(o.key ?? o.id));
      else Object.values(o).forEach(add);
    }
  };
  Object.values(attrs).forEach(add);
  if (!out.length && typeof attrs.key === "string" && attrs.key && !CROSSREF.test(attrs.key)) out.push(attrs.key);
  return [...new Set(out)];
}

/** Bracketed citations in Markdown, ignoring code and comments. */
export function markdownKeys(markdown: string): string[] {
  const text = markdown.replace(/<!--[\s\S]*?-->/g, " ").replace(/^(```|~~~)[\s\S]*?^\1/gm, " ").replace(/`[^`\n]*`/g, " ");
  return [...text.matchAll(/\[[^[\]]*@[^[\]]*\](?!\()/g)].flatMap((m) => keysIn(m[0]));
}

export interface Place {
  /** The citation's position in the document. */
  pos: number;
  size: number;
  /** Every key cited at this spot. */
  keys: string[];
  /** The sentence it stands in, as Amanuensis sees text (citations as `[@key]`). */
  statement: string;
  paragraph: string;
}

/** Every citation in the text, in order. */
export function citationPlaces(doc: PMNode): Place[] {
  const out: Place[] = [];
  for (const b of allBlocks(doc)) {
    doc.nodesBetween(b.pos, b.end, (node, pos) => {
      if (node.type.name !== "citation") return;
      const keys = nodeKeys(node.attrs);
      if (!keys.length) return;
      const at = b.map.indexOf(pos);
      const end = b.map.lastIndexOf(pos) + 1;
      const s = at < 0 ? { from: 0, to: 0 } : sentenceAround(b.text, at, end);
      const line = at < 0 ? "" : paragraphAround(b.text, at);
      out.push({ pos, size: node.nodeSize, keys, statement: b.text.slice(s.from, s.to).trim(), paragraph: line.trim() });
    });
  }
  return out;
}

const paragraphAround = (text: string, at: number) => {
  const from = text.lastIndexOf("\n", at - 1) + 1;
  const to = text.indexOf("\n", at);
  return text.slice(from, to < 0 ? text.length : to);
};

const ABBREVIATION = /(?:^|[\s(])(?:et al|e\.g|i\.e|cf|vs|ca|approx|etc|fig|figs|eq|eqs|ref|refs|sec|ch|vol|no|pp?|dr|prof|mr|mrs|ms|st|jr|sr|inc|ltd|u\.s|u\.k|[A-Z])\.$/i;

/**
 * The sentence a citation belongs to. One placed after the full stop ("It works. [@a]")
 * belongs to the sentence before it.
 */
export function sentenceAround(text: string, at: number, end: number): { from: number; to: number } {
  const lineFrom = text.lastIndexOf("\n", at - 1) + 1;
  const nl = text.indexOf("\n", end);
  const lineTo = nl < 0 ? text.length : nl;
  const bounds = [lineFrom];
  const re = /[.!?…]["'”’)\]]*(?:\s*\[[^\]]*@[^\]]*\])*(?=\s|$)/g;
  const line = text.slice(lineFrom, lineTo);
  for (let m = re.exec(line); m; m = re.exec(line)) {
    const stop = m.index + 1;
    const rest = line.slice(re.lastIndex).trimStart();
    if (line[m.index] === "." && ABBREVIATION.test(line.slice(Math.max(0, stop - 12), stop)) && !(/^\p{Lu}/u.test(rest) && /\b(?:etc|al)\.$/.test(line.slice(0, stop)))) continue;
    if (rest && /^\p{Ll}/u.test(rest)) continue;
    bounds.push(lineFrom + re.lastIndex);
  }
  bounds.push(lineTo);
  for (let i = 1; i < bounds.length; i++) if (bounds[i] >= end) return { from: bounds[i - 1], to: bounds[i] };
  return { from: lineFrom, to: lineTo };
}

export interface Usage {
  places: Place[];
  /** Keys cited anywhere, including spots the editor can't jump to (e.g. inside a footnote). */
  cited: Set<string>;
  /** Keys cited in the text that have no reference. */
  missing: string[];
}

export function usage(editor: Editor, known: string[]): Usage {
  const places = citationPlaces(editor.state.doc);
  const bracketed = [...new Set([...places.flatMap((p) => p.keys), ...markdownKeys(editor.getMarkdown())])];
  const ids = new Set(known);
  return { places, cited: new Set(bracketed), missing: bracketed.filter((k) => !ids.has(k)) };
}

/** Give a reference a new key everywhere it's cited. Returns how many citations changed. */
export function renameCitations(editor: Editor, from: string, to: string): number {
  const re = new RegExp(`(@\\{?)${from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w/-]|[:.](?=\\w))`, "g");
  const change = (v: unknown): unknown => {
    if (typeof v === "string") return v === from ? to : v.replace(re, (_, at) => at + to);
    if (Array.isArray(v)) return v.map(change);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, change(x)]));
    return v;
  };
  const { tr } = editor.state;
  let n = 0;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "citation" || !nodeKeys(node.attrs).includes(from)) return;
    tr.setNodeMarkup(pos, undefined, change(node.attrs) as Record<string, unknown>);
    n++;
  });
  if (n) editor.view.dispatch(tr);
  return n;
}

/** Remove citations of one reference. Where others are cited with it, they stay. Any that can't be taken apart are counted as shared. */
export function removeCitations(editor: Editor, key: string): { removed: number; shared: number } {
  const { tr } = editor.state;
  let removed = 0;
  let shared = 0;
  const spots: { pos: number; size: number; rest: PMNode | null }[] = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "citation" || !nodeKeys(node.attrs).includes(key)) return;
    const parts = parseCitation(citationSource(node.attrs));
    const items = parts?.items.filter((i) => i.key !== key) ?? [];
    if (nodeKeys(node.attrs).length > 1 && !items.length) shared++;
    else spots.push({ pos, size: node.nodeSize, rest: items.length ? editor.schema.nodeFromJSON(citationNode(formatCitation({ items, textual: false }))) : null });
  });
  for (const { pos, size, rest } of spots.reverse()) {
    const before = editor.state.doc.textBetween(Math.max(0, pos - 1), pos, "\n", "\uFFFC");
    if (rest) tr.replaceWith(pos, pos + size, rest);
    // Take the space in front too, so "recall [@a]." becomes "recall."
    else tr.delete(before === " " ? pos - 1 : pos, pos + size);
    removed++;
  }
  if (removed) editor.view.dispatch(tr);
  return { removed, shared };
}
