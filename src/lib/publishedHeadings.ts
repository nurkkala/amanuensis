import { parseAttrs } from "./pandoc";
import { rolePrefix } from "../../shared/sectionRoles";
import { numberParts, partPrefix, type Level } from "../../shared/curriculum";

/** The same as nameParts, in the Markdown itself. */
export function nameHeadings(body: string, parts: Level[] | null): string {
  const lines = body.split("\n");
  const heads: {
    kv: [string, string][];
    classes: string[];
    line: number;
    level: number;
    unnumbered: boolean;
    title: string;
    at: number;
  }[] = [];
  let fence = "";
  let comment = false;
  lines.forEach((l, line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(l)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !l.trim().slice(mark.length).trim()) fence = "";
      return;
    }
    if (mark && !comment) return void (fence = mark);
    const inside = comment;
    comment = l.lastIndexOf("<!--") > l.lastIndexOf("-->") || (comment && !l.includes("-->"));
    const m = inside ? null : /^( {0,3}(#{1,6})[ \t]+)(\S.*)$/.exec(l);
    if (m) {
      const attrs = parseAttrs(m[3].match(/\{[^{}]*\}\s*#*\s*$/)?.[0].replace(/\s*#*\s*$/, ""));
      heads.push({
        ...attrs,
        line,
        level: m[2].length,
        unnumbered: attrs.classes.includes("unnumbered"),
        title: m[3],
        at: m[1].length,
      });
    }
  });
  const numbers = parts ? numberParts(heads, parts) : [];
  heads.forEach((h, i) => {
    const n = numbers[i];
    const prefix = rolePrefix(h, h.title) || partPrefix(n, h.title);
    if (prefix) lines[h.line] = lines[h.line].slice(0, h.at) + prefix + h.title;
  });
  return lines.join("\n");
}
