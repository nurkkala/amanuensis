import { marked } from "marked";

/** Fenced and inline code, and escaped characters that would otherwise open it. */
const code =
  /\\[\\`]|(?<=^[ \t>]*(?:(?:[-*+]|\d+[.)])[ \t]+)*)(`{3,}(?=[^`\n]*\n)|~{3,})[^\n]*\n(?:[^]*?\n)??[ \t>]*\1[`~]*[ \t]*$|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[^])+?(?<!`)\2(?!`)/m;
const commentOrCode = new RegExp("<!--[^]*?-->|" + code.source, "gm");

/** Remove HTML comments, except those shown as part of a code sample. */
export const withoutComments = (text: string) => text.replace(commentOrCode, (s) => (s.startsWith("<!--") ? "" : s));

const label = /^ {0,3}(?:\*\*)?(?:answer(?: key)?|solution|instructor note|teacher note)\s*:/i;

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
    const at = lines.slice(from, to).findIndex((l) => label.test(l));
    if (at < 0) return;
    const blank = lines.slice(from + at, to).findIndex((l) => !l.trim());
    remove(from + at, blank < 0 ? to : from + at + blank);
    if (blank >= 0) return;
    // Without a blank line between them, the next block is part of the answer.
    for (let end = to, next = i + 1; blocks[next]?.from === end; next++) {
      remove(blocks[next].from, blocks[next].to);
      end = blocks[next].to;
    }
  });
  return drop;
}

/** Remove the answers and teaching notes that the author labeled in the text itself. */
export function withoutAnswers(text: string) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const drop = answerLines(lines);
  return lines.filter((_, i) => !drop[i]).join("\n");
}
