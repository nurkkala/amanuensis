import {rolePrefix, validRole} from "../../shared/sectionRoles.js";
// Works on Pandoc's JSON document tree, between reading and writing: the one place where
// everything in the document is checked before anything is made from it.
import type { ExportWarning } from "../../shared/export.js";
import { diagramKey } from "../../shared/export.js";
import { numberParts, partPrefix, withoutPrefix, type Level } from "../../shared/curriculum.js";
import { figureLanguage } from "../../shared/figures.js";
import type { Picture } from "./images.js";
import { sanitiseSvg, svgSize } from "./svg.js";

export interface Node {
  t: string;
  c?: any;
}
export type Inline = Node;
export type Block = Node;
export type MetaValue = Node;
export interface PandocDoc {
  "pandoc-api-version": number[];
  meta: Record<string, MetaValue>;
  blocks: Block[];
}
type Attr = [string, string[], [string, string][]];

const isNode = (v: unknown): v is Node => typeof v === "object" && v !== null && typeof (v as Node).t === "string";
const isAttr = (v: unknown): v is Attr => Array.isArray(v) && v.length === 3 && typeof v[0] === "string" && Array.isArray(v[1]) && Array.isArray(v[2]) && v[1].every((x) => typeof x === "string") && v[2].every((x) => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && typeof x[1] === "string");

/** Rebuild the tree bottom-up. `visit` returns a node, or a list to put in its place. */
export function transform(value: any, visit: (n: Node) => Node | Node[]): any {
  if (Array.isArray(value)) {
    return value.flatMap((v) => {
      if (!isNode(v)) return [transform(v, visit)];
      const next = visit({ ...v, ...("c" in v ? { c: transform(v.c, visit) } : {}) });
      return Array.isArray(next) ? next : [next];
    });
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = transform(v, visit);
    return out;
  }
  return value;
}

export function plainText(value: any): string {
  if (Array.isArray(value)) return value.map(plainText).join("");
  if (!isNode(value)) return "";
  if (value.t === "Str") return value.c;
  if (value.t === "Space" || value.t === "SoftBreak" || value.t === "LineBreak") return " ";
  if (value.t === "Math" || value.t === "Code") return value.c[1];
  return plainText(value.c);
}

// ------------------------------------------------------------------ making it safe

const SIZE = /^\d+(\.\d+)?(px|cm|mm|in|pt|em|%)?$/;

