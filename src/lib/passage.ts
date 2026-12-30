// Where a passage from the chat belongs: which paragraphs of the document it rewrites, or which section it
// fills in. Worked out from the wording, so it doesn't depend on a model saying what it meant to replace.
import type { Node as PMNode } from "@tiptap/pm/model";
import { counted } from "../../shared/counts";
import { parseAttrs } from "./pandoc";
import { getKv, readInfo, withKv, writeInfo } from "./codeinfo";
import { alike, same, sameFigure, unitOf, type Unit } from "./checks/repeats";

export interface Change {
  from: number;
  to: number;
  /** What goes there. Empty when the text has been merged into a neighbor. */
  nodes: PMNode[];
  /** How many paragraphs, figures and so on it replaces. */
  replaces: number;
  /** The title of the section it's in. */
  section: string;
}

export interface Placement {
  changes: Change[];
  /** All of it is in the document already. */
  present: boolean;
  sectionPreview?: boolean;
}

const NONE: Placement = { changes: [], present: false };
const REWRITTEN = 0.45;
const MERGED = 0.7;

/** The words that say something; short ones are in every sentence. */
const telling = (u: Unit) => {
  const long = u.words.filter((w) => w.length > 3);
  return long.length >= 4 ? long : u.words;
};
const weight = (u: Unit) => (u.kind === "figure" ? 40 : u.words.length);

/** How sure it is that one is a version of the other, from 0 to 1. */
function likeness(a: Unit, b: Unit): number {
  if (a.kind !== b.kind || a.kind === "note") return 0;
  if (same(a, b)) return 1;
  if (a.kind === "heading") return a.text.toLowerCase() === b.text.toLowerCase() ? 1 : 0;
  if (a.kind === "figure") return sameFigure(a, b) ? 0.9 : 0;
  if (a.kind !== "text" || Math.min(a.words.length, b.words.length) < 6) return 0;
  const score = alike(telling(a), telling(b));
  return score >= REWRITTEN ? score * 0.99 : 0;
}

/** How much of `part` is also in `whole`. */
function within(part: string[], whole: string[]): number {
  const have = new Set(whole);
  return part.filter((w) => have.has(w)).length / Math.max(1, part.length);
}

function unitsOf(doc: PMNode): Unit[] {
  const out: Unit[] = [];
  doc.forEach((node, offset) => out.push(unitOf(node, offset)));
  return out;
}

/** A redrawn figure keeps its label, so references to it still work, and its caption unless it has a new one. */
export function keepLabel(node: PMNode, old: PMNode | null): PMNode {
  if (node.type.name !== "codeBlock" || old?.type !== node.type) return node;
  const [now, was] = [node, old].map((n) => readInfo(n.attrs.info, n.attrs.language));
  if (!now || !was) return node;
  let info = { ...now, id: now.id || was.id };
  const caption = getKv(was, "caption");
  if (caption && !getKv(now, "caption")) info = withKv(info, "caption", caption);
  return node.type.create({ ...node.attrs, info: writeInfo(info) }, node.content, node.marks);
}

const cache = new WeakMap<PMNode, Unit[]>();

