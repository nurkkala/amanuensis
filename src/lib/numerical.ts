import { frontMatterFence } from "../../shared/frontmatter";
import { marked, type Tokens } from "marked";
import { computeDocument } from "../../shared/quantities";
import { partition } from "./production";
import type { CourseChapter } from "../../shared/workshop";

function tables(markdown: string) {
  const values = new Map<string, { value: string; label: string }>();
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
          values.set(key, { value: cell.text, label: part.path + " · " + row[0].text + " / " + t.header[j].text });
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
    return marked.lexer(doc.markdown.slice(offset)).flatMap((token) => {
      const raw = token.raw;
      const at = doc.markdown.indexOf(raw, offset);
      if (at < 0) return [];
      offset = at + raw.length;
      if (!["paragraph", "list", "blockquote"].includes(token.type)) return [];
      return [{ id: doc.id, at, raw }];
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
      const needle = prior.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp("(?<![\\p{L}\\d.+-])" + needle + "(?![\\p{L}\\d]|\\.\\d)", "gu");
      for (const { id, at, raw } of prose)
        for (const hit of raw.matchAll(match)) {
          const start = at + hit.index;
          hits.push({ id, passage: raw.trim(), start, end: start + prior.value.length });
        }
      results.push({ id: file.id, label: cell.label, from: prior.value, to: cell.value, hits });
    }
  }
  return results;
}
