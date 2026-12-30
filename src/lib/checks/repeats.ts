// Finds passages and figures that are in the document more than once, such as when several versions of
// one answer were inserted. Copies needn't be identical: one may have been edited, or its figure redrawn.
import type { Node as PMNode } from "@tiptap/pm/model";
import { capital, inWords, times } from "../../../shared/counts";
import type { CheckFinding, Edit, Place } from "../../../shared/checks";
import { figureLanguage } from "../../../shared/figures";
import { findLabels } from "../studio/source";

export interface Unit {
  from: number;
  to: number;
  kind: "heading" | "note" | "figure" | "text" | "other";
  level: number;
  text: string;
  words: string[];
  /** For a figure: what its labels say. */
  labels: Set<string>;
}

interface Part {
  title: string;
  level: number;
  units: Unit[];
}

export const wordsIn = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
const total = (units: Unit[]) => units.reduce((n, u) => n + weight(u), 0);
/** A figure counts for as much as a fair-sized paragraph. */
const weight = (u: Unit) => (u.kind === "figure" ? 40 : u.words.length);

/** How much two lists have in common, from 0 to 1. */
export function alike(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  const left = new Map<string, number>();
  for (const x of a) left.set(x, (left.get(x) ?? 0) + 1);
  let shared = 0;
  for (const x of b) {
    const n = left.get(x) ?? 0;
    if (n) (shared++, left.set(x, n - 1));
  }
  return (2 * shared) / (a.length + b.length);
}
const threes = (w: string[]) => w.slice(2).map((x, i) => `${w[i]} ${w[i + 1]} ${x}`);

