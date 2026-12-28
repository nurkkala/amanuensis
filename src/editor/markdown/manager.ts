// Reads and writes the documents. Three layers keep a file intact:
//  1. Every block remembers the exact source it was read from. When saving, a block that
//     is still what that source says is written as that source, byte for byte. Sources are
//     looked up by content, never attached to nodes, so an edit, split, undo or paste
//     can't bring back text that no longer matches.
//  2. Edited blocks are written by serialize.ts, which knows Pandoc's syntax and keeps
//     the author's style (bullets, fences, escapes, line breaks).
//  3. A block that couldn't be regenerated faithfully after an edit is opened as raw
//     Markdown source instead.
import { commands, type AnyExtension, type Editor, type JSONContent } from "@tiptap/core";
import { Markdown, MarkdownManager } from "@tiptap/markdown";
import type { Node as PMNode, Schema } from "@tiptap/pm/model";
import { Marked, type Token, type Tokens } from "marked";
import { captionParts, headingAttrs, installPandoc, REPLACED } from "./lexer";
import { atomSource, protectLines, renderInline, type InlineEnv, type Mk } from "./serialize";
import { imageSource, rawKind } from "./nodes";

type AnyToken = Token & Record<string, any>;
interface Ref {
  label: string;
  href: string;
}
interface Source {
  source: string;
  refs: Ref[];
}
/** A top-level block as it was read, and the whitespace that followed it. */
interface Entry extends Source {
  key: string;
  type: string;
  after: string;
}
interface Layout {
  lead: string;
  entries: Entry[];
  /** Sources of blocks at any depth (list items, table rows…), by content. */
  inner: Map<string, Source>;
}

const asJson = (n: PMNode) => ({ type: n.type.name, attrs: n.attrs });
const LISTS = new Set(["bulletList", "orderedList", "taskList"]);
const normLabel = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const indent = (s: string, by: string) => s.replace(/\n(?!\n|$)/g, `\n${by}`);
const stripEnd = (s: string) => s.replace(/(?:[ \t]*\n)+$/, "");

/**
 * Which blocks are captions of which tables, as Pandoc pairs them: a caption goes with the table
 * after it, or with the one before if that has none yet. Gives [caption, table] indexes.
 */
export function pairCaptions<T>(blocks: T[], isTable: (b: T) => boolean, isCaption: (b: T) => boolean): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < blocks.length - 1; i++) {
    const front = isCaption(blocks[i]) && isTable(blocks[i + 1]);
    if (!front && !(isTable(blocks[i]) && isCaption(blocks[i + 1]))) continue;
    out.push(front ? [i, i + 1] : [i + 1, i]);
    i++;
  }
  return out;
}

/** Is this raw block a table in one of Pandoc's other forms (grid, multiline, simple)? */
export const isRawTable = (source: string) => rawKind(source) === "Table";

