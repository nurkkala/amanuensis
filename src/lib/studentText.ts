import { marked, type Token } from "marked";

/** Fenced and inline code, and escaped characters that would otherwise open it. */
const code =
  /\\[\\`]|(?<=^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}(?=[^`\n]*\n)|~{3,})[^\n]*\n(?:[^]*?\n)??[ \t>]*\1[`~]*[ \t]*$|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[^])+?(?<!`)\2(?!`)/m;
const commentOrCode = new RegExp("<!--[^]*?-->|" + code.source, "gm");

/** Remove HTML comments, except those shown as part of a code sample. */
export const withoutComments = (text: string) => text.replace(commentOrCode, (s) => (s.startsWith("<!--") ? "" : s));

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

/** The number a question or an answer starts with, or 0. */
function numberOf(token: Token) {
  if (token.type === "list") return token.ordered ? Number(token.start) : 0;
  if (token.type !== "paragraph") return 0;
  return Number(/^[*_]*(?:(?:q|question|exercise|problem)\s*)?(\d+)(?:[):*_]|\.(?!\d)|\s*[a-z]\b)/i.exec(token.raw)?.[1] ?? 0);
}

/** Which lines hold labeled answers. Blocks are read whole, so code is never cut in the middle. */
function answerLines(lines: string[]) {
  const drop = lines.map(() => false);
  let line = 0;
  const blocks = marked.lexer(lines.join("\n")).flatMap((token) => {
    const from = line + (/^\n*/.exec(token.raw)![0].length);
    line += token.raw.split("\n").length - 1;
    return token.type === "space" ? [] : [{ token, from, to: from + token.raw.trim().split("\n").length }];
  });
  const remove = (from: number, to: number) => drop.fill(true, from, to);
  blocks.forEach(({ token, from, to }, i) => {
    if (drop[from] || token.type === "code" || token.type === "heading") return;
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
    if (!bare) return;
    // "Answer:" can be a blank for the student, followed by the next question.
    const several = /s$|key$/i.test(name);
    if (next === i + 1 && more() && (several || numberOf(blocks[next].token) < 2)) take();
    while (several && more() && numberOf(blocks[next].token) > 1) take();
  });
  return drop;
}

/** Remove the answers and teaching notes that the author labeled in the text itself. */
export function withoutAnswers(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const drop = answerLines(lines);
  return lines.filter((_, i) => !drop[i]).join("\n");
}
