// The number in front of each heading: 2·1·3, or in curriculum material with the names of the levels: U2·Lesson 1.
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Transaction } from "@tiptap/pm/state";
import { assessmentOf, isLevel, levelLetters, levelName, levelOf, numberParts, partLabel, partPrefix, titleWords, withoutPrefix, type Level, type PartNumber } from "../../shared/curriculum";
import { sectionRole } from "../../shared/sectionRoles";
import { formatAttrs, parseAttrs } from "./pandoc";

/** What a heading shows when it has no number of its own. */
export const PLAIN = "Section";
/** Between the parts of a label, with a thin space on each side. */
const DOT = "\u2009·\u2009";

/** Both presentations come from the same counter pass. Only Write uses compact labels. */
export function headingLabels(doc: PMNode, parts: Level[] | null) {
  const heads = headings(doc);
  if (!parts)
    return [...byLevel(heads)].map(([pos, n]) => {
      const label = n.replaceAll(".", DOT);
      return { pos, write: label, published: label, print: "" };
    });
  const letters = levelLetters();
  const compact = (n: PartNumber | null) => {
    if (!n) return PLAIN;
    const parents = n.path.slice(0, -1).map((x, i) => (letters.get(parts[i]) ?? "") + x);
    const own = n.path.at(-1)!;
    if (n.activity) return [...parents, n.activity, own].join(" ");
    const label = n.level ? levelName(n.level) + " " + own : String(own);
    return [...parents, label].join(DOT);
  };
  return numberParts(heads, parts).map((n, i) => {
    const { pos, role, title } = heads[i];
    const write = role || compact(n);
    const label = partLabel(n);
    const print = partPrefix(n, title);
    return { pos, write, published: role || label || n?.path.join(".") || PLAIN, print };
  });
}

export function numberHeadings(doc: PMNode, parts: Level[] | null, view: "write" | "published" = "write"): Map<number, string> {
  return new Map(headingLabels(doc, parts).map((h) => [h.pos, h[view]]));
}

/** The numbers alone, such as 1.2. */
function plainNumbers(doc: PMNode, parts: Level[] | null): Map<number, string> {
  const heads = headings(doc);
  return parts ? new Map(numberParts(heads, parts).map((n, i) => [heads[i].pos, n?.activity?"":n?.path.join(".") ?? ""])) : byLevel(heads, false);
}

function headings(doc: PMNode): Head[] {
  const heads: Head[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name === "heading") {
      const attrs = parseAttrs(node.attrs.pandocAttrs);
      const role = sectionRole(attrs);
      heads.push({ pos, classes:attrs.classes, title:node.textContent, level: node.attrs.level as number, unnumbered: !!role, role });
    }
  });
  return heads;
}

type Head = { role:string; classes:string[];title:string;pos: number; level: number; unnumbered: boolean };

/** As an export numbers its sections (see buildIndex in editor/crossrefs.ts). */
function byLevel(heads: Head[], roles = true) {
  const out = new Map<number, string>();
  const top = Math.min(...heads.map((h) => h.level));
  const counters: number[] = [];
  for (const h of heads) {
    if (h.unnumbered) {
      out.set(h.pos, roles ? h.role : "");
      continue;
    }
    const depth = h.level - top + 1;
    for (let i = 0; i < depth; i++) counters[i] ??= 0;
    counters[depth - 1]++;
    counters.length = depth;
    out.set(h.pos, counters.join("."));
  }
  return out;
}

// ------------------------------------------------------------------ numbers typed into titles

/** A number the author typed into a title, such as "Lesson 1.3: Pods" or "2.4 Methods". */
export interface TypedNumber {
  /** Before the heading. */
  pos: number;
  /** Where the number is in the title. */
  at: number;
  /** What it counts: "Lesson", or "" for a number alone. */
  word: string;
  typed: string;
  /** The number for where the heading is in the document. */
  right: string;
}

const WORDS = ["section", "chapter", "part"];