function safeAttr([id, classes, keys]: Attr): Attr {
  return [
    id,
    classes.filter((c) => /^[\w.+#-]+$/.test(c)),
    keys.filter(([k, v]) => ((k === "width" || k === "height") && SIZE.test(v)) || (k === "startFrom" && /^\d+$/.test(v)) || (k === "lang" && /^[\w-]+$/.test(v)) || (k === "dir" && /^(rtl|ltr)$/.test(v)) || k === "custom-style" || (k === "section-role" && validRole.test(v))),
  ];
}

/** TeX that can read or write files, or disguise doing so. It has no place in an equation. */
const TEX_IO = /\\(input|include|includegraphics|InputIfFileExists|IfFileExists|openin|openout|read|readline|write|immediate|closein|closeout|catcode|csname|scantokens|special|directlua|latelua|luaexec|usepackage|RequirePackage|documentclass|verbatiminput|lstinputlisting|includepdf|pdf[a-z]*|XeTeX[a-zA-Z]*|shipout|every[a-z]+|output)(?![A-Za-z])|\\@|\^\^/;

/**
 * `align` and friends stand on their own in LaTeX, but people write them inside $$…$$, where
 * LaTeX wants `aligned`. They'd also add numbers of their own beside the document's.
 */
export function innerMath(tex: string): string {
  return tex.replace(/\\(begin|end)\{(align|gather|equation)\*?\}/g, (_, side, env) => (env === "equation" ? "" : `\\${side}{${env === "align" ? "aligned" : "gathered"}}`));
}

export interface SafetyResult {
  doc: PandocDoc;
  warnings: ExportWarning[];
}

/** Drop anything raw, unknown attributes, unsafe links and file-reading TeX; drop or keep purpose notes. */
export function makeSafe(doc: PandocDoc, keepNotes: boolean): SafetyResult {
  const warnings: ExportWarning[] = [];
  const ids = new Set<string>();
  const attrs = (v: any): any => {
    if (isAttr(v)) {
      const safe = safeAttr(v);
      if (safe[0]) ids.add(safe[0]);
      return safe;
    }
    return Array.isArray(v) ? v.map(attrs) : v;
  };
  const blocks: Block[] = transform(doc.blocks, (n) => {
    if (n.t === "RawBlock" || n.t === "RawInline") return [];
    if (n.t === "Math" && TEX_IO.test(n.c[1])) {
      warnings.push({ kind: "math", message: "An equation uses a TeX command that isn't allowed in exports, so its source is shown instead.", detail: n.c[1].trim() });
      return { t: "Code", c: [["", [], []], n.c[1].trim()] };
    }
    if (n.t === "Math") return { t: "Math", c: [n.c[0], innerMath(n.c[1])] };
    if (n.t === "Div" && n.c[0][1].includes("purpose-note")) {
      if (!keepNotes) return [];
      const [first, ...rest] = n.c[1] as Block[];
      const label: Inline[] = [{ t: "Strong", c: [{ t: "Str", c: "Purpose:" }] }, { t: "Space" }];
      return { t: "Div", c: [["", ["purpose-note"], [["custom-style", "Purpose Note"]]], [{ ...first, c: [...label, ...(first?.c ?? [])] }, ...rest]] };
    }
    // Code blocks keep their caption, for addDiagrams (Mermaid) and crossref.lua (listings).
    if (n.t === "CodeBlock") {
      const [id, classes, keys] = n.c[0] as Attr;
      if (id) ids.add(id);
      const safe = safeAttr([id, classes, keys]);
      return { t: n.t, c: [[id, safe[1], [...safe[2], ...keys.filter(([k]) => k === "caption")]], n.c[1]] };
    }
    // A labelled picture without a caption is still a figure, even if its file turns out to be missing.
    if (n.t === "Para" && n.c.length === 1 && n.c[0].t === "Image" && /^fig:./.test(n.c[0].c[0][0])) {
      const [[id, ...rest], ...image] = n.c[0].c;
      return { t: "Figure", c: [[id, [], []], [null, []], [{ t: "Plain", c: [{ t: "Image", c: [["", ...rest], ...image] }] }]] };
    }
    // Cells and rows carry attributes too, so tables are searched all the way down.
    if (["Code", "Header", "Div", "Span", "Link", "Image", "Figure", "Table"].includes(n.t)) return { t: n.t, c: n.t === "Table" ? attrs(n.c) : n.c.map((v: any) => (isAttr(v) ? attrs(v) : v)) };
    return n;
  });
  // Second pass, now that every id is known.
  const linked = transform(blocks, (n) => {
    if (n.t !== "Link") return n;
    const target = String(n.c[2][0]);
    if (target.startsWith("#")) {
      if (ids.has(decodeFragment(target.slice(1)))) return n;
      warnings.push({ kind: "reference", message: `The link “${plainText(n.c[1])}” points to a place that isn't in the document, so it's plain text.` });
      return n.c[1];
    }
    if (/^(https?|mailto|tel|doi):/i.test(target) || !/^[\s\x00-\x1f]*[a-z][a-z0-9+.-]*:/i.test(target)) return n;
    return n.c[1];
  });
  return { doc: { ...doc, meta: {}, blocks: linked }, warnings };
}

const decodeFragment = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The title is separate from the text, so a document's top headings may be level 2. Make them level 1. */
export function promoteHeadings(blocks: Block[]): Block[] {
  let top = 7;
  transform(blocks, (n) => {
    if (n.t === "Header") top = Math.min(top, n.c[0]);
    return n;
  });
  if (top <= 1 || top > 6) return blocks;
  return transform(blocks, (n) => (n.t === "Header" ? { t: "Header", c: [n.c[0] - top + 1, n.c[1], n.c[2]] } : n));
}

/** "Lesson 1.2: " in front of each heading that stands for a level, unless its title says so already. Links to it still work. */
export function nameParts(blocks: Block[], parts: Level[] | null): Block[] {
  const heads = blocks.filter((b) => b.t === "Header");
  const numbers = parts ? numberParts(heads.map((h) => ({ level: h.c[0],classes:h.c[1][1],title:plainText(h.c[2]), unnumbered: h.c[1][1].includes("unnumbered") })), parts) : [];
  const prefix = new Map(heads.map((h, i) => {
    const title = plainText(h.c[2]);
    const [,classes,kv] = h.c[1] as Attr;
    const role = rolePrefix({classes,kv}, title);
    return [h, role.trim() || (!numbers[i]?.activity && withoutPrefix(title) ? "" : partPrefix(numbers[i]).trim())];
  }));
  return blocks.map((b) => (prefix.get(b) ? { t: "Header", c: [b.c[0], b.c[1], [...prefix.get(b)!.split(" ").flatMap((w) => [{ t: "Str", c: w }, { t: "Space" }]), ...b.c[2]]] } : b));
}

/** Typst centres table columns that don't say otherwise. */
export function alignColumns(blocks: Block[]): Block[] {
  return transform(blocks, (n) => (n.t === "Table" ? { t: "Table", c: [n.c[0], n.c[1], n.c[2].map(([align, width]: [Node, Node]) => [align.t === "AlignDefault" ? { t: "AlignLeft" } : align, width]), ...n.c.slice(3)] } : n));
}

// ------------------------------------------------------------------ images and diagrams

export interface PlacedImage {
  picture: Picture;
  /** How wide to show it, when the document doesn't say (drawings have no fixed size of their own). */
  width?: string;
}

/** Replace ```mermaid blocks (and any other language in shared/figures.ts) with the drawings the browser made of them. */
export async function addDiagrams(blocks: Block[], diagrams: Record<string, string>, placed: Map<string, PlacedImage>): Promise<{ blocks: Block[]; missing: number }> {
  const keys = new Map<string, string>();
  const sources = new Map<string, [source: string, language: string]>();
  const entry = (language: string, source: string) => `${language}\n${source}`;
  transform(blocks, (n) => {
    const language = n.t === "CodeBlock" ? figureLanguage(n.c[0][1]) : null;
    if (language) sources.set(entry(language, n.c[1]), [n.c[1], language]);
    return n;
  });
  for (const [k, [source, language]] of sources) keys.set(k, await diagramKey(source, language));
  let missing = 0;
  const out = transform(blocks, (n) => {
    const language = n.t === "CodeBlock" ? figureLanguage(n.c[0][1]) : null;
    if (!language) return n;
    const [[id, , attrs], source] = n.c as [Attr, string];
    const key = keys.get(entry(language, source))!;
    const supplied = Object.hasOwn(diagrams, key) ? diagrams[key] : undefined;
    const svg = typeof supplied === "string" ? sanitiseSvg(supplied) : null;
    const caption = attrs.find(([k]) => k === "caption")?.[1] ?? "";
    const words = (s: string): Inline[] => s.split(/(\s+)/).filter(Boolean).map((w) => (/^\s/.test(w) ? { t: "Space" } : { t: "Str", c: w }));
    // With or without its drawing it's the same figure, so the numbers don't change.
    const figure = (content: Block): Block => ({ t: "Figure", c: [[id, [], []], [null, caption ? [{ t: "Plain", c: words(caption) }] : []], [content]] });
    if (!svg) {
      missing++;
      const code: Block = { t: "CodeBlock", c: [["", [language], []], source] };
      return caption || id ? figure(code) : code;
    }
    const src = `diagram:${key}`;
    placed.set(src, { picture: { type: "svg", data: Buffer.from(svg) } });
    const size = attrs.filter(([k]) => k === "width" || k === "height");
    const image: Inline = { t: "Image", c: [["", ["diagram"], size], words(caption || "Diagram"), [src, ""]] };
    if (!caption && !id) return { t: "Para", c: [image] };
    return figure({ t: "Plain", c: [image] });
  });
  return { blocks: out, missing };
}

export function imageSources(blocks: Block[]): string[] {
  const found = new Set<string>();
  transform(blocks, (n) => {
    if (n.t === "Image") found.add(n.c[2][0]);
    return n;
  });
  return [...found];
}

/** Point every image at its vetted copy, and put words where an image couldn't be included. */
export function placeImages(blocks: Block[], hrefs: Map<string, string>, placed: Map<string, PlacedImage>): Block[] {
  return transform(blocks, (n) => {
    if (n.t !== "Image") return n;
    const [[id, classes, attrs], alt, [src, title]] = n.c as [Attr, Inline[], [string, string]];
    const href = hrefs.get(src);
    if (href) {
      const image = placed.get(src)!;
      const sized = attrs.some(([k]) => k === "width" || k === "height");
      return { t: "Image", c: [[id, classes, sized || !image.width ? attrs : [...attrs, ["width", image.width]]], alt, [href, title]] };
    }
    if (/^https?:/i.test(src)) return { t: "Link", c: [["", [], []], alt.length ? alt : [{ t: "Str", c: src }], [src, ""]] };
    return { t: "Emph", c: [{ t: "Str", c: "[Missing" }, { t: "Space" }, { t: "Str", c: alt.length ? "image:" : "image]" }, ...(alt.length ? [{ t: "Space" }, ...alt, { t: "Str", c: "]" }] : [])] };
  });
}

/** Drawings are shown at their natural size, up to the width of the text. */
export function naturalWidth(picture: Picture): string | undefined {
  if (picture.type !== "svg") return undefined;
  const { width } = svgSize(picture.data.toString("utf8"));
  return `${Math.min(6.5, width / 96).toFixed(2)}in`;
}

// ------------------------------------------------------------------ questions about the document

export function hasCitations(blocks: Block[]): boolean {
  let found = false;
  transform(blocks, (n) => {
    if (n.t === "Cite" && n.c[0].some((c: { citationId: string }) => !/^(fig|tbl|eq|sec|lst):/.test(c.citationId))) found = true;
    return n;
  });
  return found;
}

/** Whether the author already has a heading for the reference list at the end. */
export function endsWithReferencesHeading(blocks: Block[]): boolean {
  const last = blocks.at(-1);
  if (last?.t === "Div" && last.c[0][0] === "refs") return true;
  return last?.t === "Header" && /^\W*(references|bibliography|works cited|reference list|literature cited)\W*$/i.test(plainText(last.c[2]));
}
