// Whether something is cited in the text already.
import type { Node as PMNode } from "@tiptap/pm/model";
import { citationSource } from "../editor/citation";
import { parseCitation, type CiteItem } from "./pandoc";

export interface Cited {
  key: string;
  /** Only with this locator, such as "p. 4": pages of one file are cited apart. */
  locator?: string;
}

const itemsOf = (node: PMNode): CiteItem[] => (node.type.name === "citation" ? (parseCitation(citationSource(node.attrs))?.items ?? []) : []);
const matches = (i: CiteItem, c: Cited) => i.key === c.key && (c.locator === undefined || i.suffix.replace(/^,\s*/, "").trim() === c.locator);

/** Among the citations standing together at a position. */
export function isCitedAt(doc: PMNode, pos: number, what: Cited): boolean {
  if (pos < 0 || pos > doc.content.size) return false;
  for (const side of ["nodeBefore", "nodeAfter"] as const) {
    for (let p = pos; ; ) {
      const node = doc.resolve(p)[side];
      if (!node) break;
      if (itemsOf(node).some((i) => matches(i, what))) return true;
      if (node.type.name !== "citation" && !(node.isText && !node.text!.trim())) break;
      p += side === "nodeBefore" ? -node.nodeSize : node.nodeSize;
    }
  }
  return false;
}

/** Past any citations that follow a position, so that a new one goes after them. */
export function afterCitations(doc: PMNode, pos: number): number {
  let end = pos;
  for (let p = pos; ; ) {
    const node = doc.resolve(p).nodeAfter;
    if (!node || (node.type.name !== "citation" && !(node.isText && !node.text!.trim()))) return end;
    p += node.nodeSize;
    if (node.type.name === "citation") end = p;
  }
}

const cache = new WeakMap<PMNode, CiteItem[]>();

/** Anywhere in the document. */
export function isCited(doc: PMNode, what: Cited): boolean {
  let all = cache.get(doc);
  if (!all) {
    const found: CiteItem[] = [];
    doc.descendants((node) => void found.push(...itemsOf(node)));
    cache.set(doc, (all = found));
  }
  return all.some((i) => matches(i, what));
}
