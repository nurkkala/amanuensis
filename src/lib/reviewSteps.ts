import type { Node } from "@tiptap/pm/model";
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
  if (
    !level &&
    /^\s*(?:\*\*)?(?:quote|what|suggested action)\b\*?\*?:/im.test(prose) &&
    !tokens.some((t) => t.type === "list")
  ) {
    items.push(prose.replace(/^#+ .+\n/, ""));
  } else if (level) {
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
    const paragraphs = tokens
      .filter((t): t is Tokens.Paragraph => t.type === "paragraph")
      .map((t) => t.text.trim());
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

export function reviewFinding(item: string) {
  const fields = new Map<string, string>();
  const labels = [
    ...item.matchAll(
      /^\s*(?:[-*] )?(where|section|quote|passage|what|issue|why|suggested action|action|recommendation)\s*:[ \t]*/gim,
    ),
  ];
  for (const [i, m] of labels.entries()) {
    fields.set(m[1].toLowerCase(), item.slice(m.index + m[0].length, labels[i + 1]?.index).trim());
  }
  const bare = (s = "") => s.replace(/^>\s*/, "").replace(/^(?:"(.*)"|“(.*)”|`(.*)`)$/s, "$1$2$3");
  const where = bare(fields.get("where") || fields.get("section"));
  const quote = bare(fields.get("quote") || fields.get("passage"));
  const what = fields.get("what") || fields.get("issue");
  const why = fields.get("why");
  const action = fields.get("suggested action") || fields.get("action") || fields.get("recommendation");
  return { where, quote, what: what || "", why, action: action || item };
}

// A heading is a hint for navigation. Only a literal, unambiguous quote
// authorizes an automatic target, confined to the named section's own prose.
export function reviewAnchor(doc: Node, headings: SectionInfo[], where: string, quote: string) {
  const named = where ? headings.filter((h) => normalized(h.title) === normalized(where)) : [];
  if (!quote.trim() || (where && !named.length)) return;
  const hits: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (hits.length > 1 || node.type.name === "sectionNote") return false;
    if (node.type.name !== "paragraph") return;
    if (where && !named.some((h) => h.pos < pos && pos < h.bodyEnd)) return false;
    // A one-character placeholder preserves offsets across inline atoms.
    const text = node.textBetween(0, node.content.size, "", "\uFFFC");
    const i = text.indexOf(quote);
    if (i >= 0) {
      const from = pos + i + 1;
      hits.push({ from, to: from + quote.length });
      if (text.indexOf(quote, i + 1) >= 0) hits.push(hits[0]);
    }
    return false;
  });
  return hits.length === 1 ? hits[0] : undefined;
}
