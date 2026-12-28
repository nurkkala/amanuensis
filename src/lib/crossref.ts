// Labels, numbers and the wording of cross-references. Pure functions, which must agree with
// server/export/assets/crossref.lua: crossref.test.ts compares the two.
import type { CiteItem } from "./pandoc";

export const KINDS = ["fig", "tbl", "eq", "lst", "sec"] as const;
export type Kind = (typeof KINDS)[number];

export const KIND_NAME: Record<Kind, [one: string, many: string]> = {
  fig: ["Figure", "Figures"],
  tbl: ["Table", "Tables"],
  eq: ["Equation", "Equations"],
  lst: ["Listing", "Listings"],
  sec: ["Section", "Sections"],
};

const NBSP = "\u00a0";

/** The kind a label is for, or null if it isn't a label of ours (case matters, as in exports). */
export function kindOf(id: string | null | undefined): Kind | null {
  const kind = /^([a-z]+):./.exec(id ?? "")?.[1];
  return KINDS.includes(kind as Kind) ? (kind as Kind) : null;
}

// ------------------------------------------------------------------ what can be referred to

/** Something in the document that has, or could have, a label. */
export interface Target {
  kind: Kind;
  /** Its label, when it has one that references can use. */
  id: string | null;
  /** Null when it isn't numbered: an equation without a label, a section when sections aren't. */
  number: string | null;
  /** Its caption or heading, as Markdown source; for an equation, its LaTeX. */
  title: string;
  /** Position of the node in the document. For a table with a caption, the caption's. */
  pos: number;
  node: string;
  /** Another thing before it has the same label. */
  duplicate?: boolean;
  /** For a section: the id Pandoc gives its heading, which `sec:…` also finds. */
  anchor?: string;
}

export interface CrossRefIndex {
  /** Everything, in document order. */
  targets: Target[];
  labels: Map<string, Target>;
  anchors: Map<string, Target>;
}

export const emptyIndex = (): CrossRefIndex => ({ targets: [], labels: new Map(), anchors: new Map() });

export function lookup(index: CrossRefIndex, id: string): Target | null {
  const slug = /^sec:(.+)$/.exec(id)?.[1];
  return index.labels.get(id) ?? (slug ? (index.anchors.get(slug) ?? null) : null);
}

/** “Figure 3”, “Equation (2)”, “Section 1.2”; or the kind alone when there's no number. */
export function targetName(t: Pick<Target, "kind" | "number">): string {
  if (t.number === null) return KIND_NAME[t.kind][0];
  return `${KIND_NAME[t.kind][0]}${NBSP}${t.kind === "eq" ? `(${t.number})` : t.number}`;
}

/** What Pandoc calls a heading that has no id of its own. */
export function autoId(title: string, used: Set<string>): string {
  const base =
    title
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\-.\s]/gu, "")
      .trim()
      .split(/\s+/)
      .join("-")
      .replace(/^[^\p{L}]+/u, "") || "section";
  if (!used.has(base)) return base;
  let n = 1;
  while (used.has(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

// ------------------------------------------------------------------ the words of a reference

export interface RenderedRef {
  text: string;
  /** Labels that nothing in the document has. */
  missing: string[];
}

const listed = (parts: string[]) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`);
const plain = (source: string) => source.replace(/\\(.)|[*_`]/g, "$1");

/** What a run of cross-references says: “Figures 1 and 2”, “see Table 3, left”. */
export function renderRefs(items: CiteItem[], index: CrossRefIndex, titleOf: (t: Target) => string = (t) => t.title): RenderedRef {
  interface Group {
    kind: Kind;
    plain: boolean;
    numbered: boolean;
    items: { item: CiteItem; target: Target | null }[];
  }
  const groups: Group[] = [];
  const missing: string[] = [];
  for (const item of items) {
    const target = lookup(index, item.key);
    const kind = kindOf(item.key)!;
    if (!target) missing.push(item.key);
    const alone = !item.prefix && !item.suffix;
    const numbered = target !== null && target.number !== null;
    const last = groups.at(-1);
    if (last && target && last.kind === kind && last.plain && alone && last.numbered === numbered) last.items.push({ item, target });
    else groups.push({ kind, plain: alone && target !== null, numbered, items: [{ item, target }] });
  }
  const parts = groups.map((g) => {
    const [first] = g.items;
    const [one, many] = KIND_NAME[g.kind];
    const named = !first.item.suppressAuthor;
    const number = (t: Target) => (t.kind === "eq" ? `(${t.number})` : t.number!);
    let text: string;
    if (!first.target) text = `${one}${NBSP}??`;
    else if (!g.numbered) text = listed(g.items.map((i) => `“${titleOf(i.target!)}”`));
    else if (g.items.length === 1) text = named ? targetName(first.target) : number(first.target);
    else text = (named ? many + NBSP : "") + listed(g.items.map((i) => number(i.target!)));
    return (first.item.prefix ? `${plain(first.item.prefix)} ` : "") + text + plain(g.items.at(-1)!.item.suffix);
  });
  return { text: listed(parts), missing };
}

// ------------------------------------------------------------------ making labels

const STOP = new Set("a an and are as at be by for from in into is it its of on or that the this to was were with how".split(" "));
const FALLBACK: Record<Kind, string> = { fig: "figure", tbl: "table", eq: "equation", lst: "listing", sec: "section" };

/** A label from a caption or heading: “The delay against *cable* length” gives fig:delay-against-cable-length. */
export function makeLabel(kind: Kind, words: string, taken: (id: string) => boolean): string {
  const all = words
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[[^\]]*@[^\]]*\]|\$[^$]*\$|\\[a-zA-Z]+/g, " ")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const telling = all.filter((w) => !STOP.has(w));
  let slug = "";
  for (const w of (telling.length ? telling : all).slice(0, 5)) {
    if (slug && slug.length + w.length > 34) break;
    slug += (slug ? "-" : "") + w.slice(0, 40);
  }
  const base = `${kind}:${slug || FALLBACK[kind]}`;
  if (!taken(base)) return base;
  let n = 2;
  while (taken(`${base}-${n}`)) n++;
  return `${base}-${n}`;
}

/** Tidy a label someone typed. Null if nothing usable is left. */
export function cleanLabel(kind: Kind, typed: string): string | null {
  const name = typed
    .trim()
    .replace(/^\{?#?/, "")
    .replace(/\}$/, "")
    .replace(new RegExp(`^${kind}:`, "i"), "")
    .replace(/[^\p{L}\p{N}_]+/gu, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 60)
    .replace(/[-_]+$/, "");
  return name ? `${kind}:${name}` : null;
}
