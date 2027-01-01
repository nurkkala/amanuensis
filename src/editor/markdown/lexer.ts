// Teaches marked the Pandoc syntax Amanuensis understands. The aim is that the lexer
// agrees with Pandoc on what is plain text and what isn't: the serialiser asks it which
// characters need escaping, so anything it reads as text can be written back as it was.
import { Tokenizer, type Token, type Tokens, type TokenizerExtension, type Marked } from "marked";
import { ATTR_PATTERN, attrsAtStart, citationAtStart, closingBracket, decodeEntity, ENTITY, isAttrs } from "../../lib/pandoc";

/** Tokenizers from Tiptap's own extensions that are replaced by the ones here. */
export const REPLACED = new Set(["blockMath", "inlineMath", "orderedList", "taskList", "table", "highlight", "underline"]);

const wordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
const prevChar = (tokens: Token[]) => tokens.at(-1)?.raw.at(-1);

// ------------------------------------------------------------------ inline

/** `$…$` by Pandoc's rules: no space just inside, no digit just after, no blank line. */
const INLINE_MATH = /^\$(?![\s$])((?:\\[\s\S]|[^$\\\n]|\n(?![ \t]*\n))*?)(?<![\s\\])\$(?!\d)/;
const DISPLAY_IN_TEXT = /^\$\$((?:\\[\s\S]|[^$\\\n]|\$(?!\$)|\n(?![ \t]*\n))+?)\$\$/;
const SUPERSCRIPT = /^\^(?![\s^[])((?:\\[\s\S]|[^\s^\\])+)\^/;
const SUBSCRIPT = /^~(?![\s~])((?:\\[\s\S]|[^\s~\\])+)~(?!~)/;
const HIGHLIGHT = /^==(?![\s=])((?:[^=\n]|=(?!=))*[^\s=])==(?![=\p{L}\p{N}])/u;
const FOOTNOTE_REF = /^\[\^([^\]\s^[]+)\]/;

/** A LaTeX command with its arguments, or a whole environment. */
function rawTex(src: string): string | null {
  const env = /^\\begin\{([^{}\n]+)\}/.exec(src);
  if (env) {
    const close = `\\end{${env[1]}}`;
    const end = src.indexOf(close);
    if (end > 0) return src.slice(0, end + close.length);
  }
  let end = /^\\[A-Za-z]+\*?/.exec(src)?.[0].length ?? 0;
  if (!end) return null;
  for (;;) {
    const open = src[end];
    if (open !== "{" && open !== "[") return src.slice(0, end);
    const close = open === "{" ? "}" : "]";
    let depth = 0;
    let i = end;
    for (; i < src.length; i++) {
      if (src[i] === "\\") i++;
      else if (src[i] === open) depth++;
      else if (src[i] === close && --depth === 0) break;
    }
    if (i >= src.length || /\n[ \t]*\n/.test(src.slice(end, i))) return src.slice(0, end);
    end = i + 1;
  }
}

/** `![alt](src "title"){attrs}`, allowing brackets in the caption and spaces in the path. */
export function imageAtStart(src: string) {
  if (!src.startsWith("![")) return null;
  const end = closingBracket(src, 1);
  if (end < 0 || src[end + 1] !== "(") return null;
  const m = /^\([ \t]*(<[^<>\n]*>|(?:\\.|[^\\()\n"]|\((?:\\.|[^\\()\n])*\))*?)(?:[ \t\n]+("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'))?[ \t]*\)/.exec(src.slice(end + 1));
  if (!m) return null;
  const length = end + 1 + m[0].length;
  const attrs = attrsAtStart(src.slice(length));
  return {
    raw: src.slice(0, length) + (attrs ?? ""),
    alt: src.slice(2, end),
    href: m[1].replace(/^<|>$/g, ""),
    title: m[2]?.slice(1, -1).replace(/\\(["'\\])/g, "$1") ?? null,
    attrs,
  };
}

const inline: TokenizerExtension = {
  name: "pandocInline",
  level: "inline",
  start: (src) => {
    const at = src.search(/[@^~$\\=&{![<]/);
    // Keep the hyphen of `-@key` with its key.
    return at > 0 && src[at] === "@" && src[at - 1] === "-" ? at - 1 : at < 0 ? undefined : at;
  },
  tokenizer(src, tokens) {
    const token = (type: string, raw: string, rest: object = {}) => ({ type, raw, ...rest });
    const nest = (type: string, open: string, inner: string, close: string) => token(type, open + inner + close, { open, close, tokens: this.lexer.inlineTokens(inner, []) });
    const prev = prevChar(tokens);
    switch (src[0]) {
      case "\\": {
        if (src[1] === " ") return token("written", "\\ ", { text: "\u00a0" });
        const tex = rawTex(src);
        return tex ? token("raw", tex) : undefined;
      }
      case "&": {
        const m = ENTITY.exec(src);
        if (!m) return;
        const text = decodeEntity(m[0]);
        return text === null ? undefined : token("written", m[0], { text });
      }
      case "$": {
        const display = DISPLAY_IN_TEXT.exec(src);
        if (display) return token("inlineMath", display[0], { latex: display[1].trim(), display: true });
        const m = INLINE_MATH.exec(src);
        return m ? token("inlineMath", m[0], { latex: m[1] }) : undefined;
      }
      case "@":
      case "-": {
        if (src[0] === "-" && src[1] !== "@") return;
        if (wordChar(prev) || (src[0] === "@" && prev === "_")) return;
        const source = citationAtStart(src);
        return source ? token("citation", source, { source }) : undefined;
      }
      case "!": {
        const img = imageAtStart(src);
        return img ? token("pandocImage", img.raw, img) : undefined;
      }
      case "[": {
        const note = FOOTNOTE_REF.exec(src);
        if (note) return token("footnoteRef", note[0], { label: note[1] });
        const source = citationAtStart(src);
        if (source) return token("citation", source, { source });
        const end = closingBracket(src);
        const attrs = end > 0 ? attrsAtStart(src.slice(end + 1)) : null;
        return attrs ? nest("bracketed", "[", src.slice(1, end), `]${attrs}`) : undefined;
      }
      case "{": {
        // Attributes on code, links and spans follow them directly.
        const before = tokens.at(-1)?.type;
        const attrs = before === "codespan" || before === "link" ? attrsAtStart(src) : null;
        return attrs ? token("raw", attrs) : undefined;
      }
      case "^": {
        if (src[1] === "[") {
          const end = closingBracket(src, 1);
          return end > 0 ? nest("bracketed", "^[", src.slice(2, end), "]") : undefined;
        }
        const m = SUPERSCRIPT.exec(src);
        return m ? nest("superscript", "^", m[1], "^") : undefined;
      }
      case "~": {
        const m = SUBSCRIPT.exec(src);
        return m && prev !== "~" ? nest("subscript", "~", m[1], "~") : undefined;
      }
      case "=": {
        const m = HIGHLIGHT.exec(src);
        return m && prev !== "=" && !wordChar(prev) ? nest("highlight", "==", m[1], "==") : undefined;
      }
      case "<": {
        const br = /^<br[ \t]*\/?>\n?/i.exec(src);
        if (br) return token("br", br[0]);
        const u = /^<u>(?=[^\s<])/i.exec(src);
        const end = u ? src.search(/<\/u>/i) : -1;
        return u && end > 0 && !/`|\n[ \t]*\n/.test(src.slice(0, end)) ? nest("underline", src.slice(0, 3), src.slice(3, end), src.slice(end, end + 4)) : undefined;
      }
    }
    return undefined;
  },
};

// ------------------------------------------------------------------ blocks

const EOL = String.raw`[ \t]*(?=\n|$)`;
const COMMENT = new RegExp(String.raw`^ {0,3}<!--[\s\S]*?-->${EOL}`);
const INTENT = /^<!--\s*intent:\s*([\s\S]*?)\s*-->$/;
const DIV_FENCE = new RegExp(String.raw`^:{3,}(?:[ \t]*(?:${ATTR_PATTERN}|[^\s{}:][^\s{}]*)[ \t]*:*)?${EOL}`);
const BLOCK_MATH = new RegExp(String.raw`^ {0,3}\$\$((?:\\[\s\S]|[^$\\\n]|\$(?!\$)|\n(?![ \t]*\n))+?)\$\$[ \t]*(${ATTR_PATTERN})?${EOL}`);
const TEX_ENV = /^\\begin\{([^{}\n]+)\}/;
const YAML_BLOCK = /^---[ \t]*\n(?=[\w-]+:(?:\s))(?:(?!---|\.\.\.)[^\n]*\n)*(?:---|\.\.\.)[ \t]*(?=\n|$)/;
const GRID_TABLE = /^ {0,3}\+(?:[-=:]+\+)+[ \t]*(?:\n {0,3}[|+][^\n]*)+/;
const DASHES = String.raw`[ \t]*-+(?:[ \t]+-+)+[ \t]*`;
// Simple tables: a header line (or none) over columns of dashes, up to a blank line.
const SIMPLE_TABLE = new RegExp(String.raw`^(?:[^\n]*\S[^\n]*\n)?${DASHES}\n(?:[^\n]*\S[^\n]*(?:\n|$))+`);
// Multiline tables: rows separated by blank lines, closed by a line of dashes.
const MULTILINE_TABLE = new RegExp(String.raw`^[ \t]*-{3,}[- \t]*\n(?:[^\n]*\S[^\n]*\n)*?${DASHES}\n(?:[^\n]*\n)+?[ \t]*-{3,}[- \t]*(?=\n[ \t]*\n|\n?$)`);
const HEADERLESS_TABLE = new RegExp(String.raw`^${DASHES}\n(?:[^\n]*\n)+?${DASHES}(?=\n[ \t]*\n|\n?$)`);
const NOTE_START = /^\[\^([^\]\s^[]+)\]:[ \t]*/;

/** How a table's caption starts: `:` or `Table:`. */
const CAPTION_START = String.raw` {0,3}(?::(?!\p{P})|[Tt]able:)[ \t]*`;
const CAPTION = new RegExp(`^${CAPTION_START}`, "u");
/** A caption straight after a pipe table's last row, with no blank line between. */
const CAPTION_IN_TABLE = new RegExp(String.raw`^([^\n]*\n[^\n]*(?:\n(?![ \t]*\n)[^\n]*?)*?\n)${CAPTION_START}(?=[^\n|]*\S)[^\n|]*(?:\n|$)`, "u");

/** A pipe table's header row and the row of dashes under it. */
const TABLE_START = /^ *[^\n ][^\n]*\n {0,3}(?=[^\n]*-)[-:| \t]+(?:\n|$)/;
export const isPipeTable = (source: string) => TABLE_START.test(source) && source.includes("|");
const CODE_SPAN = /^(`+)(?!`)[^\n]*?[^`\n]\1(?!`)/;
const TAG = /^<(?:!--[\s\S]*?-->|\/?[A-Za-z][\w:-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'|])*)?\/?>)/;

/** How far what starts here reaches, when a table row is split: code, math, a tag or an escape is one piece. */
function rowPiece(src: string): number {
  switch (src[0]) {
    case "`":
      return CODE_SPAN.exec(src)?.[0].length ?? 1;
    case "$":
      return (DISPLAY_IN_TEXT.exec(src) ?? INLINE_MATH.exec(src))?.[0].length ?? 1;
    case "<":
      return TAG.exec(src)?.[0].length ?? 1;
    case "\\":
      return rawTex(src)?.length ?? 2;
    default:
      return 1;
  }
}

/** Rewrite the characters of a table row that stand alone: not part of code, math, a tag or an escape. */
function mapLoose(row: string, change: (c: string, at: number) => string): string {
  let out = "";
  for (let i = 0; i < row.length; ) {
    const size = /[`$<\\]/.test(row[i]) ? rowPiece(row.slice(i)) : 1;
    out += size === 1 ? change(row[i], i) : row.slice(i, i + size);
    i += size;
  }
  return out;
}

/** Split a pipe table's row into its cells where Pandoc does: a pipe inside code or math isn't a border. */
export function splitRow(line: string): string[] {
  const row = line.trim();
  const borders: number[] = [];
  mapLoose(row, (c, at) => {
    if (c === "|") borders.push(at);
    return c;
  });
  const cells = [...borders, row.length].map((end, i) => row.slice(i ? borders[i - 1] + 1 : 0, end).trim());
  if (borders[0] === 0) cells.shift();
  if (borders.length && borders.at(-1) === row.length - 1) cells.pop();
  return cells;
}

/** Text for a table cell: its pipes escaped, except where Pandoc reads them as part of code or math. */
export const escapePipes = (cell: string) => mapLoose(cell, (c) => (c === "|" ? "\\|" : c));
/** Escape what could open code, math or a tag here and close it in the next cell. */
export const escapeOpeners = (cell: string) => mapLoose(cell, (c) => (/[`$<]/.test(c) ? `\\${c}` : c));

/** Take a table caption apart: `: Words {#tbl:x}`. Null if the text doesn't start like one. */
export function captionParts(source: string): { prefix: string; text: string; attrs: string | null } | null {
  const prefix = CAPTION.exec(source)?.[0];
  if (prefix === undefined) return null;
  const body = source.slice(prefix.length);
  const m = new RegExp(String.raw`(?:^|[ \t\n]+)(${ATTR_PATTERN})[ \t]*$`).exec(body);
  const text = m ? body.slice(0, m.index) : body;
  return text.trim() || m ? { prefix, text, attrs: m?.[1] ?? null } : null;
}

const trimEnd = (s: string) => s.replace(/(?:[ \t]*\n)+$/, "");

/** Pandoc definition lists: a term, then one or more `:` definitions. */
function definitionList(src: string): string | null {
  if (!/^(?![\s#>|:~`$+]|[-*][ \t]|\d+[.)][ \t]|<!--)[^\n]+\n(?:[ \t]*\n)?[ ]{0,3}[:~][ \t]+\S/.test(src)) return null;
  const lines = src.split("\n");
  const isDef = (l: string | undefined) => !!l && /^ {0,3}[:~][ \t]+\S/.test(l);
  const blank = (l: string | undefined) => l !== undefined && !l.trim();
  let i = 0;
  let end = 0;
  while (i < lines.length) {
    // A term…
    if (blank(lines[i]) || /^\s/.test(lines[i])) break;
    const def = isDef(lines[i + 1]) ? i + 1 : blank(lines[i + 1]) && isDef(lines[i + 2]) ? i + 2 : -1;
    if (def < 0) break;
    i = def;
    // …and its definitions, with anything indented under them.
    while (i < lines.length) {
      if (isDef(lines[i]) || (!blank(lines[i]) && (/^(?: {2,}|\t)/.test(lines[i]) || !blank(lines[i - 1])))) {
        // A following term may come straight after the definition.
        if (!isDef(lines[i]) && /^\S/.test(lines[i]) && isDef(lines[i + 1])) break;
        end = ++i;
      } else if (blank(lines[i])) {
        let j = i;
        while (blank(lines[j])) j++;
        if (j < lines.length && (isDef(lines[j]) || /^(?: {4}|\t)/.test(lines[j]))) i = j;
        else {
          i = j;
          break;
        }
      } else break;
    }
  }
  return end ? lines.slice(0, end).join("\n") : null;
}

/** `| ` line blocks, as opposed to pipe tables. */
function lineBlock(src: string): string | null {
  const lines = src.split("\n");
  if (lines[1] && /^[|:\- \t]+$/.test(lines[1]) && lines[1].includes("-")) return null;
  let end = 0;
  while (end < lines.length && (/^\|(?:[ \t]|$)/.test(lines[end]) || (end > 0 && /^[ \t]+\S/.test(lines[end])))) end++;
  return end ? lines.slice(0, end).join("\n") : null;
}

function footnoteDef(src: string): { raw: string; label: string; body: string } | null {
  const m = NOTE_START.exec(src);
  if (!m) return null;
  const lines = src.split("\n");
  let end = 1;
  for (let i = 1; i < lines.length; ) {
    if (lines[i].trim()) {
      const afterBlank = !lines[i - 1].trim();
      if (NOTE_START.test(lines[i]) || (afterBlank && !/^(?: {4}|\t)/.test(lines[i])) || /^:{3,}/.test(lines[i])) break;
      end = ++i;
    } else i++;
  }
  const raw = lines.slice(0, end).join("\n");
  const body = [lines[0].slice(m[0].length), ...lines.slice(1, end).map((l) => l.replace(/^(?: {1,4}|\t)/, ""))].join("\n");
  return { raw, label: m[1], body };
}

const block: TokenizerExtension = {
  name: "pandocBlock",
  level: "block",
  // A `:::` line ends a paragraph even without a blank line.
  start: (src) => {
    const m = /\n:{3,}(?=[^\n:]*(?:\n|$|:))/.exec(src);
    return m ? m.index + 1 : undefined;
  },
  tokenizer(src) {
    const raw = (m: RegExpExecArray | null) => (m ? { type: "rawBlock", raw: trimEnd(m[0]) } : undefined);
    const first = src[0] === " " ? src.trimStart()[0] : src[0];
    const comment = first === "<" ? COMMENT.exec(src) : null;
    if (comment) {
      const intent = INTENT.exec(comment[0].trim());
      return intent && !intent[1].includes("-->") ? { type: "sectionNote", raw: comment[0], text: intent[1] } : { type: "rawBlock", raw: comment[0] };
    }
    if (first === "$") {
      const m = BLOCK_MATH.exec(src);
      if (m) return { type: "blockMath", raw: m[0], latex: m[1].trim(), attrs: m[2] ?? null };
    }
    if (first === ":" && DIV_FENCE.test(src)) return raw(DIV_FENCE.exec(src));
    if (first === "\\") {
      const env = TEX_ENV.exec(src);
      const close = env ? `\\end{${env[1]}}` : "";
      const end = env ? src.indexOf(close) : -1;
      if (end > 0 && /^[ \t]*(?:\n|$)/.test(src.slice(end + close.length))) return { type: "rawBlock", raw: src.slice(0, end + close.length) };
    }
    if (first === "[") {
      const note = footnoteDef(src);
      if (note) {
        const top = this.lexer.state.top;
        this.lexer.state.top = true;
        const tokens = this.lexer.blockTokens(note.body, []);
        this.lexer.state.top = top;
        return { type: "footnoteDef", raw: note.raw, label: note.label, tokens };
      }
    }
    if (first === "+" && GRID_TABLE.test(src)) return raw(GRID_TABLE.exec(src));
    if (first === "|") {
      const lines = lineBlock(src);
      if (lines) return { type: "rawBlock", raw: lines };
    }
    if (src.startsWith("---") && YAML_BLOCK.test(src)) return raw(YAML_BLOCK.exec(src));
    const head = src.slice(0, 4000);
    if (first !== "`" && /^[^\n]*(?:\n[^\n]*){0,6}?\n?[ \t]*-+[ \t]+-/.test(head)) {
      if (!/^ {0,3}(?:-[ \t]*){3,}(?:\n|$)/.test(src) || /^[ \t]*-{3,}/.test(src)) {
        const table = MULTILINE_TABLE.exec(src) ?? HEADERLESS_TABLE.exec(src) ?? (/^ {0,3}[-*+>#][ \t]/.test(src) ? null : SIMPLE_TABLE.exec(src));
        if (table) return raw(table);
      }
    }
    const defs = definitionList(src);
    if (defs) return { type: "rawBlock", raw: defs };
    return undefined;
  },
};

// ------------------------------------------------------------------ setting up marked

/** Blank out math, citations and notes so `*` and `_` inside them aren't emphasis. */
const maskForEmphasis = (masked: string) =>
  masked
    .replace(/(?<!\\)\$(?!\s)(?:\\.|[^$\\\n])+?(?<!\s)\$(?!\d)/g, (m) => "a".repeat(m.length))
    .replace(/(?<![\p{L}\p{N}])@[\w:.#$%&+?<>~/-]*\w/gu, (m) => "a".repeat(m.length));

/** A bare `:::` at the left edge closes a fenced block, and whatever is still open in it. */
const DIV_END = /\n:{3,}[ \t]*(?=\n|$)/;
const beforeDivEnd = (src: string) => src.slice(0, DIV_END.exec(src)?.index);

export function installPandoc(instance: Marked) {
  instance.use({
    extensions: [inline, block],
    hooks: { emStrongMask: maskForEmphasis },
    tokenizer: {
      // A single ~ is a subscript in Pandoc, never a strike-through.
      del(src) {
        return src.startsWith("~~") && !src.startsWith("~~~") ? false : (undefined as unknown as false);
      },
      // Marked would take the line that closes a fenced block into the last item or quotation.
      list(src) {
        return /^ {0,3}(?:[*+-]|\d{1,9}[.)])/.test(src) ? Tokenizer.prototype.list.call(this, beforeDivEnd(src)) : false;
      },
      blockquote(src) {
        return /^ {0,3}>/.test(src) ? Tokenizer.prototype.blockquote.call(this, beforeDivEnd(src)) : false;
      },
      // Marked splits rows at every pipe. Show it the table without the ones that aren't
      // borders, then read the cells from the text itself.
      table(src) {
        if (!TABLE_START.test(src)) return false;
        const text = beforeDivEnd(CAPTION_IN_TABLE.exec(src)?.[1] ?? src).split(/\n[ \t]*(?=\n)/, 1)[0];
        const lines = text.split("\n");
        const plain = lines.map((l) => {
          const borders = new Set<number>();
          mapLoose(l, (c, at) => (c === "|" && borders.add(at), c));
          return l.replace(/\|/g, (c, at: number) => (borders.has(at) ? c : "\ue000"));
        });
        const queue = this.lexer.inlineQueue;
        const queued = queue.length;
        const token = Tokenizer.prototype.table.call(this, plain.join("\n"));
        queue.length = queued;
        if (!token) {
          const { state } = this.lexer;
          if (state.rejectedTable && plain.join("\n").startsWith(state.rejectedTable)) state.rejectedTable = text.slice(0, state.rejectedTable.length);
          return undefined as unknown as false;
        }
        const row = (line: string, header: boolean) => {
          const cells = splitRow(line);
          if (cells.slice(token.align.length).some(Boolean)) Object.assign(token, { surplus: true });
          return token.align.map((align, i) => ({ text: cells[i] ?? "", tokens: this.lexer.inline(cells[i] ?? ""), header, align }));
        };
        token.raw = text.slice(0, token.raw.length);
        token.header = row(lines[0], true);
        token.rows = token.rows.map((_, i) => row(lines[i + 2], false));
        return token;
      },
      // A comment with text after it on the same line is part of a paragraph.
      html(src) {
        return /^ {0,3}<!--/.test(src) ? (undefined as unknown as false) : false;
      },
      // Markdown inside <kbd>…</kbd> is still Markdown to Pandoc.
      tag(src) {
        const m = /^(?:<\/?kbd(?:\s[^<>]*)?>|<!--[\s\S]*?-->)/i.exec(src);
        return m ? ({ type: "html", raw: m[0], text: m[0], block: false, inLink: false, inRawBlock: false } as Tokens.Tag) : false;
      },
    },
  });
}

/** Attributes at the end of a heading, and the text before them. */
export function headingAttrs(text: string): { text: string; attrs: string | null } {
  const m = new RegExp(String.raw`(?:^|[ \t]+)(${ATTR_PATTERN})[ \t]*$`).exec(text);
  if (!m || !isAttrs(m[1])) return { text, attrs: null };
  return { text: text.slice(0, m.index).replace(/[ \t]+#+$/, ""), attrs: m[1] };
}
