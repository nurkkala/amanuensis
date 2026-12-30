import { partition, type Part } from "./production";
import { parseAttrs } from "./pandoc";
import { headingAttrs } from "../editor/markdown/lexer";
import { claimSchema } from "../../shared/production";

function identifier(p: Part) {
  return p.depth ? parseAttrs(headingAttrs(p.text.trimStart().split("\n")[0]).attrs).id : "";
}
export function passageAt(markdown: string, section: Part, term: string) {
  const book = partition(markdown);
  if (term.trim()) {
    const query = term.trim().toLowerCase();
    return book.parts
      .flatMap((p) => {
        const hits = p.text.split(/\n\s*\n/).filter((line) => line.toLowerCase().includes(query));
        return hits.length ? [p.path, ...hits] : [];
      })
      .join("\n\n");
  }
  const tag = identifier(section);
  let matches = tag ? book.parts.filter((p) => identifier(p) === tag) : [];
  if (!matches.length) matches = book.parts.filter((p) => p.path === section.path && (!tag || !identifier(p)));
  if (matches.length > 1) return "Ambiguous heading. Use a phrase to narrow the search.";
  return matches.length ? book.slice(matches[0]).trim() : "";
}

export function verifiedClaims(parts: Part[], raw: unknown) {
  const { pairs } = claimSchema.parse(raw);
  const seen = new Set<string>();
  const accepted = pairs.flatMap((p) => {
    const a = parts[p.first],
      b = parts[p.second];
    const exact = (s: Part, q: string) =>
      s && q.trim().length >= 8 && s.text.includes(q) && s.text.indexOf(q) === s.text.lastIndexOf(q);
    if (!exact(a, p.left) || !exact(b, p.right) || p.left === p.right) return [];
    const key = JSON.stringify([p.left, p.right].sort());
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ ...p, first: a.path, second: b.path }];
  });
  return { accepted, skipped: pairs.length - accepted.length };
}
