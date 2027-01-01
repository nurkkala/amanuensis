// Turns editor nodes back into Markdown. Plain text is escaped only where the lexer
// would otherwise read it as syntax, so prices, snake_case and [ ] stay as they are.
import type { JSONContent } from "@tiptap/core";
import type { Token } from "marked";
import { citationAtStart, parseCitation } from "../../lib/pandoc";
import { citationSource } from "../citation";
import { imageSource } from "./nodes";

export type Mk = { type: string; attrs?: Record<string, any> };

export interface InlineEnv {
  /** Tokenise a run of inline Markdown. */
  lexInline: (src: string) => Token[];
  /** Markdown for an inline node this file doesn't know. */
  renderOther: (node: JSONContent) => string;
  /** Delimiters for a mark this file doesn't know. */
  delimiters: (mark: Mk) => [string, string];
  /** Is `label` defined in the document as a link to `href`? */
  linkTarget: (label: string, href: string) => boolean;
}

const WORD = /[\p{L}\p{N}]/u;
const HUGGING = new Set(["bold", "italic", "strike", "highlight", "superscript", "subscript", "underline"]);
/** Outermost first. */
const ORDER = ["link", "highlight", "underline", "bold", "italic", "strike", "superscript", "subscript"];
const LEAF_MARKS = new Set(["written", "rawInline", "code"]);

const markKey = (m: Mk) => `${m.type}${JSON.stringify(m.attrs ?? {})}`;
const hasMark = (n: JSONContent, type: string) => (n.marks ?? []).find((m) => m.type === type) as Mk | undefined;

/** The source of an inline atom, as Amanuensis (the AI) and the file see it. */
export function atomSource(type: string, attrs: Record<string, any>): string | null {
  switch (type) {
    case "inlineMath": {
      const d = attrs.display ? "$$" : "$";
      return `${d}${attrs.latex ?? ""}${d}`;
    }
    case "citation":
      return citationSource(attrs);
    case "footnoteRef":
      return `[^${attrs.label}]`;
    case "inlineImage":
      return imageSource(attrs);
    default:
      return null;
  }
}

/** Output under construction, with what each stretch of it is meant to be. */
interface Out {
  text: string;
  /** Characters of plain text that could be read as syntax. */
  candidates: number[];
  /** Characters that must be read as syntax. */
  syntax: number[];
  /** Formulas and citations whose meaning depends on the character after them. */
  open: { from: number; to: number; cites: boolean }[];
}

const SPECIAL = /[\\`*_[\]~<&$@^=!{|]/;

function addText(out: Out, s: string) {
  for (const c of s) {
    if (SPECIAL.test(c)) out.candidates.push(out.text.length);
    out.text += c;
  }
}
function addSyntax(out: Out, s: string) {
  for (let i = 0; i < s.length; i++) out.syntax.push(out.text.length + i);
  out.text += s;
}

function codeSpan(text: string): string {
  const runs = text.match(/`+/g)?.map((r) => r.length) ?? [];
  let n = 1;
  while (runs.includes(n)) n++;
  const pad = /^`|`$|^ .*[^ ].* $/.test(text) ? " " : "";
  return "`".repeat(n) + pad + text.replace(/\n/g, " ") + pad + "`".repeat(n);
}

