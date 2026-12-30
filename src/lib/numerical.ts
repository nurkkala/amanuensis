import { frontMatterFence } from "../../shared/frontmatter";
import { marked, type Tokens } from "marked";
import { computeDocument } from "../../shared/quantities";
import { partition } from "./production";
import type { CourseChapter } from "../../shared/workshop";

function tables(markdown: string) {
  const values = new Map<string, { value: string; label: string; row: string; column: string }>();
  const repeated = new Set<string>();
  for (const part of partition(computeDocument(markdown)).parts) {
    for (const token of marked.lexer(part.text)) {
      if (token.type !== "table") continue;
      const t = token as Tokens.Table;
      for (const row of t.rows)
        row.forEach((cell, j) => {
          if (!j || !/^[-+]?\d+(?:\.\d+)?(?:\s*[%a-zA-Zµ]+)?$/.test(cell.text)) return;
          const key = JSON.stringify([part.path, t.header.map((h) => h.text), row[0].text, j]);
          if (values.has(key)) repeated.add(key);
          values.set(key, {
            value: cell.text,
            row: row[0].text,
            column: t.header[j].text,
            label: part.path + " · " + row[0].text + " / " + t.header[j].text,
          });
        });
    }
  }
  for (const key of repeated) values.delete(key);
  return values;
}
export function numericalChanges(before: CourseChapter[], now: CourseChapter[]) {
  const results = [];
  // Parse candidate prose once per chapter and keep exact offsets for the preview.
  const prose = now.flatMap((doc) => {
    let offset = frontMatterFence(doc.markdown)?.[0].length ?? 0;
    let section = "Opening",
      group = 0;
    return marked.lexer(doc.markdown.slice(offset)).flatMap((token) => {
      if (token.type === "heading") {
        section = token.text;
        group++;
      }
      const raw = token.raw;
      const at = doc.markdown.indexOf(raw, offset);
      if (at < 0) return [];
      offset = at + raw.length;
      if (!["paragraph", "list", "blockquote"].includes(token.type)) return [];
      return [{ id: doc.id, at, raw, section, group }];
    });
  });
  for (const file of now) {
    const original = before.find((d) => d.id === file.id);
    if (!original) continue;
    const old = tables(original.markdown);
    for (const [k, cell] of tables(file.markdown)) {
      const prior = old.get(k);
      if (!prior || prior.value === cell.value) continue;
      const hits = [];
      const cited = new Set<(typeof prose)[number]>();
      const needle = prior.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp("(?<![\\p{L}\\d.+-])" + needle + "(?![\\p{L}\\d]|\\.\\d)", "gu");
      for (const paragraph of prose) {
        const { id, at, raw } = paragraph;
        const plain = raw.replace(/(`+)[^`]*?\1|<!--[^]*?-->|\]\([^)]*\)/g, (m) => " ".repeat(m.length));
        for (const hit of plain.matchAll(match)) {
          cited.add(paragraph);
          const start = at + hit.index;
          hits.push({ id, passage: raw.trim(), start, end: start + prior.value.length });
        }
      }
      const leads = [];
      const names = (line: string, word: string) =>
        word.trim().length >= 3 && line.toLowerCase().includes(word.trim().toLowerCase());
      let previous: (typeof prose)[number] | undefined;
      for (const p of prose) {
        if (cited.has(p)) {
          previous = p;
          continue;
        }
        const same = previous && p.id === previous.id && p.group === previous.group;
        const conclusion =
          /\b(therefore|thus|hence|consequently|suggests?|shows?|implies|means|so|as a result|conclude|recommend|faster|slower|best|worst|higher|lower|cheaper|exceeds?|outperforms?)\b/i.test(
            p.raw,
          );
        const named = names(p.raw, cell.row) && (names(p.raw, cell.column) || conclusion);
        if (named || (same && conclusion)) {
          leads.push({
            id: p.id,
            section: p.section,
            passage: p.raw.trim(),
            reason: named ? "Same row and measure or comparison" : "Conclusion following a possible dependency",
          });
          previous = p;
        } else previous = undefined;
      }
      results.push({ id: file.id, label: cell.label, from: prior.value, to: cell.value, hits, leads });
    }
  }
  return results;
}