export function typedNumbers(doc: PMNode, parts: Level[] | null): TypedNumber[] {
  const numbers = plainNumbers(doc, parts);
  const words = parts ? [...WORDS, ...titleWords()] : WORDS;
  const named = new RegExp(`^(\\s*(${words.join("|")})\\s+)(\\d+(?:\\.\\d+)*)(?=\\s*(?:[:.)\\-–—]|$))`, "iu");
  const found: (TypedNumber & { bare: boolean })[] = [];
  doc.forEach((node, pos) => {
    const right = (numbers.get(pos) ?? "").replace(PLAIN, "");
    if (node.type.name !== "heading" || !right) return;
    const title = node.textContent;
    const m = named.exec(title);
    // Up to 99, so that a year isn't taken for one.
    const alone = m ? null : /^(\s*)(\d{1,2}(?:\.\d{1,2})*)([.):]?)\s+\p{Lu}/u.exec(title);
    if (!m && !alone) return;
    const typed = m ? m[3] : alone![2];
    const own = !typed.includes(".") && right.includes("."); // counts within its part: "Lesson 2" for U1.L2
    found.push({ pos, at: (m ? m[1] : alone![1]).length, word: m ? m[2] : "", typed, right: own ? right.split(".").at(-1)! : right, bare: !m && !alone![3] && !typed.includes(".") });
  });
  // "5 Reasons to…" is no section number, and neither is a lone "3.5 Million Users".
  const counts = found.filter((f) => !f.bare || found.some((x) => x.bare && x.typed === "1"));
  const real = counts.filter((f) => f.word || counts.filter((x) => !x.word).length > 1);
  // Lessons may be counted straight through the units: 1 to 12.
  const through = (word: string) => real.filter((f) => f.word.toLowerCase() === word).every((f, i) => f.typed === String(i + 1));
  return real.map(({ bare: _bare, ...f }) => (f.word && through(f.word.toLowerCase()) ? { ...f, right: f.typed } : f));
}

export const wrongNumbers = (typed: TypedNumber[]) => typed.filter((t) => t.typed !== t.right);

/** Put the right numbers in the titles, and in references to them ("see Lesson 1.3"). One step to undo. */
export function fixNumbers(tr: Transaction, parts: Level[] | null): Transaction {
  const { doc } = tr;
  const all = typedNumbers(doc, parts);
  const edits = wrongNumbers(all).map((t) => ({ from: t.pos + 1 + t.at, to: t.pos + 1 + t.at + t.typed.length, text: t.right }));
  // Where two titles had the same number, there's no telling which one a reference means.
  const renamed = new Map<string, string | null>();
  for (const t of all) {
    for (const word of t.word ? [t.word.toLowerCase()] : ["section", "chapter", "§"]) {
      const was = `${word} ${t.typed}`;
      renamed.set(was, renamed.has(was) && renamed.get(was) !== t.right ? null : t.right);
    }
  }
  const words = [...new Set([...renamed.keys()].map((k) => k.slice(0, k.lastIndexOf(" "))))];
  if (!edits.length) return tr;
  const refs = new RegExp(`(?<![\\p{L}\\p{N}_])(${words.join("|")})(\\s*)(\\d+(?:\\.\\d+)*)(?![\\p{L}\\p{N}_])`, "giu");
  doc.descendants((node, pos, parent) => {
    if (!node.isText || !node.text || parent?.type.spec.code || node.marks.some((m) => m.type.spec.code)) return;
    for (const m of node.text.matchAll(refs)) {
      const right = renamed.get(`${m[1].toLowerCase()} ${m[3]}`);
      const from = pos + m.index + m[1].length + m[2].length;
      if (right && right !== m[3] && !edits.some((e) => e.from === from)) edits.push({ from, to: from + m[3].length, text: right });
    }
  });
  for (const e of edits.sort((a, b) => b.from - a.from)) tr.insertText(e.text, e.from, e.to);
  return tr;
}

// ------------------------------------------------------------------ "Unit 2:" in front of a title

/** Titles that begin with their level and a number, which the labels beside them say already. */
export function prefixed(doc: PMNode): { pos: number; prefix: string; title: string }[] {
  const found: { pos: number; prefix: string; title: string }[] = [];
  doc.forEach((node, pos) => {
    if (node.type.name !== "heading") return;
    const title = withoutPrefix(node.textContent);
    if (title) found.push({ pos, title, prefix: node.textContent.slice(0, node.textContent.length - title.length) });
  });
  return found;
}

/** Take the prefixes off. What each part is stays marked on its heading ({.unit}), since the title no longer says. */
export function dropPrefixes(tr: Transaction): Transaction {
  for (const { pos, prefix } of prefixed(tr.doc).reverse()) {
    const node = tr.doc.nodeAt(pos)!;
    const attrs = parseAttrs(node.attrs.pandocAttrs);
    const level = levelOf(node.textContent, attrs.classes);
    if (level && !assessmentOf(attrs.classes) && !attrs.classes.some(isLevel)) tr.setNodeAttribute(pos, "pandocAttrs", formatAttrs({ ...attrs, classes: [...attrs.classes, level] }));
    tr.delete(pos + 1, pos + 1 + prefix.length);
  }
  return tr;
}
