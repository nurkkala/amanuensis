import { marked, type Tokens } from "marked";
import type { SectionInfo } from "./outline";
import { chatParts } from "./chatParts";

// Recover suggestions from existing replies, including models that don't follow
// the requested list format. Never interpret a fenced insertion as an instruction.
export function reviewSteps(reply: string) {
  const prose = chatParts(reply, false)
    .filter((p) => p.kind === "text")
    .map((p) => p.text)
    .join("\n\n")
    .trim();
  const tokens = marked.lexer(prose);
  const headings = tokens.filter((t): t is Tokens.Heading => t.type === "heading");
  // Ignore a single introductory heading above several peer suggestions.
  const level = [...new Set(headings.map((h) => h.depth))]
    .sort()
    .find((n) => headings.filter((h) => h.depth === n).length > 1);
  const items: string[] = [];
  if (level) {
    let body = "";
    let afterHeading = false;
    for (const t of tokens) {
      if (t.type === "heading" && t.depth <= level) {
        if (body) items.push(body.trim());
        body = t.depth === level ? t.text + "\n" : "";
        afterHeading = true;
      } else if (body && !(afterHeading && t.type === "space")) {
        body += t.raw;
        afterHeading = false;
      }
    }
    if (body) items.push(body.trim());
  } else {
    for (const t of tokens) {
      if (t.type === "list") items.push(...t.items.map((item: Tokens.ListItem) => item.text.trim()));
    }
  }
  if (!items.length) {
    const paragraphs = tokens.filter((t): t is Tokens.Paragraph => t.type === "paragraph").map((t) => t.text.trim());
    items.push(...(paragraphs.length ? paragraphs : [prose]));
  }
  return items
    .map((s) =>
      s
        .replace(/\*\*(.+?)\*\*/g, "$1")
        .replace(/^\d+[.)]\s+/, "")
        .trim(),
    )
    .filter(Boolean);
}

const normalized = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
export function mentionedHeading(step: string, headings: Pick<SectionInfo, "title">[]) {
  const words = " " + normalized(step) + " ";
  const matches = headings.flatMap(({ title }, i) => {
    const name = normalized(title);
    return name.length >= 5 && words.includes(" " + name + " ") ? [i] : [];
  });
  return matches.length === 1 ? matches[0] : undefined;
}