/** Emphasis can't start or end with a space, nor with punctuation against a word. */
function trimMarks(nodes: JSONContent[]): JSONContent[] {
  let list = nodes.map((n) => ({ ...n, marks: n.marks ?? [] }));
  // Bold typed next to bold is one run, whichever delimiter each was written with.
  list.forEach((n, i) => {
    n.marks = n.marks.map((m) => ((m.type === "bold" || m.type === "italic") && i && hasMark(list[i - 1], m.type)) || m);
  });
  for (const type of HUGGING) {
    const has = (n: JSONContent | undefined) => !!n && !!hasMark(n, type);
    const without = (n: JSONContent) => ({ ...n, marks: n.marks!.filter((m) => m.type !== type) });
    const next: typeof list = [];
    list.forEach((n, i) => {
      if (!has(n) || n.type !== "text" || hasMark(n, "code")) return void next.push(n);
      const same = (o: JSONContent | undefined) => has(o) && markKey(hasMark(o!, type)!) === markKey(hasMark(n, type)!);
      let text = n.text ?? "";
      let head = "";
      let tail = "";
      if (!same(list[i - 1])) head = /^\s*/.exec(text)![0];
      if (!same(list[i + 1])) tail = /\s*$/.exec(text.slice(head.length))![0];
      text = text.slice(head.length, text.length - tail.length);
      if ((type === "bold" || type === "italic") && text && !hasMark(n, "rawInline")) {
        const before = head || (list[i - 1]?.type === "text" ? list[i - 1].text!.at(-1) : "") || "";
        const after = tail || (list[i + 1]?.type === "text" ? list[i + 1].text![0] : "") || "";
        if (!same(list[i + 1]) && !tail && WORD.test(after)) {
          const m = /[\p{P}\p{S}]+$/u.exec(text);
          if (m) (tail = m[0]), (text = text.slice(0, -tail.length));
        }
        if (!same(list[i - 1]) && !head && WORD.test(before.at(-1) ?? "")) {
          const m = /^[\p{P}\p{S}]+/u.exec(text);
          if (m) (head = m[0]), (text = text.slice(head.length));
        }
      }
      if (head) next.push(without({ ...n, text: head }) as (typeof list)[number]);
      if (text) next.push({ ...n, text });
      if (tail) next.push(without({ ...n, text: tail }) as (typeof list)[number]);
    });
    list = next;
  }
  return list;
}

function leaf(out: Out, n: JSONContent, env: InlineEnv, marks: Mk[], opts: InlineOptions) {
  if (n.type === "text") {
    const text = n.text ?? "";
    if (hasMark(n, "rawInline")) {
      out.text += hasMark(n, "written")?.attrs?.source === "\n" && !opts.oneLine ? "\n" : opts.oneLine ? text.replace(/\n/g, " ") : text;
      return;
    }
    if (hasMark(n, "code")) return addSyntax(out, codeSpan(text));
    const written = hasMark(n, "written")?.attrs;
    if (written?.shown && text && text === String(written.shown).repeat(text.length / written.shown.length)) {
      if (written.source !== "\n") out.text += String(written.source).repeat(text.length / written.shown.length);
      else out.text += opts.oneLine ? " " : "\n";
      return;
    }
    const tight = marks.some((m) => m.type === "superscript" || m.type === "subscript");
    if (!tight || !/\s/.test(text)) return addText(out, opts.oneLine ? text.replace(/\n/g, " ") : text);
    for (const part of text.split(/(\s)/)) /^\s$/.test(part) ? (out.text += "\\ ") : addText(out, part);
    return;
  }
  if (n.type === "hardBreak") {
    const marker = n.attrs?.marker as string | null;
    if (opts.oneLine) out.text += marker?.startsWith("<") ? marker.trimEnd() : "<br>";
    else out.text += marker ? (marker.startsWith("<") ? marker : `${marker}\n`) : "  \n";
    return;
  }
  const from = out.text.length;
  out.text += atomSource(n.type ?? "", n.attrs ?? {}) ?? env.renderOther(n);
  const cites = n.type === "citation";
  if (cites ? !/[\]}]$/.test(out.text) : n.type === "inlineMath" && !n.attrs?.display) out.open.push({ from, to: out.text.length, cites });
}

/**
 * Keep formulas and citations apart from text that would change them: `$x$7` isn't a formula, and
 * `@key7` cites something else. The digit becomes an entity, and the key goes in braces.
 */
function separate(out: Out) {
  const edits: { at: number; cut: number; put: string }[] = [];
  for (const { from, to, cites } of out.open) {
    if (!cites) {
      if (/\d/.test(out.text[to] ?? "")) edits.push({ at: to, cut: 1, put: `&#${out.text.charCodeAt(to)};` });
      continue;
    }
    const keyOf = (source: string | null) => source && parseCitation(source)?.items[0].key;
    const source = out.text.slice(from, to);
    if (keyOf(citationAtStart(out.text.slice(from))) === keyOf(source)) continue;
    edits.push({ at: from + source.indexOf("@") + 1, cut: 0, put: "{" }, { at: to, cut: 0, put: "}" });
  }
  const moved = (i: number) => edits.reduce((n, e) => (e.at <= i ? n + e.put.length - e.cut : n), i);
  out.candidates = out.candidates.map(moved);
  out.syntax = out.syntax.map(moved);
  for (const e of edits.reverse()) out.text = out.text.slice(0, e.at) + e.put + out.text.slice(e.at + e.cut);
}

