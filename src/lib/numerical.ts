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
  for (const file of now) {
    const original = before.find((d) => d.id === file.id);
    if (!original) continue;
    const old = tables(original.markdown);
    for (const [k, cell] of tables(file.markdown)) {
      const prior = old.get(k);
      if (!prior || prior.value === cell.value) continue;
      const hits = [];
      const needle = prior.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const match = new RegExp("(?<![\\p{L}\\d.])" + needle + "(?![\\p{L}\\d]|\\.\\d)", "u");
      for (const doc of now) {
        let offset = 0;
        for (const token of marked.lexer(doc.markdown)) {
          const at = doc.markdown.indexOf(token.raw, offset);
          if (at < 0) continue;
          offset = at + token.raw.length;
          if (!["paragraph", "list", "blockquote"].includes(token.type) || !match.test(token.raw)) continue;
          const start = at + token.raw.search(match);
          hits.push({ id: doc.id, passage: token.raw.trim(), start, end: start + prior.value.length });
        }
      }
      results.push({ id: file.id, label: cell.label, from: prior.value, to: cell.value, hits });
    }
  }
  return results;
}