/** Code fence language: the first word, or the first class of `{.python #id}`. */
export function fenceLanguage(info: string | null | undefined): string | null {
  if (!info) return null;
  const attrs = /^([^\s{]*)\s*\{([^}]*)\}/.exec(info);
  if (attrs && !attrs[1]) return /(?:^|\s)\.([^\s.]+)/.exec(attrs[2])?.[1] ?? null;
  return info.split(/[\s{]/)[0] || null;
}

export class PandocManager extends MarkdownManager {
  private layout: Layout = { lead: "", entries: [], inner: new Map() };
  private schema: Schema | null = null;
  private refs: Ref[] = [];
  private sources = new WeakMap<object, Source>();
  private keys = new WeakMap<PMNode, string>();
  private targets = new Map<string, string>();
  private links: Record<string, { href: string; title: string | null }> = {};

  constructor(options: { extensions: AnyExtension[] }) {
    // Our own marked instance: Tiptap would bring another version.
    const marked = new Marked();
    super({ ...options, marked: marked as unknown as MarkdownManager["instance"] });
    installPandoc(marked);
  }

  // Tiptap's private registration hook: leave out the tokenizers lexer.ts replaces.
  // (Called from the base constructor, so it can only use module-level state.)
  static {
    const proto = MarkdownManager.prototype as unknown as { registerTokenizer: (t: { name: string }) => void };
    const base = proto.registerTokenizer;
    (PandocManager.prototype as unknown as typeof proto).registerTokenizer = function (t) {
      if (!REPLACED.has(t.name)) base.call(this, t);
    };
  }

  useSchema(schema: Schema) {
    this.schema = schema;
  }

  // ---------------------------------------------------------------- lexing

  private lexer() {
    const marked = this.instance as unknown as Marked;
    const lexer = new marked.Lexer(marked.defaults);
    Object.assign(lexer.tokens.links, this.links);
    return lexer;
  }

  private lexInline = (src: string): Token[] => this.lexer().inlineTokens(src, []);

  private isParagraph = (src: string): boolean => {
    const tokens = this.lexer().blockTokens(src, []);
    return tokens.length === 1 && tokens[0].type === "paragraph" && tokens[0].raw.trimEnd() === src.trimEnd();
  };

  // ---------------------------------------------------------------- parsing

  /** Markdown to editor JSON, for text inserted into a document. */
  override parse(markdown: string): JSONContent {
    this.refs = [];
    const lexer = this.lexer();
    const tokens = lexer.lex(markdown) as AnyToken[];
    return { type: "doc", content: this.blocks(tokens, true) };
  }

  /** Read a whole document, remembering its source. */
  load(markdown: string): JSONContent {
    const layout: Layout = { lead: "", entries: [], inner: new Map() };
    this.links = {};
    this.refs = [];
    const lexer = this.lexer();
    const tokens = lexer.lex(markdown) as AnyToken[];
    this.links = { ...lexer.tokens.links } as typeof this.links;

    // If the tokens don't add up to the text, keep what they don't cover as it is.
    let at = 0;
    const parts: { token: AnyToken; raw: string }[] = [];
    for (const token of tokens) {
      if (!markdown.startsWith(token.raw, at)) break;
      parts.push({ token, raw: token.raw });
      at += token.raw.length;
    }
    if (at < markdown.length) {
      const rest = markdown.slice(at);
      parts.push({ token: { type: "rawBlock", raw: rest } as AnyToken, raw: rest });
    }

    this.markCaptions(parts.map((p) => p.token));

    const content: JSONContent[] = [];
    for (const { token, raw } of parts) {
      const source = stripEnd(raw);
      const after = raw.slice(source.length);
      if (!source.trim()) {
        if (layout.entries.length) layout.entries.at(-1)!.after += raw;
        else layout.lead += raw;
        continue;
      }
      let json = this.blocks([token], true);
      const node = json.length === 1 ? this.check(json[0]) : null;
      if (!node || (token.type !== "rawBlock" && !this.faithful(node, source))) json = [this.rawBlock(source)];
      const final = this.toNode(json[0]);
      layout.entries.push({ key: this.key(final), type: final.type.name, source, refs: this.sources.get(json[0])?.refs ?? [], after });
      this.remember(json[0], final, layout.inner);
      content.push(json[0]);
    }
    this.layout = layout;
    return { type: "doc", content };
  }

  private rawBlock = (source: string): JSONContent => ({ type: "rawBlock", content: source ? [{ type: "text", text: source }] : [] });

  private toNode(json: JSONContent): PMNode {
    if (!this.schema) throw new Error("The Markdown manager has no schema yet.");
    return this.schema.nodeFromJSON(json);
  }

  private check(json: JSONContent): PMNode | null {
    try {
      const node = this.toNode(json);
      node.check();
      return node;
    } catch {
      return null;
    }
  }

  /** Would this block, written out afresh, still say the same thing? */
  private faithful(node: PMNode, source: string): boolean {
    const inner = this.layout.inner;
    this.layout.inner = new Map();
    this.targets = new Map(Object.entries(this.links).map(([k, v]) => [normLabel(k), v.href]));
    try {
      const again = this.block(node.toJSON());
      if (again === source) return true;
      const tokens = this.lexer().lex(again) as AnyToken[];
      // A caption is only one beside its table.
      if (node.type.name === "tableCaption" && tokens.length === 1) tokens[0].type = "tableCaption";
      const [json, ...more] = this.blocks(tokens, true);
      const other = json && !more.length ? this.check(json) : null;
      return !!other && plainKey(other) === plainKey(node);
    } catch {
      return false;
    } finally {
      this.layout.inner = inner;
    }
  }

  private remember(json: JSONContent, node: PMNode, into: Map<string, Source>) {
    const src = this.sources.get(json);
    if (src) {
      const key = this.key(node);
      if (!into.has(key)) into.set(key, src);
    }
    if (node.isTextblock) return;
    json.content?.forEach((c, i) => i < node.childCount && this.remember(c, node.child(i), into));
  }

  /** Content of a node as a string, to find the source it came from. */
  private key(node: PMNode): string {
    let k = this.keys.get(node);
    if (k === undefined) this.keys.set(node, (k = JSON.stringify(node.toJSON())));
    return k;
  }

  /** Turn the paragraphs that caption a table into caption tokens. */
  private markCaptions(all: AnyToken[]) {
    const tokens = all.filter((t) => t.type !== "space");
    const isTable = (t: AnyToken) => t.type === "table" || (t.type === "rawBlock" && isRawTable(t.raw));
    const isCaption = (t: AnyToken) => (t.type === "paragraph" || t.type === "text") && !!captionParts(stripEnd(t.raw));
    for (const [i] of pairCaptions(tokens, isTable, isCaption)) tokens[i].type = "tableCaption";
  }

  /** Convert block tokens. `top`: an image may stand alone as a figure here. */
  private blocks(tokens: AnyToken[], top = false): JSONContent[] {
    this.markCaptions(tokens);
    const out: JSONContent[] = [];
    for (const t of tokens) {
      const refsBefore = this.refs.length;
      const node = this.blockNode(t, top);
      if (!node) continue;
      const list = Array.isArray(node) ? node : [node];
      if (list.length === 1 && t.raw) this.sources.set(list[0], { source: stripEnd(t.raw), refs: this.refs.slice(refsBefore) });
      out.push(...list);
    }
    return out;
  }

  private blockNode(t: AnyToken, top: boolean): JSONContent | JSONContent[] | null {
    const node = (type: string, attrs: object, content?: JSONContent[]): JSONContent => ({ type, attrs: { ...attrs }, ...(content ? { content } : {}) });
    switch (t.type) {
      case "space":
        return null;
      case "rawBlock":
      case "def":
      case "html":
        return this.rawBlock(stripEnd(t.raw));
      case "sectionNote":
        return node("sectionNote", { text: t.text });
      case "tableCaption": {
        const c = captionParts(stripEnd(t.raw));
        return c && node("tableCaption", { prefix: c.prefix === ": " ? null : c.prefix, pandocAttrs: c.attrs }, this.inline(this.lexInline(c.text) as AnyToken[]));
      }
      case "blockMath":
        return node("blockMath", { latex: t.latex, pandocAttrs: t.attrs ?? null });
      case "hr":
        return { type: "horizontalRule" };
      case "footnoteDef": {
        const content = this.blocks(t.tokens ?? [], true);
        return node("footnoteDef", { label: t.label }, content.length ? content : [{ type: "paragraph" }]);
      }
      case "heading": {
        const { text, attrs } = headingAttrs(t.text);
        return node("heading", { level: t.depth, pandocAttrs: attrs }, this.inline(attrs ? this.lexInline(text) : (t.tokens ?? [])));
      }
      case "code": {
        const indented = t.codeBlockStyle === "indented";
        const info = t.lang ? /^[^\n]*?(?:`{3,}|~{3,})[ \t]*([^\n]*?)[ \t]*(?:\n|$)/.exec(t.raw)?.[1] || t.lang : null;
        const fence = indented ? null : (/^ {0,3}((?:`{3,}|~{3,}) ?)/.exec(t.raw)?.[1] ?? null);
        // Marked drops a blank last line, so take the text of a plain fence as it stands.
        const lines = stripEnd(t.raw).split("\n");
        const closed = /^(`{3,}|~{3,})/.test(lines[0]) && lines.length > 1 && lines.at(-1)!.trim().startsWith(lines[0].match(/^(`{3,}|~{3,})/)![0]);
        const text = indented ? t.text.replace(/\n+$/, "") : closed ? lines.slice(1, -1).join("\n") : t.text;
        return node("codeBlock", { language: fenceLanguage(info), info, fence: fence === "```" ? null : fence }, text ? [{ type: "text", text }] : []);
      }
      case "blockquote": {
        const content = this.blocks(t.tokens ?? [], true);
        return { type: "blockquote", content: content.length ? content : [{ type: "paragraph" }] };
      }
      case "list":
        return this.list(t as Tokens.List & AnyToken);
      case "table":
        return this.table(t as Tokens.Table & AnyToken);
      case "paragraph":
      case "text": {
        const inner = (t.tokens ?? [{ type: "text", raw: t.raw, text: t.text }]) as AnyToken[];
        if (top && inner.length === 1 && inner[0].type === "pandocImage") {
          const i = inner[0];
          return node("image", { src: i.href, alt: i.alt || null, title: i.title, pandocAttrs: i.attrs });
        }
        return { type: "paragraph", content: this.inline(inner) };
      }
      default: {
        // Another extension's token.
        const base = MarkdownManager.prototype as unknown as { parseToken: (t: AnyToken) => JSONContent | JSONContent[] | null };
        return base.parseToken.call(this, t);
      }
    }
  }

  private list(t: Tokens.List & AnyToken): JSONContent {
    const tasks = !t.ordered && t.items.every((i) => i.task);
    const first = /^ {0,3}([-*+]|\d+([.)]))([ \t]*)/.exec(t.raw);
    const lead = /^ {0,3}/.exec(t.raw)![0];
    const pad = first?.[3] && first[3].length <= 4 && !first[3].includes("\t") ? first[3] : " ";
    const numbers = t.items.map((i) => parseInt(i.raw.trimStart(), 10));
    const attrs = t.ordered
      ? { start: Number(t.start) || (t.start === 0 ? 0 : 1), marker: `${first?.[2] ?? "."}${pad}`, sameNumber: numbers.length > 1 && numbers.every((n) => n === numbers[0]) || null }
      : { marker: `${first?.[1] ?? "-"}${pad}` };
    const items = t.items.map((item) => {
      const refsBefore = this.refs.length;
      const tokens = item.tokens.filter((x) => x.type !== "checkbox") as AnyToken[];
      this.markCaptions(tokens);
      // A picture after a step's text is a figure; at the very start of an item it stays in the line.
      const content = tokens.length ? [...this.blocks(tokens.slice(0, 1)), ...this.blocks(tokens.slice(1), true)] : [];
      if (content[0]?.type === "paragraph" && item.task) {
        const p = content[0];
        const inner = (tokens[0].tokens ?? []) as AnyToken[];
        const box = inner[0]?.type === "checkbox" || item.tokens[0].type === "checkbox";
        if (inner[0]?.type === "checkbox") p.content = this.inline(inner.slice(1));
        // In a list that isn't all tasks, the box stays in the text as written.
        if (!tasks && box) p.content = [{ type: "text", text: item.checked ? "[x] " : "[ ] ", marks: [{ type: "rawInline" }] }, ...(p.content ?? [])];
      }
      if (content[0]?.type !== "paragraph") content.unshift({ type: "paragraph" });
      const node: JSONContent = tasks ? { type: "taskItem", attrs: { checked: !!item.checked }, content } : { type: "listItem", content };
      this.sources.set(node, { source: stripEnd(item.raw), refs: this.refs.slice(refsBefore) });
      return node;
    });
    // Some lists have blank lines between only some of their items.
    const blank = t.items.slice(0, -1).map((i) => (/\n[ \t]*\n$/.test(i.raw) ? 1 : 0));
    const gaps = blank.includes(1) !== !!t.loose || (blank.includes(1) && blank.includes(0)) ? blank.join("") : null;
    return { type: tasks ? "taskList" : t.ordered ? "orderedList" : "bulletList", attrs: { ...attrs, loose: t.loose, gaps, indent: lead || null }, content: items };
  }

  private table(t: Tokens.Table & AnyToken): JSONContent {
    const lines = stripEnd(t.raw).split("\n");
    const row = (cells: Tokens.TableCell[], type: string, line: string): JSONContent => {
      const refsBefore = this.refs.length;
      const node: JSONContent = {
        type: "tableRow",
        content: cells.map((c, i) => ({ type, attrs: { align: t.align[i] ?? null }, content: [{ type: "paragraph", content: this.inline(c.tokens as AnyToken[]) }] })),
      };
      this.sources.set(node, { source: line, refs: this.refs.slice(refsBefore) });
      return node;
    };
    return {
      type: "table",
      attrs: { delimiters: lines[1] },
      content: [row(t.header, "tableHeader", lines[0]), ...t.rows.map((r, i) => row(r, "tableCell", lines[i + 2] ?? ""))],
    };
  }

  /** Convert inline tokens to text and atoms with marks. */
  private inline(tokens: AnyToken[], marks: Mk[] = []): JSONContent[] {
    const out: JSONContent[] = [];
    const push = (text: string, extra: Mk[] = []) => {
      if (!text) return;
      const all = [...marks, ...extra];
      const last = out.at(-1);
      if (last?.type === "text" && JSON.stringify(last.marks ?? []) === JSON.stringify(all)) last.text += text;
      else out.push({ type: "text", text, ...(all.length ? { marks: all } : {}) });
    };
    const written = (source: string, shown: string): Mk => ({ type: "written", attrs: { source, shown } });
    const text = (s: string, extra: Mk[] = []) =>
      s.split(/([ \t]*\n[ \t]*)/).forEach((part, i) => (i % 2 ? push(" ", [written("\n", " "), ...extra]) : push(part, extra)));
    const nested = (t: AnyToken, mark: Mk) => {
      // Nested emphasis of one kind can't be kept as marks; show the inner one as source.
      if (marks.some((m) => m.type === mark.type)) {
        const inner = ((t.tokens ?? []) as Token[]).map((x) => x.raw).join("");
        const from = t.raw.indexOf(inner);
        push(t.raw.slice(0, from), [{ type: "rawInline" }]);
        out.push(...this.inline((t.tokens ?? []) as AnyToken[], marks));
        push(t.raw.slice(from + inner.length), [{ type: "rawInline" }]);
      } else out.push(...this.inline((t.tokens ?? []) as AnyToken[], [...marks, mark]));
    };
    const atom = (type: string, attrs: object) => out.push({ type, attrs: { ...attrs }, ...(marks.length ? { marks } : {}) });
    for (const t of tokens) {
      switch (t.type) {
        case "text":
          if (t.tokens?.length) out.push(...this.inline(t.tokens as AnyToken[], marks));
          else text(t.raw);
          break;
        case "escape":
          push(t.text, [written(t.raw, t.text)]);
          break;
        case "written":
          push(t.text, [written(t.raw, t.text)]);
          break;
        case "raw":
        case "html":
          text(t.raw, [{ type: "rawInline" }]);
          break;
        case "bracketed":
          push(t.open, [{ type: "rawInline" }]);
          out.push(...this.inline((t.tokens ?? []) as AnyToken[], marks));
          push(t.close, [{ type: "rawInline" }]);
          break;
        case "strong":
        case "em":
          nested(t, { type: t.type === "em" ? "italic" : "bold", attrs: { marker: t.raw[0] } });
          break;
        case "del":
          nested(t, { type: "strike" });
          break;
        case "highlight":
        case "underline":
        case "superscript":
        case "subscript":
          nested(t, { type: t.type });
          break;
        case "codespan":
          push(t.text, [{ type: "code" }]);
          break;
        case "br":
          atom("hardBreak", { marker: t.raw[0] === "<" ? t.raw : t.raw[0] === "\\" ? "\\" : null });
          break;
        case "link": {
          if (!t.text) {
            push(t.raw, [{ type: "rawInline" }]);
            break;
          }
          let form: string | null = null;
          if (t.raw[0] === "<") form = "angle";
          else if (t.raw[0] !== "[") form = "bare";
          else if (!/\)$/.test(t.raw) || this.isReference(t)) {
            const full = /\]\[([^\]]*)\]$/.exec(t.raw);
            const label = full?.[1] || t.raw.slice(1, full ? -3 : -1);
            form = `${full ? (full[1] ? "full" : "collapsed") : "shortcut"}:${label}`;
            this.refs.push({ label: normLabel(label), href: t.href });
          }
          nested(t, { type: "link", attrs: { href: t.href, title: t.title || null, form } });
          break;
        }
        case "image":
          // Reference-style images.
          text(t.raw, [{ type: "rawInline" }]);
          break;
        case "pandocImage":
          atom("inlineImage", { src: t.href, alt: t.alt, title: t.title, pandocAttrs: t.attrs });
          break;
        case "inlineMath":
          atom("inlineMath", { latex: t.latex, display: t.display ?? null });
          break;
        case "citation": {
          const key = /@\{?([^\s{}\]]*)/.exec(t.source)?.[1] ?? "";
          const plain = /^\[@([^\s;,\]{}]+)\]$/.exec(t.source);
          atom("citation", { key: plain ? plain[1] : firstKey(t.source) ?? key, source: plain ? null : t.source });
          break;
        }
        case "footnoteRef":
          atom("footnoteRef", { label: t.label });
          break;
        default: {
          const base = MarkdownManager.prototype as unknown as { parseInlineTokens: (t: AnyToken[]) => JSONContent[] };
          for (const n of base.parseInlineTokens.call(this, [t])) out.push(marks.length ? { ...n, marks: [...marks, ...(n.marks ?? [])] } : n);
        }
      }
    }
    return out;
  }

  private isReference = (t: AnyToken) => t.raw.endsWith("]");

  // ---------------------------------------------------------------- writing

  private env: InlineEnv = {
    lexInline: (src) => this.lexInline(src),
    renderOther: (node) => super.renderNodeToMarkdown(node),
    delimiters: (mark) => {
      const base = this as unknown as Record<"getMarkOpening" | "getMarkClosing", (type: string, mark: Mk) => string>;
      return [base.getMarkOpening(mark.type, mark), base.getMarkClosing(mark.type, mark)];
    },
    linkTarget: (label, href) => this.targets.get(normLabel(label)) === href,
  };

  /** Editor JSON to Markdown (a selection, say). Whole documents go through save(). */
  override serialize(content: JSONContent): string {
    const nodes = content?.type === "doc" ? (content.content ?? []) : content ? [content] : [];
    this.targets = new Map();
    this.links = {};
    if (nodes.length && this.isInline(nodes[0])) return renderInline(nodes, this.env);
    return this.join(nodes);
  }

  override renderNodes(nodes: JSONContent | JSONContent[], _parent?: JSONContent, separator = ""): string {
    const list = Array.isArray(nodes) ? nodes : [nodes];
    if (list.length && this.isInline(list[0])) return renderInline(list, this.env);
    return list.map((n) => this.block(n)).join(separator || "\n\n");
  }

  private isInline = (n: JSONContent) => n.type === "text" || !!this.schema?.nodes[n.type ?? ""]?.isInline;

  /** The whole document as Markdown, with untouched blocks exactly as they were read. */
  save(doc: PMNode): string {
    const { lead, entries } = this.layout;
    this.targets = new Map();
    this.links = {};
    doc.descendants((n) => {
      if (n.type.name !== "rawBlock") return n.type.name === "doc" || !n.isTextblock;
      for (const m of n.textContent.matchAll(/^ {0,3}\[(?!\^)((?:\\.|[^\]\\])+)\]:[ \t]*\n?[ \t]*(?:<([^<>\n]*)>|(\S+))/gm)) {
        const label = normLabel(m[1]);
        const href = m[2] ?? m[3];
        if (!this.targets.has(label)) {
          this.targets.set(label, href);
          this.links[label] = { href, title: null };
        }
      }
      return false;
    });
    const nodes: PMNode[] = [];
    const captions = captionStyles(doc.children.some((n) => n.type.name === "tableCaption") ? doc.children.map((n) => n.toJSON() as JSONContent) : []);
    const restyled = new Map<PMNode, JSONContent>();
    doc.forEach((n, _pos, i) => {
      const style = captions.get(i);
      if (style) restyled.set(n, { ...n.toJSON(), ...style });
    });
    doc.forEach((n) => void ((n.type.name !== "paragraph" && n.type.name !== "rawBlock") || n.content.size ? nodes.push(n) : 0));
    const match = align(nodes.map((n) => this.key(n)), entries.map((e) => e.key));
    const { left, right } = neighbours(match, nodes.map((n) => n.type.name), entries.map((e) => e.type));

    let out = "";
    let previous = -1;
    nodes.forEach((node, i) => {
      const entry = match[i] >= 0 ? entries[match[i]] : null;
      const changed = restyled.get(node);
      const text = entry && !changed && this.valid(entry) ? entry.source : this.block(changed ?? node.toJSON());
      if (!text) return;
      if (previous < 0) out += lead;
      else {
        const a = right[previous];
        const kept = a >= 0 && left[i] === a + 1 ? entries[a].after : "";
        out += kept || this.separator(asJson(nodes[previous]), asJson(node));
      }
      out += text;
      previous = i;
    });
    if (previous < 0) return lead;
    return out + (entries.length ? entries.at(-1)!.after : "\n");
  }

  /** Reference links in a source must still lead where they did. */
  private valid = (s: Source) => s.refs.every((r) => this.targets.get(r.label) === r.href);

  /** Two lists in a row would run together; Pandoc's idiom is an empty comment. */
  private separator(a: { type?: string; attrs?: Record<string, any> }, b: { type?: string; attrs?: Record<string, any> }) {
    const [x, y] = [a, b].map((n) => (LISTS.has(n.type!) ? (n.type === "orderedList" ? "1" : "-") : null));
    const differ = a.attrs?.marker && b.attrs?.marker && a.attrs.marker[0] !== b.attrs.marker[0];
    return x && x === y && !differ ? "\n\n<!-- -->\n\n" : "\n\n";
  }

  private join(blocks: JSONContent[], gap?: string): string {
    const captions = captionStyles(blocks);
    const nodes = blocks.map((n, i) => (captions.has(i) ? { ...n, ...captions.get(i) } : n));
    let out = "";
    let previous: JSONContent | null = null;
    for (const n of nodes) {
      const s = this.block(n);
      if (!s) continue;
      if (previous) {
        const sep = this.separator(previous, n);
        out += sep.length > 2 ? sep : (gap ?? sep);
      }
      out += s;
      previous = n;
    }
    return out;
  }

  private reuse(node: JSONContent): string | null {
    if (!this.layout.inner.size || !this.schema) return null;
    const src = this.layout.inner.get(JSON.stringify(node));
    return src && this.valid(src) ? src.source : null;
  }

  private paragraph(node: JSONContent): string {
    const text = renderInline(node.content ?? [], this.env)
      .replace(/^[ \t\n]+/, "")
      .replace(/(?<!\\)[ \t\n]+$/, "");
    return text ? protectLines(text, this.isParagraph) : "";
  }

  /** One block as Markdown, without surrounding blank lines. */
  private block(node: JSONContent): string {
    const a = node.attrs ?? {};
    const kept = node.type === "listItem" || node.type === "taskItem" || node.type === "tableRow" ? null : this.reuse(node);
    if (kept !== null) return kept;
    switch (node.type) {
      case "paragraph":
        return this.paragraph(node);
      case "heading": {
        let text = renderInline(node.content ?? [], this.env, { oneLine: true }).trim();
        if (!a.pandocAttrs) {
          if (headingAttrs(text).attrs) text = text.replace(/\{(?=[^{]*$)/, "\\{");
          text = text.replace(/(^|\s)(#+)$/, "$1\\$2");
        }
        return ["#".repeat(a.level ?? 1), text, a.pandocAttrs].filter(Boolean).join(" ");
      }
      case "rawBlock":
        return stripEnd((node.content ?? []).map((c) => c.text ?? "").join(""));
      case "tableCaption": {
        const text = renderInline(node.content ?? [], this.env).trim();
        // Nothing to say and no label: there's no caption.
        return text || a.pandocAttrs ? `${a.prefix ?? ": "}${[text, a.pandocAttrs].filter(Boolean).join(" ")}` : "";
      }
      case "blockMath":
        return `$$\n${a.latex ?? ""}\n$$${a.pandocAttrs ? ` ${a.pandocAttrs}` : ""}`;
      case "image":
        return imageSource(a);
      case "horizontalRule":
        return "---";
      case "codeBlock": {
        const text = (node.content ?? []).map((c) => c.text ?? "").join("");
        let fence = String(a.fence ?? "```").trimEnd();
        const space = / $/.test(a.fence ?? "") ? " " : "";
        while (text.split("\n").some((l) => new RegExp(`^ {0,3}${fence[0]}{${fence.length},}`).test(l))) fence += fence[0];
        let info = String(a.info ?? a.language ?? "");
        const was = fenceLanguage(info);
        if (a.info && was !== a.language) info = was ? info.replace(was, a.language ?? "") : [a.language, info].filter(Boolean).join(" ");
        return `${fence}${info ? `${space}${info}` : ""}\n${text}${text ? "\n" : ""}${fence}`;
      }
      case "blockquote":
        return this.join(node.content ?? [])
          .split("\n")
          .map((l) => (l ? `> ${l}` : ">"))
          .join("\n");
      case "footnoteDef":
        return `[^${a.label}]: ${indent(this.join(node.content ?? []), "    ")}`;
      case "bulletList":
      case "taskList":
      case "orderedList":
        return this.renderList(node);
      case "table":
        return this.renderTable(node);
      default:
        return super.renderNodeToMarkdown(node);
    }
  }

  private renderList(node: JSONContent): string {
    const a = node.attrs ?? {};
    const ordered = node.type === "orderedList";
    const style = String(a.marker ?? (ordered ? ". " : "- "));
    const lead = String(a.indent ?? "");
    const items = (node.content ?? []).map((item, i) => {
      const marker = ordered ? `${(a.start ?? 1) + (a.sameNumber ? 0 : i)}${style}` : style;
      const source = this.reuse(item);
      if (source !== null) {
        const m = /^( {0,3})([-*+]|\d+[.)])([ \t]+|$)/.exec(source);
        const width = m ? m[0].length : 0;
        // Its number may have changed; the text under it stays aligned if the width hasn't.
        if (m && m[1] === lead && marker.trimEnd() === m[2]) return source;
        if (m && m[1] === lead && ordered && lead.length + marker.length === width) return lead + marker + source.slice(width);
      }
      const [first, ...rest] = item.content ?? [];
      const box = item.type === "taskItem" ? (item.attrs?.checked ? "[x] " : "[ ] ") : "";
      let body = first ? (this.reuse(first) ?? this.block(first)) : "";
      rest.forEach((child, k) => {
        const s = this.block(child);
        if (!s) return;
        const prev = rest[k - 1] ?? first;
        const sep = this.separator(prev, child);
        const tight = a.loose === false || (a.loose !== true && LISTS.has(child.type!));
        if (body) body += sep.length > 2 ? sep : tight && child.type !== "paragraph" ? "\n" : "\n\n";
        body += s;
      });
      return (lead + marker + box + indent(body, " ".repeat(lead.length + marker.length))).trimEnd();
    });
    const gaps = String(a.gaps ?? "").length === items.length - 1 ? String(a.gaps ?? "") : "";
    return items.reduce((out, item, i) => out + ((gaps ? gaps[i - 1] === "1" : a.loose) ? "\n\n" : "\n") + item);
  }

  private renderTable(node: JSONContent): string {
    const rows = [...(node.content ?? [])];
    const cellsOf = (r: JSONContent) =>
      (r.content ?? []).flatMap((c) => {
        const text = (c.content ?? [])
          .map((b) => (b.type === "paragraph" ? renderInline(b.content ?? [], this.env, { oneLine: true }) : this.block(b).replace(/\n+/g, " ")).trim())
          .filter(Boolean)
          .join("<br>")
          .replace(/(\\*)\|/g, (_, s: string) => `${s}\\|`);
        return [text, ...Array.from({ length: (c.attrs?.colspan ?? 1) - 1 }, () => "")];
      });
    const header = rows[0]?.content?.some((c) => c.type === "tableHeader") ? rows.shift()! : null;
    const body = rows.map(cellsOf);
    const head = header ? cellsOf(header) : [];
    const count = Math.max(head.length, ...body.map((r) => r.length));
    const old = String(node.attrs?.delimiters ?? "");
    const oldCells = old ? old.trim().replace(/^\||\|$/g, "").split("|") : [];
    const outer = !old || /^\s*\||\|\s*$/.test(old);
    const aligns = Array.from({ length: count }, (_, i) => ((header ?? rows[0])?.content?.[i]?.attrs?.align ?? null) as string | null);
    const alignOf = (c: string) => (/^\s*:-*:\s*$/.test(c) ? "center" : /^\s*:/.test(c) ? "left" : /:\s*$/.test(c) ? "right" : null);
    const keepDelims = oldCells.length === count && oldCells.every((c, i) => alignOf(c) === aligns[i]);
    const width = (i: number) => (keepDelims ? oldCells[i].trim().length - (/^\s/.test(oldCells[i]) ? 0 : 2) : Math.max(3, ...[head, ...body].map((r) => (r[i] ?? "").length)));
    const line = (cells: string[]) => {
      const padded = Array.from({ length: count }, (_, i) => (cells[i] ?? "").padEnd(width(i)));
      return outer ? `| ${padded.join(" | ")} |` : padded.join(" | ").trimEnd();
    };
    const delims = Array.from({ length: count }, (_, i) => {
      const [l, r] = [aligns[i] === "left" || aligns[i] === "center" ? ":" : "", aligns[i] === "right" || aligns[i] === "center" ? ":" : ""];
      return l + "-".repeat(Math.max(1, width(i) - l.length - r.length)) + r;
    });
    const row = (r: JSONContent, cells: string[]) => (keepDelims && this.reuse(r)) || line(cells);
    return [header ? row(header, head) : line([]), keepDelims ? old : line(delims), ...rows.map((r, i) => row(r, body[i]))].join("\n");
  }
}

/**
 * Captions whose place in the document asks for another form than their own: one that has lost
 * its table is an ordinary paragraph, and `: words` after a paragraph would be a definition list.
 */
function captionStyles(all: JSONContent[]): Map<number, Partial<JSONContent>> {
  const out = new Map<number, Partial<JSONContent>>();
  if (!all.some((n) => n.type === "tableCaption")) return out;
  // Empty paragraphs aren't written, so they don't come between a caption and its table.
  const nodes = all.filter((n) => n.type !== "paragraph" || n.content?.length);
  const isTable = (n: JSONContent) => n.type === "table" || (n.type === "rawBlock" && isRawTable((n.content ?? []).map((c) => c.text ?? "").join("")));
  const paired = new Map(pairCaptions(nodes, isTable, (n) => n.type === "tableCaption"));
  nodes.forEach((n, i) => {
    if (n.type !== "tableCaption") return;
    if (!paired.has(i)) out.set(all.indexOf(n), { type: "paragraph", attrs: {} });
    else if (paired.get(i)! > i && nodes[i - 1]?.type === "paragraph" && !/able:/.test(n.attrs?.prefix ?? "")) out.set(all.indexOf(n), { attrs: { ...n.attrs, prefix: "Table: " } });
  });
  return out;
}

const firstKey = (source: string) => {
  const m = /(?:^|[^\p{L}\p{N}])@(?:\{([^{}\s]+)\}|([\p{L}\p{N}_*]+(?:[:.#$%&\-+?<>~/][\p{L}\p{N}_]+)*))/u.exec(source);
  return m ? (m[1] ?? m[2]) : null;
};

const STYLE = new Set(["prefix", "marker", "loose", "gaps", "indent", "sameNumber", "fence", "delimiters", "form"]);

/** A node's meaning without the style it was written in. */
export function plainKey(node: PMNode): string {
  const simplify = (n: JSONContent): JSONContent => {
    const out: JSONContent = { type: n.type };
    const attrs = Object.entries(n.attrs ?? {}).filter(([k, v]) => !STYLE.has(k) && v !== null);
    if (attrs.length) out.attrs = Object.fromEntries(attrs);
    if (n.text !== undefined) out.text = n.text;
    const marks = (n.marks ?? []).filter((m) => m.type !== "written").map((m) => ({ type: m.type, attrs: Object.fromEntries(Object.entries(m.attrs ?? {}).filter(([k, v]) => !STYLE.has(k) && v !== null)) }));
    if (marks.length) out.marks = marks;
    const content: JSONContent[] = [];
    for (const c of (n.content ?? []).map(simplify)) {
      const last = content.at(-1);
      if (last?.type === "text" && c.type === "text" && JSON.stringify(last.marks) === JSON.stringify(c.marks)) last.text += c.text!;
      else content.push(c);
    }
    if (n.type === "paragraph" && content.at(-1)?.type === "text") content.at(-1)!.text = content.at(-1)!.text!.trimEnd();
    if (n.type === "paragraph" && content[0]?.type === "text") content[0].text = content[0].text!.trimStart();
    if (content.length) out.content = content;
    return out;
  };
  return JSON.stringify(simplify(node.toJSON()));
}

/** For each current block, the original it is identical to (or -1), keeping order where possible. */
export function align(now: string[], then: string[]): number[] {
  const match = new Array<number>(now.length).fill(-1);
  let a = 0;
  while (a < now.length && a < then.length && now[a] === then[a]) match[a] = a++;
  let b = 0;
  while (b < now.length - a && b < then.length - a && now[now.length - 1 - b] === then[then.length - 1 - b]) {
    match[now.length - 1 - b] = then.length - 1 - b;
    b++;
  }
  const n = now.length - a - b;
  const m = then.length - a - b;
  if (n > 0 && m > 0 && n * m <= 4_000_000) {
    // Longest common subsequence of the middle.
    const w = m + 1;
    const len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--) len[i * w + j] = now[a + i] === then[a + j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (now[a + i] === then[a + j]) match[a + i++] = a + j++;
      else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
      else j++;
    }
  }
  // Blocks that moved (or were pasted again) still have a source.
  const used = new Set(match);
  const spare = new Map<string, number[]>();
  then.forEach((k, i) => void (spare.get(k) ?? spare.set(k, []).get(k)!).push(i));
  now.forEach((k, i) => {
    if (match[i] >= 0) return;
    const at = spare.get(k);
    if (at) match[i] = at.find((x) => !used.has(x)) ?? at[0];
    used.add(match[i]);
  });
  return match;
}

/**
 * Which original block each current one stands in for, on its left and right side, so
 * the blank lines around an edited (or split) block stay as they were.
 */
function neighbours(match: number[], types: string[], thenTypes: string[]) {
  const left = [...match];
  const right = [...match];
  for (let i = 0; i < match.length; i++) {
    if (match[i] >= 0) continue;
    const before = i ? left[i - 1] : -1;
    if ((i === 0 || before >= 0) && thenTypes[before + 1] === types[i] && !match.includes(before + 1)) left[i] = before + 1;
  }
  for (let i = match.length - 1; i >= 0; i--) {
    if (match[i] >= 0) continue;
    const after = i < match.length - 1 ? right[i + 1] : thenTypes.length;
    if (after > 0 && thenTypes[after - 1] === types[i] && !match.includes(after - 1)) right[i] = after - 1;
  }
  return { left, right };
}

/** Tiptap's Markdown extension, reading and writing through PandocManager. */
export const PandocMarkdown = Markdown.extend({
  onBeforeCreate() {
    const editor: Editor = this.editor;
    if (editor.markdown) return;
    const manager = new PandocManager({ extensions: editor.extensionManager.baseExtensions });
    manager.useSchema(editor.schema);
    this.storage.manager = manager;
    editor.markdown = manager;
    editor.getMarkdown = () => manager.save(editor.state.doc);
  },

  addCommands() {
    const parent = this.parent?.();
    return {
      ...parent,
      // Loading a document: remember its source, and keep the previous document out of undo.
      setContent: (content, options) => {
        const manager = this.editor.markdown;
        if (options?.contentType !== "markdown" || typeof content !== "string" || !(manager instanceof PandocManager)) return parent!.setContent!(content, options);
        return (props) => {
          const json = manager.load(content);
          props.tr.setMeta("addToHistory", false).setMeta("preventAutolink", true);
          return commands.setContent(json, options)(props);
        };
      },
      // A single paragraph put inside another flows into it rather than splitting it.
      insertContentAt: (position, value, options) => {
        const manager = this.editor.markdown;
        if (options?.contentType !== "markdown" || typeof value !== "string" || !manager) return parent!.insertContentAt!(position, value, options);
        return (props) => {
          const json = manager.parse(value);
          const { from, to } = typeof position === "number" ? { from: position, to: position } : position;
          const $from = props.tr.doc.resolve(from);
          const only = json.content?.length === 1 && json.content[0].type === "paragraph" ? json.content[0] : null;
          if (only && $from.parent.isTextblock && !$from.parent.type.spec.code && $from.sameParent(props.tr.doc.resolve(to))) {
            const space = (s: string): JSONContent[] => (s ? [{ type: "text", text: " " }] : []);
            const inline = [...space(/^\s*/.exec(value)![0]), ...(only.content ?? []), ...space(/\S(\s+)$/.exec(value)?.[1] ?? "")];
            const { contentType: _, ...rest } = options;
            return commands.insertContentAt(position, inline, rest)(props);
          }
          return commands.insertContentAt(position, json, options)(props);
        };
      },
    };
  },
});

export { atomSource };