const outerMarks = (n: JSONContent) => ((n.marks ?? []) as Mk[]).filter((m) => !LEAF_MARKS.has(m.type));

function run(out: Out, nodes: JSONContent[], env: InlineEnv, open: Mk[], opts: InlineOptions, around: { before: string; after: string }) {
  const isOpen = new Set(open.map(markKey));
  for (let i = 0; i < nodes.length; ) {
    const marks = outerMarks(nodes[i]).filter((m) => !isOpen.has(markKey(m)));
    if (!marks.length) {
      leaf(out, nodes[i], env, open, opts);
      i++;
      continue;
    }
    // Open the mark that runs furthest; the rest nest inside it.
    const reach = (m: Mk) => {
      let j = i + 1;
      while (j < nodes.length && outerMarks(nodes[j]).some((x) => markKey(x) === markKey(m))) j++;
      return j;
    };
    // `[*x*][]` would change the label it refers to, so such links go inside emphasis.
    const rank = (m: Mk) => (/^(shortcut|collapsed):/.test(m.attrs?.form ?? "") ? 99 : (ORDER.indexOf(m.type) + ORDER.length + 1) % (ORDER.length + 1));
    const mark = marks.reduce((a, b) => (reach(b) > reach(a) || (reach(b) === reach(a) && rank(b) < rank(a)) ? b : a));
    const end = reach(mark);
    const inner = nodes.slice(i, end);
    const charAt = (n: JSONContent | undefined, at: 0 | -1) => (n?.type === "text" ? n.text!.at(at)! : "");
    const before = out.text.at(-1) ?? around.before;
    const after = charAt(nodes[end], 0) || (nodes[end] ? "" : around.after);
    const nextEmphasised = !!nodes[end] && outerMarks(nodes[end]).some((m) => m.type === "bold" || m.type === "italic");
    const [a, b] = delims(mark, inner, env, { before, after, nextEmphasised });
    if (!a && mark.type === "link") {
      // A bare address is written as it is.
      out.text += inner.map((n) => n.text).join("");
      i = end;
      continue;
    }
    addSyntax(out, a);
    run(out, inner, env, [...open, mark], opts, { before: a.at(-1) ?? before, after: b[0] ?? after });
    addSyntax(out, b);
    i = end;
  }
}

function delims(mark: Mk, inner: JSONContent[], env: InlineEnv, near: { before: string; after: string; nextEmphasised: boolean }): [string, string] {
  switch (mark.type) {
    case "bold":
    case "italic": {
      const n = mark.type === "bold" ? 2 : 1;
      const intraword = WORD.test(near.before) || WORD.test(near.after);
      let c = mark.attrs?.marker?.[0] === "_" ? "_" : "*";
      if (!mark.attrs?.marker && (near.before === "*" || near.nextEmphasised)) c = "_";
      if (intraword) c = "*";
      return [c.repeat(n), c.repeat(n)];
    }
    case "strike":
      return ["~~", "~~"];
    case "highlight":
      return ["==", "=="];
    case "superscript":
      return ["^", "^"];
    case "subscript":
      return ["~", "~"];
    case "underline":
      return ["<u>", "</u>"];
    case "link":
      return linkDelims(mark.attrs ?? {}, inner, env);
    default:
      return env.delimiters(mark);
  }
}

