// A caption's Markdown, for showing under a figure: emphasis, code, equations and references.
import DOMPurify from "dompurify";
import katex from "katex";
import { marked } from "marked";

const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** `refs` gives the words for a bracketed citation that is a cross-reference, or null. */
export function captionHtml(source: string, refs: (citation: string) => string | null = () => null): string {
  const kept: string[] = [];
  const keep = (html: string) => `\uE000${kept.push(html) - 1}\uE001`;
  const text = source
    .replace(/[\uE000\uE001]/g, "")
    .replace(/(?<![\\$])\$(?![\s$])((?:\\.|[^$\\])+?)(?<!\s)\$(?!\d)/g, (_, tex: string) => keep(katex.renderToString(tex, { throwOnError: false })))
    .replace(/\[[^\[\]]*@[^\[\]]+\]/g, (c) => {
      const words = refs(c);
      return words === null ? c : keep(escape(words));
    });
  const html = marked.parseInline(text, { async: false, gfm: true }) as string;
  return DOMPurify.sanitize(html, { ALLOWED_TAGS: ["em", "strong", "code", "sub", "sup", "del", "a"], ALLOWED_ATTR: [] }).replace(/\uE000(\d+)\uE001/g, (_, i) => kept[Number(i)]);
}
