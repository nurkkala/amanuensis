// The document as the checks see it: one block per run of text, with a map from each
// character back to its document position, and everything that isn't the author's own
// prose (code, math, URLs, quotations) blanked out.
import { figureLanguage } from "../../../shared/figures";
import { buildIndex } from "../../editor/crossrefs";
import { lookup } from "../crossref";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { CheckSection, Place } from "../../../shared/checks";
import { citationSource } from "../../editor/citation";
import { parseCitation } from "../pandoc";

/** Stands in for anything a check must not read. Never part of a word. */
export const BLANK = "\uFFFC";

export type BlockKind = "heading" | "paragraph" | "list" | "cell" | "quote";

export interface Block {
  kind: BlockKind;
  level: number;
  /** Prose only: code, math, URLs and quotations are BLANK, character for character. */
  text: string;
  /** The same length as `text`, with nothing blanked but inline atoms. */
  full: string;
  /** Document position of each character. */
  map: number[];
  /** Changes wherever the formatting does. */
  marks: number[];
  /** Index into `sections`; 0 is the text before the first heading. */
  section: number;
  links: { start: number; end: number; href: string }[];
}

export interface Section {
  title: string;
  level: number;
  /** Position of the heading (0 for the opening text). */
  pos: number;
  heading: Block | null;
  /** Whether anything but headings and notes sits directly under it. */
  hasBody: boolean;
  /** Lines for the AI checks: one per text block or table row, code blocks left out. */
  lines: { text: string; map: number[] }[];
}

export interface DocModel {
  doc: PMNode;
  blocks: Block[];
  sections: Section[];
  counts: { images: number; tables: number; equations: number };
  /** Pandoc-style identifiers defined anywhere in the document ("fig:x", "sec:y"). */
  labels: Set<string>;
  citations: { key: string; pos: number; section: number }[];
}