export function placePassage(doc: PMNode, passage: PMNode): Placement {
  let D = cache.get(doc);
  if (!D) cache.set(doc, (D = unitsOf(doc)));
  const old = D;
  const nodes: PMNode[] = [];
  const P: Unit[] = [];
  passage.forEach((node, offset) => {
    const u = unitOf(node, offset);
    // The purpose of a section stays as the author has it, and empty paragraphs mean nothing.
    if (u.kind === "note" || (u.kind === "text" && !u.text)) return;
    P.push(u);
    nodes.push(node);
  });
  if (!P.length || !old.length) return NONE;

  // A reply can rewrite a section solely by leaving paragraphs out. Matching
  // its blocks independently would lose those deletions (and their order).
  if (P[0].kind === "heading" && P.length > 1 && P.slice(1).every((u) => u.kind !== "heading")) {
    const id = parseAttrs(nodes[0].attrs.pandocAttrs).id;
    const matches = old.flatMap((u, i) => {
      if (u.kind !== "heading") return [];
      const matchesHeading = id ? parseAttrs(doc.child(i).attrs.pandocAttrs).id === id : u.text === P[0].text;
      return matchesHeading ? [i] : [];
    });
    if (matches.length === 1) {
      const index = matches[0];
      const heading = old[index];
      let start = index + 1;
      while (old[start]?.kind === "note") start++;
      let end = start;
      while (end < old.length && old[end].kind !== "heading" && old[end].kind !== "note") end++;
      // Never consume a child heading or an embedded author note.
      if (heading.level === P[0].level && heading.text === P[0].text && end > start && old[end]?.kind !== "note") {
        const body = nodes.slice(1);
        // Leave unchanged edges in place so their annotations stay anchored.
        let first = 0;
        let last = body.length;
        while (start < end && first < last && body[first].eq(doc.child(start))) {
          start++;
          first++;
        }
        while (start < end && first < last && body[last - 1].eq(doc.child(end - 1))) {
          end--;
          last--;
        }
        if (start === end && first === last) {
          return { changes: [], present: true };
        }
        return {
          present: false,
          sectionPreview: true,
          changes: [{
            from: old[start - 1].to,
            to: old[end - 1].to,
            nodes: body.slice(first, last),
            replaces: end - start,
            section: heading.text,
          }],
        };
      }
    }
  }

  // The surest pairs first; between equals, the ones nearest to where the passage has already been placed.
  const pairs = P.flatMap((p, i) => old.flatMap((d, j) => ((s) => (s ? [{ i, j, s }] : []))(likeness(p, d))));
  const at = new Map<number, number>();
  const taken = new Set<number>();
  const distance = (x: { i: number; j: number }) => (at.size ? Math.min(...[...at].map(([i, j]) => Math.abs(j - i - (x.j - x.i)))) : 0);
  while (pairs.length) {
    let best = 0;
    for (let k = 1; k < pairs.length; k++) if (pairs[k].s > pairs[best].s + 0.02 || (Math.abs(pairs[k].s - pairs[best].s) <= 0.02 && distance(pairs[k]) < distance(pairs[best]))) best = k;
    const { i, j } = pairs[best];
    at.set(i, j);
    taken.add(j);
    for (let k = pairs.length - 1; k >= 0; k--) if (pairs[k].i === i || pairs[k].j === j) pairs.splice(k, 1);
  }
  if (!at.size) return NONE;

  const edits: Omit<Change, "section">[] = [];
  let placed = 0;
  let merged = 0;
  for (const [i, j] of at) {
    placed += weight(P[i]);
    if (same(P[i], old[j]) || P[i].kind === "heading") continue;
    let [first, last] = [j, j];
    // Two paragraphs made into one: the second mustn't stay behind.
    const goes = (k: number) => old[k]?.kind === "text" && !taken.has(k) && old[k].words.length >= 6 && within(telling(old[k]), P[i].words) >= MERGED;
    if (P[i].kind === "text") {
      while (goes(last + 1)) taken.add(++last);
      while (goes(first - 1)) taken.add(--first);
    }
    merged += last - first;
    edits.push({ from: old[first].from, to: old[last].to, nodes: [keepLabel(nodes[i], doc.nodeAt(old[j].from))], replaces: last - first + 1 });
  }
  // What has no counterpart goes with its neighbors.
  for (let a = 0; a < P.length; a++) {
    if (at.has(a)) continue;
    let b = a;
    while (b < P.length && !at.has(b)) b++;
    const run = P.slice(a, b);
    const content = nodes.slice(a, b);
    const before = a > 0 ? at.get(a - 1)! : -1;
    const after = b < P.length ? at.get(b)! : -1;
    if (before >= 0) {
      const heading = old[before].kind === "heading";
      let end = before + 1;
      while (end < old.length && old[end].kind !== "heading" && end !== after) end++;
      let start = before + 1;
      while (start < end && old[start].kind === "note") start++;
      let stop = start;
      while (stop < end && !taken.has(stop) && old[stop].kind !== "note") stop++;
      const gap = heading || end === after ? old.slice(start, stop) : [];
      const words = (list: Unit[]) => list.flatMap(telling);
      if (gap.length && alike(words(run), words(gap)) >= REWRITTEN - 0.1) {
        for (let k = start; k < stop; k++) taken.add(k);
        edits.push({ from: gap[0].from, to: gap[gap.length - 1].to, nodes: content, replaces: gap.length });
        placed += run.reduce((n, u) => n + weight(u), 0);
      } else {
        // New text under a heading that's there: at the end of what the section says already.
        const pos = heading ? old[end - 1].to : old[before].to;
        edits.push({ from: pos, to: pos, nodes: content, replaces: 0 });
        if (heading) placed += run.reduce((n, u) => n + weight(u), 0);
      }
    } else edits.push({ from: old[after].from, to: old[after].from, nodes: content, replaces: 0 });
    a = b;
  }
  // A passage that is mostly new, with a familiar sentence in it, is something to insert.
  if (placed * 2 < P.reduce((n, u) => n + weight(u), 0)) return NONE;
  if (!edits.length) return { changes: [], present: !merged };

  edits.sort((x, y) => x.from - y.from || x.to - y.to);
  // Neighbors stay apart, so that the author can take one and leave the other.
  const changes = edits.map((e) => ({ ...e, section: old.filter((u) => u.kind === "heading" && u.from < Math.max(e.from, 1)).at(-1)?.text ?? "" }));
  return { changes, present: false };
}

/** What the changes will do, for a button. */
export function describe({ changes }: Placement): string {
  const n = changes.length;
  const replacing = changes.filter((c) => c.replaces).length;
  if (n === 1 && replacing) return "Replace this part of the document";
  if (n === 1) {
    const { section } = changes[0];
    return section ? `Add to “${section.length > 40 ? `${section.slice(0, 38).trimEnd()}…` : section}”` : "Add where it belongs";
  }
  return replacing === n ? `Replace ${counted(n, "part")} of the document` : replacing ? `Make ${counted(n, "change")}` : `Add in ${counted(n, "place")}`;
}