function linkDelims(a: Record<string, any>, inner: JSONContent[], env: InlineEnv): [string, string] {
  const href = String(a.href ?? "");
  const form = a.form as string | null;
  const text = inner.map((n) => n.text ?? "\ufffc").join("");
  const plain = inner.every((n) => n.type === "text" && !hasMark(n, "code") && outerMarks(n).length === 1);
  const isUrl = plain && (href === text || href === `mailto:${text}`) && !/[\s<>]/.test(text) && !a.title;
  if (isUrl && form === "bare") return ["", ""];
  if (isUrl && (form === "angle" || (!form && /^https?:\/\//.test(text)))) return ["<", ">"];
  // A reference link stays one while its target is still defined. `[text][]` and `[text]`
  // are their own label, so their text must be unchanged too.
  const ref = /^(full|collapsed|shortcut):([\s\S]*)$/.exec(form ?? "");
  if (ref && env.linkTarget(ref[2], href)) {
    if (ref[1] === "full") return ["[", `][${ref[2]}]`];
    const bare = inner.map((n) => ({ ...n, marks: (n.marks ?? []).filter((m) => m.type !== "link") }));
    if (renderInline(bare, env) === ref[2]) return ["[", ref[1] === "collapsed" ? "][]" : "]"];
  }
  const balanced = !/[\s<>]/.test(href) && (href.match(/\(/g)?.length ?? 0) === (href.match(/\)/g)?.length ?? 0);
  const title = a.title ? ` "${String(a.title).replace(/["\\]/g, "\\$&")}"` : "";
  return ["[", `](${balanced ? href : `<${href.replace(/[<>]/g, "\\$&")}>`}${title})`];
}

// ------------------------------------------------------------------ escaping

interface InlineOptions {
  /** Table cells and headings can't contain line breaks. */
  oneLine?: boolean;
}

/** Which stretches of `src` the lexer reads as plain text, and where each construct starts. */
function readAsText(tokens: Token[], from: number, text: Uint8Array, owner: Int32Array) {
  let at = from;
  for (const t of tokens as (Token & { tokens?: Token[] })[]) {
    const end = at + t.raw.length;
    const bareUrl = t.type === "link" && t.raw === (t as { text?: string }).text;
    if ((t.type === "text" && !t.tokens?.length) || bareUrl) text.fill(1, at, end);
    else {
      owner.fill(at, at, end);
      if (t.tokens?.length) {
        const inner = t.tokens.map((x) => x.raw).join("");
        const offset = t.raw.indexOf(inner, t.type === "text" ? 0 : 1);
        if (offset >= 0) readAsText(t.tokens, at + offset, text, owner);
      }
    }
    at = end;
  }
}

/** Escape as few of the candidate characters as will make them all read as text. */
function escapeMinimal(out: Out, env: InlineEnv): string {
  const escaped = new Set<number>();
  const build = () => {
    let s = "";
    const where = new Int32Array(out.text.length + 1);
    for (let i = 0; i < out.text.length; i++) {
      if (escaped.has(i)) s += "\\";
      where[i] = s.length;
      s += out.text[i];
    }
    return { s, where };
  };
  const candidates = out.candidates.filter((i) => out.text[i] !== "|");
  if (!candidates.length) return out.text;
  for (let round = 0; round < 60; round++) {
    const { s, where } = build();
    const text = new Uint8Array(s.length);
    const owner = new Int32Array(s.length).fill(-1);
    readAsText(env.lexInline(s), 0, text, owner);
    const bad = candidates.filter((i) => !escaped.has(i) && !text[where[i]]);
    if (!bad.length) {
      // Text that swallowed our own delimiters has to give way entirely.
      if (out.syntax.every((i) => !text[where[i]] || /[<>]/.test(out.text[i]))) return s;
      break;
    }
    // The first character of each misread construct is usually enough.
    const seen = new Set<number>();
    for (const i of bad) {
      const o = owner[where[i]];
      if (!seen.has(o)) escaped.add(i);
      seen.add(o);
    }
  }
  candidates.forEach((i) => /[=!{&@^]/.test(out.text[i]) || escaped.add(i));
  return build().s;
}

export function renderInline(nodes: JSONContent[], env: InlineEnv, opts: InlineOptions = {}): string {
  const list = trimMarks(nodes).filter((n) => n.type !== "text" || n.text);
  const out: Out = { text: "", candidates: [], syntax: [], open: [] };
  run(out, list, env, [], opts, { before: "", after: "" });
  separate(out);
  return escapeMinimal(out, env);
}

/** Escape line starts that would begin a list, heading, quotation or other block. */
export function protectLines(text: string, isParagraph: (s: string) => boolean): string {
  if (isParagraph(text)) return text;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const m = /^([ \t]*)(?:(\d+)([.)])(?=\s|$)|([#>+\-*|:~=`[$\\<]))/.exec(lines[i]);
    if (!m) continue;
    const at = m[1].length + (m[2]?.length ?? 0);
    const fixed = `${lines[i].slice(0, at)}\\${lines[i].slice(at)}`;
    // Only if this line is what breaks the paragraph.
    if (i === 0 ? isParagraph(lines[0]) && isParagraph(lines.slice(0, 2).join("\n")) : isParagraph(lines.slice(0, i + 1).join("\n"))) continue;
    if (m[4] === "\\") continue;
    lines[i] = fixed;
  }
  const out = lines.join("\n");
  return isParagraph(out) ? out : text;
}

