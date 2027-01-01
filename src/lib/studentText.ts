import { marked, type Token, type Tokens } from "marked";
import { parseAttrs } from "./pandoc";

/** Fenced and inline code, and escaped characters that would otherwise open it. */
const code =
  /\\[\\`]|(?<=^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}(?=[^`\n]*\n)|~{3,})[^\n]*\n(?:[^]*?\n)??[ \t>]*\1[`~]*[ \t]*$|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[^])+?(?<!`)\2(?!`)/m;
const commentOrCode = new RegExp("<!--[^]*?-->|" + code.source, "gm");

/** Remove HTML comments, except those shown as part of a code sample. */
export const withoutComments = (text: string) => text.replace(commentOrCode, (s) => (s.startsWith("<!--") ? "" : s));

/** Told about a passage the author should check. */
type Unsure = (passage: string) => void;
const brief = (text: string) => text.trim().split("\n")[0].slice(0, 120);

export const isPrivate = (classes: string[]) => classes.some((c) => ["instructor", "answer", "solution", "teacher", "key"].includes(c));

/** Remove `::: {.solution}` blocks, with any headings and blocks inside them. One left open runs to the end. */
export function withoutPrivateBlocks(text: string, unsure?: Unsure) {
  let fence = "",
    depth = 0,
    from = 0,
    opening = "";
  const kept = text
    .split("\n")
    .filter((line) => {
      const gone = from > 0;
      const mark = /^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*(`{3,}(?=[^`]*$)|~{3,})(.*)$/.exec(line);
      if (fence) {
        if (mark?.[1].startsWith(fence) && !mark[2].trim()) fence = "";
        return !gone;
      }
      if (mark) {
        fence = mark[1];
        return !gone;
      }
      const div = /^ {0,3}:{3,}[ \t]*(.*?)[\s:]*$/.exec(line)?.[1];
      if (div === undefined) return !gone;
      if (div) {
        depth++;
        const classes = div.startsWith("{") ? parseAttrs(div).classes : [div];
        if (!from && isPrivate(classes)) {
          from = depth;
          opening = line;
        }
        return !from;
      }
      if (depth && depth-- === from) from = 0;
      return !gone;
    })
    .join("\n");
  if (from) unsure?.("Removed to the end, because this block is never closed: " + brief(opening));
  return kept;
}

const kind =
  "((?:(?:correct|model|sample|suggested|expected) )?(?:answer keys?|answers?|solutions?)|(?:instructor|teacher|teaching) notes?)";
const which = String.raw`(?:\s+\d+|\s+(?:to|for)\s+(?:question|exercise|problem|quiz|lab|task)s?(?:\s+\d+)?)?(?:\s*\([^()\n]*\))?`;
const marks = String.raw`(?:\*{1,3}|_{1,3})`;
/** "Answer: b", "**Answer:** b", "**Answer**: b" or "**Answer.** b". */
const labeled = new RegExp(
  `^ {0,3}(?:${marks}?${kind}${which}\\s*(?:${marks}\\s*:|:\\s*${marks}?)|${marks}${kind}${which}\\.${marks})(.*)$`,
  "i",
);
const alone = new RegExp(`^ {0,3}(${marks}?)${kind}${which}${marks}?\\s*$`, "i");
/** Space left for the student to write in. The editor escapes underscores. */
const toFillIn = /^(?=.*_)[\s\\_.]+$/;

/** An answer label at the start of a line. "Bare" means the answer itself comes next. */
function labelOn(line: string, wholeBlock: boolean) {
  const inline = labeled.exec(line);
  if (inline) {
    const rest = inline[3].trim();
    return toFillIn.test(rest) ? null : { name: inline[1] ?? inline[2], bare: !rest || rest.endsWith(":") };
  }
  const own = alone.exec(line);
  // An unmarked word on a line of its own can be wrapped prose unless it is the whole paragraph.
  return own && (own[1] || wholeBlock) ? { name: own[2], bare: true } : null;
}

/** How a paragraph that explains the answer before it often starts. */
const explanation = /^[*_]*(?:because|since|this is|it is|the (?:correct|right|other)|options?|choices?)\b/i;

/** The number a question or an answer starts with, or 0. */
function numberOf(token: Token) {
  if (token.type === "list") return token.ordered ? Number(token.start) : 0;
  if (token.type !== "paragraph") return 0;
  return Number(/^[*_]*(?:(?:q|question|exercise|problem)\s*)?(\d+)(?:[):*_]|\.(?!\d)|\s*[a-z]\b)/i.exec(token.raw)?.[1] ?? 0);
}

/** Which lines hold labeled answers. Blocks are read whole, so code is never cut in the middle. */
function answerLines(lines: string[], unsure?: Unsure) {
  const drop = lines.map(() => false);
  let line = 0;
  const blocks = marked.lexer(lines.join("\n")).flatMap((token) => {
    const from = line + (/^\n*/.exec(token.raw)![0].length);
    line += token.raw.split("\n").length - 1;
    return token.type === "space" ? [] : [{ token, from, to: from + token.raw.trim().split("\n").length }];
  });
  const remove = (from: number, to: number) => drop.fill(true, from, to);
  // A list item or quotation that opens with an answer label is an answer as a whole.
  const inside = (content: string[], from: number): void => {
    const written = content.filter((l) => l.trim());
    // A single word, such as "Solutions" in a list of topics, labels nothing.
    if (written.length && labelOn(written[0], written.length > 1)) remove(from, from + content.length);
    else if (written.length > 1) answerLines(content, unsure).forEach((gone, i) => gone && remove(from + i, from + i + 1));
  };
  blocks.forEach(({ token, from, to }, i): void => {
    if (token.type === "code" && isPrivate(parseAttrs(/\{.*\}/.exec(token.lang ?? "")?.[0]).classes)) remove(from, to);
    if (drop[from] || token.type === "code" || token.type === "heading") return;
    if (token.type === "blockquote") return inside(lines.slice(from, to).map((l) => l.replace(/^ {0,3}> ?/, "")), from);
    if (token.type === "list") {
      let start = from;
      for (const item of (token as Tokens.List).items) {
        const own = lines.slice(start, Math.min(to, start + item.raw.replace(/\n$/, "").split("\n").length));
        const marker = /^\s*(?:[-*+]|\d+[.)])(?: {1,4}(?! )| |\t|$)/.exec(own[0])?.[0].length ?? 0;
        const indent = new RegExp(`^ {0,${marker}}`);
        inside(own.map((l, i) => (i ? l.replace(/^\t/, "    ").replace(indent, "") : l.slice(marker))), start);
        start += own.length;
      }
      return;
    }
    const own = lines.slice(from, to);
    const at = own.findIndex((l) => labelOn(l, own.length === 1));
    if (at < 0) return;
    const { name, bare } = labelOn(own[at], own.length === 1)!;
    const blank = own.slice(at).findIndex((l) => !l.trim());
    remove(from + at, blank < 0 ? to : from + at + blank);
    if (blank >= 0) return;
    let next = i + 1;
    const take = () => remove(blocks[next].from, blocks[next++].to);
    const more = () => next < blocks.length && !["heading", "hr"].includes(blocks[next].token.type);
    // Without a blank line between them, the next block is part of the answer.
    while (more() && blocks[next].from === blocks[next - 1].to) take();
    const keep = () => unsure?.("Kept after an answer: " + brief(blocks[next].token.raw));
    if (!bare) {
      // A code sample, table or new list can belong to the answer. Numbered questions carry on from before.
      const following = more() && blocks[next].token;
      const explains = following && following.type === "paragraph" && explanation.test(following.raw);
      if (following && (explains || (["code", "table", "list"].includes(following.type) && numberOf(following) < 2))) keep();
      return;
    }
    // "Answer:" can be a blank for the student, followed by the next question.
    const several = /s$|key$/i.test(name);
    if (next === i + 1 && more() && (several || numberOf(blocks[next].token) < 2)) take();
    while (several && more() && numberOf(blocks[next].token) > 1) take();
    if (next > i + 1 && more() && numberOf(blocks[next].token) < 2) keep();
  });
  return drop;
}

/** Remove the answers and teaching notes that the author labeled in the text itself. */
export function withoutAnswers(text: string, unsure?: Unsure) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const drop = answerLines(lines, unsure);
  return lines.filter((_, i) => !drop[i]).join("\n");
}

const work = String.raw`(?:question|exercise|problem|quiz(?:ze)?|test|exam|lab|task|assignment|homework)`;
const answerTitle = new RegExp(
  `^(?:${work}(?:\\s+\\d+)?\\s+)?(?:(?:correct|model|sample|suggested|expected)\\s+)?(?:answers?|solutions?)` +
    `(?:\\s*$|\\s*[:.(–—]|\\s+-\\s|\\s+\\d|\\s+(?:and|&)\\s|\\s+(?:to|for)\\s+(?:the\\s+)?${work}s?\\b)`,
  "i",
);
const teacherTitle = /^(?:\w+\s+)?answer key\b|^(?:(?:instructor|teacher)(?:['’]?s)?\s+(?:notes?|guide|key|answers?|solutions?)|teaching notes?)\b/i;

/** A heading that names an answer section. Others, such as "Solution architecture", are left for the author to check. */
export function privateTitle(title: string) {
  const plain = title.replace(/[*_`]/g, "").replace(/^\s*\d+(?:\.\d+)*[.):]?\s+/, "").trim();
  return answerTitle.test(plain) || teacherTitle.test(plain);
}

