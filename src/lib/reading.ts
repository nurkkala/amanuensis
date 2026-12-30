import { rolePrefix } from "../../shared/sectionRoles";
import { parseAttrs } from "./pandoc";
export type Chapter = { id?:string; title: string; order: number; body: string };
export function analyze(chapters: Chapter[]) {
  const rows = chapters
    .slice()
    .sort((a, b) => a.order - b.order)
    .flatMap((chapter) => {
      const clean = chapter.body.replace(/<!--[^]*?-->/g, "").trim().replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1.*$/gm, "");
      let index=-1;
      return clean.split(/(?=^#{1,6} )/m).map((section) => {
        const heading = section.match(/^#+ (.+)/);
        const attrs = parseAttrs(heading?.[1].match(/\{[^{}]*\}$/)?.[0]);
        const title = heading?.[1].replace(/\s*\{[^{}]*\}$/, "") || "Opening";
        const text = section.slice(heading?.[0].length ?? 0).trim();
        const words = text.match(/[\p{L}\d]+/gu) ?? [];
        const sentences = Math.max(1, text.split(/[.!?]+(?:\s|$)/).filter((s) => s.trim()).length);
        return {
          id:chapter.id,heading:heading?++index:index,
          chapter: chapter.title,
          title: rolePrefix(attrs, title) + title,
          text,
          words: words.length,
          mean: Math.round(words.length / sentences),
          notes: [] as string[],
          links: [] as { term: string; to: number }[],
        };
      });
    });
  const definitions = new Map<string, { index: number; meaning: string }>();
  const uses = new Set<string>();
  const termKey = (s: string) => s.trim().toLowerCase();
  rows.forEach((r, index) => {
    for (const match of r.text.matchAll(/^(?:\*\*)?([\p{L}][\p{L}\d -]{1,48}?)(?:\*\*)?(?: means | is defined as |:\s+)([^\n.]+)/gmu)) {
      const term = termKey(match[1]),
        meaning = match[2].trim();
      if (["requires", "prerequisites", "objective", "outcome"].includes(term)) continue;
      const old = definitions.get(term);
      if (old && termKey(old.meaning) !== termKey(meaning))
        r.notes.push("Compare definitions of " + term + " with " + rows[old.index].chapter + " · " + rows[old.index].title + " — " + old.meaning);
      if (!old) definitions.set(term, { index, meaning });
    }
  });
  const totals = rows.map((r) => r.words).sort((a, b) => a - b);
  const median = totals[Math.floor(totals.length / 2)];
  rows.forEach((r, index) => {
    if (index && r.mean && rows[index - 1].mean && Math.abs(r.mean - rows[index - 1].mean) >= 10)
      r.notes.push("Sentence length shifts by at least ten words.");
    if (r.words > Math.max(200, median * 3)) r.notes.push("More than three times the median section length.");
    const requires =
      r.text
        .match(/^(?:Requires|Prerequisites):\s*(.+)/im)?.[1]
        .split(/[,;]/)
        .map(termKey) ?? [];
    for (const term of requires) if (!definitions.has(term)) r.notes.push("Missing definition for " + term);
    const words = r.text.toLowerCase().match(/[\p{L}\d-]+/gu) ?? [];
    const found = new Set(requires);
    for (let i = 0; i < words.length; i++) {
      let phrase = "";
      for (let j = i; j < Math.min(i + 8, words.length); j++) {
        phrase += (phrase ? " " : "") + words[j];
        if (definitions.has(phrase)) found.add(phrase);
      }
    }
    for (const term of found) {
      const d = definitions.get(term);
      if (!d || d.index === index) continue;
      r.links.push({ term, to: d.index });
      if (d.index > index && !uses.has(term))
        r.notes.push("Consider moving " + rows[d.index].title + " earlier or add a refresher — " + term + ": " + d.meaning);
      uses.add(term);
    }
  });
  return rows;
}