const EXT = "md|markdown|txt|json|jsonc|ya?ml|toml|ini|cfg|conf|env|tsx?|jsx?|mjs|cjs|css|html?|xml|csv|tsv|py|rb|go|rs|java|kt|c|cc|cpp|h|hpp|sh|zsh|bash|sql|pdf|docx?|xlsx?|pptx?|png|jpe?g|svg|gif|log|lock|exe|zip|gz|tar|tex|bib";
const NOT_PROSE = [
  /https?:\/\/[^\s<>()]+/g,
  /\bwww\.[^\s<>()]+/g,
  /[\w.+-]+@[\w-]+\.[\w.]+/g,
  /(?<![\w)])(?:~|\.{1,2})?\/[\w.-]+(?:\/[\w.*-]+)*\/?/g, // paths
  /\b[\w.-]+(?:\/[\w.-]+)+\.\w{1,5}\b/g,
  new RegExp(`(?<![\\w/])[\\w-][\\w.-]*\\.(?:${EXT})\\b`, "g"),
  /\{[#.][^{}\n]*\}/g, // Pandoc attributes
  /\[\^[^\]\s]+\]/g, // footnote marks
  /\[(?:[^\]\n]*\s)?-?@[\w:./-]+[^\]\n]*\]/g, // citations left as text
  /“[^“”]{1,400}”/g,
  /"[^"\n]{1,400}"/g,
  /«[^«»]{1,400}»/g,
  /`[^`\n]+`/g,
  /<!--[\s\S]*?-->/g,
  /<\/?[a-z][^<>\n]{0,300}>/gi, // HTML left as text
];

export function blankOut(text: string): string {
  let out = text;
  for (const re of NOT_PROSE) out = out.replace(re, (m) => BLANK.repeat(m.length));
  return out;
}

const NO_TEXT = new Set(["codeBlock", "blockMath", "horizontalRule", "sectionNote", "rawBlock"]);

export function buildModel(doc: PMNode): DocModel {
  const blocks: Block[] = [];
  const sections: Section[] = [{ title: "", level: 0, pos: 0, heading: null, hasBody: false, lines: [] }];
  const counts = { images: 0, tables: 0, equations: 0 };
  const labels = new Set<string>();
  const citations: DocModel["citations"] = [];
  const now = () => sections[sections.length - 1];

  const textblock = (node: PMNode, pos: number, kind: BlockKind) => {
    let full = "";
    let prose = "";
    let line = "";
    const map: number[] = [];
    const lineMap: number[] = [];
    const marks: number[] = [];
    const links: Block["links"] = [];
    let run = 0;
    node.forEach((child, offset) => {
      const abs = pos + 1 + offset;
      run++;
      if (child.isText) {
        const t = child.text ?? "";
        const code = child.marks.some((m) => m.type.name === "code" || m.type.name === "rawInline");
        const struck = child.marks.some((m) => m.type.name === "strike");
        const link = child.marks.find((m) => m.type.name === "link");
        if (link) links.push({ start: full.length, end: full.length + t.length, href: String(link.attrs.href ?? "") });
        full += t;
        prose += code || struck ? BLANK.repeat(t.length) : t;
        line += t;
        for (let i = 0; i < t.length; i++) {
          map.push(abs + i);
          lineMap.push(abs + i);
          marks.push(run);
        }
        return;
      }
      const brk = child.type.name === "hardBreak";
      full += brk ? "\n" : BLANK;
      prose += brk ? "\n" : BLANK;
      map.push(abs);
      marks.push(run);
      if (child.type.name === "image" || child.type.name === "inlineImage") counts.images++;
      if (child.type.name === "citation")
        for (const { key } of parseCitation(citationSource(child.attrs))?.items ?? []) citations.push({ key, pos: abs, section: sections.length - 1 });
      const shown = brk ? " " : child.type.name === "inlineMath" ? `$${child.attrs.latex}$` : "";
      line += shown;
      for (let i = 0; i < shown.length; i++) lineMap.push(abs);
    });
    for (const m of full.matchAll(/\{#([\w:.-]+)/g)) labels.add(m[1]);
    const block: Block = { kind, level: kind === "heading" ? Number(node.attrs.level) || 1 : 0, full, text: blankOut(prose), map, marks, section: sections.length - 1, links };
    return { block, line: { text: line, map: lineMap } };
  };

  const walk = (node: PMNode, pos: number, kind: BlockKind) => {
    const name = node.type.name;
    for (const v of Object.values(node.attrs ?? {})) if (typeof v === "string") for (const m of v.matchAll(/#([a-z]+:[\w.-]+)/g)) labels.add(m[1]);
    for (const k of ["id", "label", "identifier"]) if (typeof node.attrs?.[k] === "string" && node.attrs[k]) labels.add(String(node.attrs[k]).replace(/^#/, ""));
    if (name === "rawBlock") for (const m of node.textContent.matchAll(/\{[^{}\n]*#([\w:.-]+)/g)) labels.add(m[1]);
    if (name === "blockMath") counts.equations++;
    if (name === "image" || (name === "codeBlock" && figureLanguage([String(node.attrs.language ?? "")]))) counts.images++;
    if (name === "table") counts.tables++;
    if (NO_TEXT.has(name)) {
      if (name !== "sectionNote") now().hasBody = true;
      return;
    }
    if (name === "heading") {
      sections.push({ title: node.textContent.replace(/\s*\{#[^}]*\}\s*$/, ""), level: Number(node.attrs.level) || 1, pos, heading: null, hasBody: false, lines: [] });
      const { block } = textblock(node, pos, "heading");
      blocks.push(block);
      now().heading = block;
      return;
    }
    if (node.isTextblock) {
      const { block, line } = textblock(node, pos, kind);
      if (!block.full.trim()) return;
      now().hasBody = true;
      blocks.push(block);
      if (line.text.trim()) now().lines.push(line);
      return;
    }
    if (name === "tableRow") {
      const before = now().lines.length;
      node.forEach((c, o) => walk(c, pos + 1 + o, "cell"));
      // One line per row, so the model sees which cells belong together.
      const cells = now().lines.splice(before);
      if (cells.length) {
        const row = { text: "", map: [] as number[] };
        cells.forEach((c, i) => {
          if (i) {
            row.text += " | ";
            const at = row.map[row.map.length - 1] ?? pos;
            row.map.push(at, at, at);
          }
          row.text += c.text;
          row.map.push(...c.map);
        });
        now().lines.push(row);
      }
      return;
    }
    if (node.isAtom) {
      now().hasBody = true;
      return;
    }
    const inner: BlockKind = name === "blockquote" ? "quote" : /List$|[lL]istItem|taskItem/.test(name) && kind !== "quote" ? "list" : name === "table" ? "cell" : kind;
    node.forEach((c, o) => walk(c, pos + 1 + o, inner));
  };
  doc.forEach((node, offset) => walk(node, offset, "paragraph"));
  // Whatever the editor can find, such as a section by the id its heading gets by itself, isn't missing.
  const index = buildIndex(doc, false);
  for (const { key } of citations) if (lookup(index, key)) labels.add(key);
  return { doc, blocks, sections, counts, labels, citations };
}

/** The author's own prose: no quotations. */
export const prose = (d: DocModel) => d.blocks.filter((b) => b.kind !== "quote");

/** Some 40 characters either side, cut between words. */
function context(text: string, start: number, end: number) {
  const clean = (s: string) => s.replace(/\uFFFC/g, "…").replace(/\s+/g, " ");
  const before = start > 40 ? `…${text.slice(start - 40, start).replace(/^\S*\s/, "")}` : text.slice(0, start);
  const after = text.length > end + 40 ? `${text.slice(end, end + 40).replace(/\s\S*$/, "")}…` : text.slice(end);
  return { before: clean(before), after: clean(after) };
}

export function place(d: DocModel, b: Block, start: number, end: number): Place {
  return {
    from: b.map[start],
    to: b.map[end - 1] + 1,
    text: b.full.slice(start, end),
    ...context(b.full, start, end),
    section: d.sections[b.section]?.title ?? "",
  };
}

// ------------------------------------------------------------------ sentences and words

const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|etc|cf|vs|approx|fig|figs|eq|eqs|sec|ch|no|nos|vol|pp?|al|dr|mr|mrs|ms|prof|st|inc|ltd|jr|sr|dept|est|max|min|ref|refs|[A-Z])\.$/i;

/** Sentence ranges within a block's text. */
export function sentences(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  let start = 0;
  const push = (end: number) => {
    let a = start;
    let b = end;
    while (a < b && /\s/.test(text[a])) a++;
    while (b > a && /\s/.test(text[b - 1])) b--;
    if (b > a) out.push({ start: a, end: b });
    start = end;
  };
  for (const m of text.matchAll(/[.!?]+["”’')\]]*(?=\s+["“‘'([\uFFFC]*[\p{Lu}\d\uFFFC])|\n+/gu)) {
    const end = m.index + m[0].length;
    if (m[0].startsWith(".") && ABBREVIATION.test(text.slice(Math.max(start, end - 9), end))) continue;
    push(end);
  }
  push(text.length);
  return out;
}

export interface Word {
  w: string;
  lower: string;
  start: number;
  end: number;
  /** First word of a sentence, a heading, a cell or a list item (so its capital means nothing). */
  first: boolean;
}

const WORD = /\p{L}[\p{L}\p{N}]*(?:[-'’]\p{L}[\p{L}\p{N}]*)*/gu;

export function words(text: string): Word[] {
  const out: Word[] = [];
  for (const m of text.matchAll(WORD)) {
    const lead = text.slice(Math.max(0, m.index - 12), m.index);
    const first = m.index === 0 || /(?:^|[.!?:;—–•\n\uFFFC]["”’')\]]*)[\s"“‘'([*]*$/u.test(lead);
    out.push({ w: m[0], lower: m[0].toLowerCase().replace(/’/g, "'"), start: m.index, end: m.index + m[0].length, first });
  }
  return out;
}

const cache = new WeakMap<Block, Word[]>();
export function wordsOf(b: Block): Word[] {
  let w = cache.get(b);
  if (!w) cache.set(b, (w = words(b.text)));
  return w;
}

// ------------------------------------------------------------------ quotes from the AI checks

/** The document as the AI checks read it. */
export function aiSections(d: DocModel): CheckSection[] {
  return d.sections.map((s) => ({ title: s.title, text: s.lines.map((l) => l.text).join("\n") }));
}

/** Where a verbatim quote is now: in its own section if possible, otherwise anywhere. */
export function locateQuote(d: DocModel, quote: string, section?: string): Place | null {
  if (!quote.trim()) return null;
  const order = [...d.sections].sort((a, b) => Number(b.title === section) - Number(a.title === section));
  for (const s of order)
    for (const l of s.lines) {
      const at = l.text.indexOf(quote);
      if (at < 0) continue;
      return { from: l.map[at], to: l.map[at + quote.length - 1] + 1, text: quote, ...context(l.text, at, at + quote.length), section: s.title };
    }
  return null;
}
