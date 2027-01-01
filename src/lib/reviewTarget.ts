import DOMPurify from "dompurify";
import { Marked } from "marked";

// A target is manuscript text. Keep literal HTML visible and avoid loading
// images or other resources when the author is only inspecting a passage.
const escape = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const renderer = new Marked({
  gfm: true,
  renderer: {
    html: ({ text }) => escape(text),
    image: ({ text }) => "[Image" + (text ? " · " + escape(text) : "") + "]",
  },
});

export function reviewTarget(markdown: string, curriculum: boolean) {
  const prerequisites: string[] = [];
  const blocks = renderer.lexer(markdown).filter((token) => {
    // Match whole declarations only. Samples in code, quotes, tables and
    // paragraphs that also contain instructions must stay in the body.
    if (!curriculum || token.type !== "paragraph") return true;
    const line: string = token.text.trim();
    const declaration = line.match(/^(?:\*\*)?(?:requires|prerequisites)(?:\*\*)?:(?:\*\*)?[ \t]+(.+)$/i);
    if (!declaration) return true;
    const terms = declaration[1]
      .split(/[,;]/)
      .map((s) => s.trim())
      .filter(Boolean);
    prerequisites.push(...terms);
    return !terms.length;
  });
  const html = DOMPurify.sanitize(renderer.parser(blocks), {
    ALLOWED_TAGS: [
      "p",
      "ol",
      "ul",
      "li",
      "em",
      "strong",
      "del",
      "blockquote",
      "code",
      "pre",
      "br",
      "hr",
      "table",
      "thead",
      "tbody",
      "tr",
      "th",
      "td",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
    ],
    ALLOWED_ATTR: ["start", "align"],
  });
  return { prerequisites, html };
}