const answerWord = String.raw`(?:answers?(?: keys?)?|solutions?)`;
const hints = [
  new RegExp(`\\b${answerWord}(?:\\*\\*|__)?\\s*[:=](?![\\s\\\\_.*]*_)`, "i"),
  new RegExp(`^[\\s>]*${answerWord}\\s+[–—]\\s`, "i"),
  /\bcorrect (?:answer|choice|option|response)s? (?:is|are|was|were)\b/i,
  new RegExp(`^[\\s>]*(?:(?:[-*+]|\\d+[.)])\\s+)*(?:\\*\\*|__)(?:\\w+ )?${answerWord}\\b`, "i"),
  new RegExp(`^ {0,3}#{1,6}\\s+(?!answer (?:the|these|this|each|every|all|in|with)\\b)(?:${answerWord}\\b|.*\\b${answerWord}\\W*(?:\\{.*)?$)`, "i"),
  /^ {0,3}#{1,6}\s.*\b(?:(?:mark|marking|grading|scoring) (?:notes?|guide|scheme|key)|instructors?|teachers?)\b/i,
  new RegExp(`\\|\\s*(?:\\*\\*)?(?:correct )?${answerWord}(?:\\*\\*)?\\s*\\|`, "i"),
  new RegExp(`<summary[^>]*>[^<]*\\b${answerWord}\\b`, "i"),
  /\{[^{}\n]*\.(?:instructor|answer|solution|teacher|key)\b[^{}\n]*\}|class="[^"]*\b(?:instructor|answer|solution|teacher)\b/,
  /<!--/,
  /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)*(?:\*\*|__)?(?:ans|rationale|explanation)\b\.?(?:\*\*|__)?\s*:/i,
  // The choice marked as correct.
  /^[\s>]*(?:[-*+]|\d+[.)])\s+\[[xX]\]\s/,
];
/** "A:" is an answer only beside a "Q:". Alone it can be one of the choices. */
const questionLine = /^[\s>]*(?:\*\*|__)?Q\d*\s*[:.]/m;
const shortAnswer = /^[\s>]*(?:\*\*|__)?A\d*(?:\*\*|__)?\s*[:.]/;
const codeHints = [
  /^[ \t>]*(?:`{3,}|~{3,}).*\bfile=\S*(?:answer|solution)/i,
  new RegExp(`^\\s*(?:#|//|--|/\\*|<!--)\\s*${answerWord}\\s*(?::|\\*/|-->|$)`, "i"),
];

/** Lines of a finished student text that may still hold answers, for the author to check. */
export function answersLeft(text: string) {
  const found = new Set<string>();
  const check = (part: string, patterns: RegExp[]) => {
    for (const line of part.split("\n")) if (patterns.some((p) => p.test(line))) found.add(brief(line));
  };
  const prose = text.replace(new RegExp(code.source, "gm"), (sample) => {
    if (!/^[ \t]*(?:`{3}|~{3})/.test(sample)) return "`code`";
    check(sample, codeHints);
    return "";
  });
  check(prose, questionLine.test(prose) ? [...hints, shortAnswer] : hints);
  return [...found];
}