// ProseMirror nodes are immutable. Reuse tokenization and figure labels when
// an unchanged block merely slides up or down as another paragraph changes.
const unitsByNode=new WeakMap<PMNode,Unit>();
export function unitOf(node: PMNode, from: number): Unit {
 let unit=unitsByNode.get(node);
 if(!unit){unit=readUnit(node,from);unitsByNode.set(node,unit)}
 return {...unit,from,to:from+node.nodeSize};
}
function readUnit(node: PMNode, from: number): Unit {
  const name = node.type.name;
  const base = { from, to: from + node.nodeSize, level: 0, labels: new Set<string>() };
  if (name === "sectionNote") return { ...base, kind: "note", text: "", words: [] };
  if (name === "heading") return { ...base, kind: "heading", level: Number(node.attrs.level) || 1, text: node.textContent.replace(/\s*\{#[^}]*\}\s*$/, "").trim(), words: wordsIn(node.textContent) };
  if (name === "codeBlock") {
    const language = figureLanguage([String(node.attrs.language ?? "")]);
    const labels = new Set(language ? findLabels(language, node.textContent).map((l) => wordsIn(l.text).join(" ")).filter(Boolean) : []);
    return { ...base, kind: language ? "figure" : "other", text: node.textContent.trim(), words: wordsIn(node.textContent), labels };
  }
  if (node.isTextblock || /List$|^blockquote$/.test(name)) {
    const text = node.textBetween(0, node.content.size, " ", " ").trim();
    return { ...base, kind: "text", text, words: wordsIn(text) };
  }
  const text = JSON.stringify(node.toJSON());
  return { ...base, kind: name === "image" ? "figure" : "other", text, words: wordsIn(node.textContent) };
}

export const same = (a: Unit, b: Unit) => a.kind === b.kind && (a.text === b.text || (a.words.length > 0 && a.words.join(" ") === b.words.join(" ")));
export const sameFigure = (a: Unit, b: Unit) => a.kind === "figure" && b.kind === "figure" && (a.text === b.text || (Math.min(a.labels.size, b.labels.size) >= 3 && alike([...a.labels], [...b.labels]) >= 0.7));

/** Under one title, passages may have been reworked a good deal and still be versions of one another. */
function versions(a: Part, b: Part): boolean {
  if (a.title.toLowerCase() !== b.title.toLowerCase() || !a.title) return false;
  const [x, y] = [a, b].map((p) => p.units.filter((u) => u.kind !== "heading" && u.kind !== "note"));
  const smaller = Math.min(total(x), total(y));
  if (smaller < 12) return false;
  const [few, many] = total(x) <= total(y) ? [x, y] : [y, x];
  const found = few.filter((u) => many.some((v) => same(u, v) || sameFigure(u, v) || (u.kind === "text" && v.kind === "text" && u.words.length >= 8 && alike(u.words, v.words) >= 0.6)));
  return total(found) >= smaller / 2;
}

/** Anywhere else, only near-identical wording counts: instructions for two systems are alike on purpose. */
const copied = (a: Unit, b: Unit) =>
  sameFigure(a, b) || (a.kind === "text" && b.kind === "text" && Math.min(a.words.length, b.words.length) >= 12 && (same(a, b) || (Math.min(a.words.length, b.words.length) >= 20 && alike(threes(a.words), threes(b.words)) >= 0.85)));

/** A number for a few words, always the same one. */
function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * What to look a unit up by. Comparing everything with everything takes minutes in a long document, so only
 * units that share a key are compared. Near-identical texts are all but certain to share one of these.
 */
function keysOf(u: Unit): string[] {
  if (u.kind === "figure") return u.labels.size >= 3 ? [...u.labels].map((l) => `label ${l}`) : [];
  if (u.words.length < 20) return [];
  return [...new Set(threes(u.words).map(hashOf))].sort((a, b) => a - b).slice(0, 6).map((h) => `words ${h}`);
}

/** Things that share a key are compared, and put together when they match. `exact` says which are identical. */
function group<T>(list: T[], exact: (x: T) => string, keys: (x: T) => string[], match: (a: T, b: T) => boolean): T[][] {
  const groups: T[][] = [];
  const identical = new Map<string, T[]>();
  const byKey = new Map<string, T[][]>();
  for (const x of list) {
    const id = exact(x);
    let g = identical.get(id);
    const mine = g ? [] : keys(x);
    if (!g) {
      const tried = new Set<T[]>();
      // A few of each group are enough to tell, and a key that everything has says nothing.
      for (const k of mine) {
        g = (byKey.get(k) ?? []).slice(-30).find((c) => !tried.has(c) && (tried.add(c), c.slice(0, 4).some((y) => match(y, x))));
        if (g) break;
      }
    }
    if (!g) groups.push((g = []));
    g.push(x);
    identical.set(id, g);
    for (const k of mine) {
      const at = byKey.get(k);
      if (!at) byKey.set(k, [g]);
      else if (at[at.length - 1] !== g) at.push(g);
    }
  }
  return groups.filter((g) => g.length > 1);
}

/** Text that is here more often than this isn't a slip of the author's, so there is nothing to choose between. */
const MANY = 12;

export function repeats(doc: PMNode): CheckFinding[] {
  const parts: Part[] = [{ title: "", level: 0, units: [] }];
  doc.forEach((node, offset) => {
    const u = unitOf(node, offset);
    if (u.kind === "heading") parts.push({ title: u.text, level: u.level, units: [] });
    if (u.words.length || u.text || u.kind === "note") parts[parts.length - 1].units.push(u);
  });
  const sections = group(
    parts.filter((p) => p.title && total(p.units.filter((u) => u.kind !== "heading")) >= 12),
    (p) => p.units.map((u) => u.text).join("\u0001").toLowerCase(),
    (p) => [p.title.toLowerCase()],
    versions,
  );
  const inGroup = new Map(sections.flatMap((g) => g.map((p) => [p, g] as const)));

  /** Sections under this one that would be left without their heading. */
  const orphans = (p: Part) => {
    for (let i = parts.indexOf(p) + 1; i < parts.length && parts[i].level > p.level; i++) if (!inGroup.has(parts[i])) return true;
    return false;
  };
  const old = (from: number, to: number) => doc.textBetween(from, to, "\n", "\uFFFC");
  const cut = (units: Unit[]): Edit => {
    const [from, to] = [units[0].from, units[units.length - 1].to];
    return { from, to, old: old(from, to), insert: "" };
  };
  const place = (units: Unit[], n: number): Place => {
    const { from, to } = cut(units);
    const shown = units.find((u) => u.kind === "text") ?? units[0];
    return { from, to, text: shown.kind === "figure" ? `A figure with ${[...shown.labels].slice(0, 3).map((l) => `“${l}”`).join(", ") || "the same picture"}` : shown.text, before: "", after: "", section: `Copy ${n + 1}` };
  };
  const finding = (key: string, title: string, copies: Unit[][], exact: boolean, whole = true): CheckFinding => ({
    key: `repeat:${key.slice(0, 120)}`,
    group: "repeats",
    level: "problem",
    title,
    detail: exact ? "The copies say the same." : "The copies differ, so compare them before choosing one.",
    places: copies.map(place),
    // All but one go, in one step.
    fixes: whole && copies.length <= MANY ? copies.map((_, keep) => ({ label: `Keep copy ${keep + 1}`, edits: copies.filter((_, i) => i !== keep).map(cut) })) : [],
    copies: true,
  });
  const equal = (copies: Unit[][]) => copies.every((c) => c.length === copies[0].length && c.every((u, i) => same(u, copies[0][i])));

  const out = sections.map((g) => {
    const copies = g.map((p) => p.units);
    return finding(`section:${g[0].title}`, `“${g[0].title}” is here ${times(g.length)}`, copies, equal(copies), !g.some(orphans));
  });

  const units = parts.flatMap((p) => p.units.filter((u) => u.kind === "figure" || (u.kind === "text" && u.words.length >= 12)).map((u) => ({ u, p })));
  const found = group(units, ({ u }) => `${u.kind} ${u.kind === "figure" ? u.text : u.words.join(" ")}`, ({ u }) => keysOf(u), (a, b) => copied(a.u, b.u));
  for (const all of found) {
    // What repeats because its section does has been reported with the section. Of such copies, only the one
    // that has it most often counts here.
    const often = new Map<Part, number>();
    for (const { p } of all) often.set(p, (often.get(p) ?? 0) + 1);
    const chosen = new Map<Part[], Part>();
    for (const [p, n] of often) {
      const section = inGroup.get(p);
      const had = section && chosen.get(section);
      if (section && (!had || n > often.get(had)!)) chosen.set(section, p);
    }
    const g = all.filter(({ p }) => !inGroup.has(p) || chosen.get(inGroup.get(p)!) === p);
    if (g.length < 2) continue;
    const copies = g.map(({ u }) => [u]);
    const figure = g[0].u.kind === "figure";
    const exact = equal(copies);
    out.push(finding(`${figure ? "figure" : "text"}:${figure ? [...g[0].u.labels].sort().join("|") || g[0].u.text : g[0].u.words.slice(0, 16).join(" ")}`, figure ? (exact ? `One figure is here ${times(g.length)}` : `${capital(inWords(g.length))} versions of one figure`) : `A passage is here ${times(g.length)}`, copies, exact));
  }
  return out;
}
