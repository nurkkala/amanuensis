// Pandoc's messages, in words that help an author.
import type { ExportWarning } from "../../shared/export.js";

const LABEL_NAME: Record<string, string> = { fig: "figure", tbl: "table", eq: "equation", sec: "section", lst: "listing" };

export function readWarnings(stderr: string): ExportWarning[] {
  const out: ExportWarning[] = [];
  // A message starts at “[WARNING]” and may go on over indented lines.
  const messages = stderr.split(/^(?=\[(?:WARNING|AMANUENSIS|INFO|ERROR)\])/m);
  for (const raw of messages) {
    const own = raw.match(/^\[AMANUENSIS\] ([\w-]+)\t(.*)/);
    if (own) {
      const [, kind, id] = own;
      const what = LABEL_NAME[id.split(":")[0]] ?? "item";
      if (kind === "missing-label") out.push({ kind: "reference", message: `There's no ${what} labelled “${id}”, so the reference to it shows “??”.` });
      if (kind === "duplicate-label") out.push({ kind: "reference", message: `The label “${id}” is used more than once. References go to the first ${what} that has it.` });
      continue;
    }
    const m = raw.match(/^\[WARNING\]\s*([\s\S]*)/);
    if (!m) continue;
    const text = m[1].trim();
    let hit: RegExpMatchArray | null;
    if ((hit = text.match(/citation (\S+) not found/i))) {
      out.push({ kind: "citation", message: `No reference has the key “${hit[1]}”, so its citation shows “${hit[1]}?”. Add it in the Sources tab, or remove the citation.` });
    } else if ((hit = text.match(/Could not convert TeX math\s*([\s\S]*?),\s*rendering as TeX(?::([\s\S]*))?/))) {
      const why = hit[2]?.match(/unexpected (.+)/)?.[1];
      out.push({ kind: "math", message: "An equation couldn't be converted, so its TeX source is shown instead.", detail: hit[1].replace(/\s+/g, " ").trim() + (why ? ` (unexpected ${why})` : "") });
    } else if ((hit = text.match(/Could not (?:fetch|find|determine image size|convert image)[^']*?(?:resource |image )?'?([^':\n]*)/i))) {
      out.push({ kind: "image", message: "An image couldn't be included.", detail: text.slice(0, 300) });
    } else if (/Missing character/.test(text)) {
      out.push({ kind: "other", message: "The PDF's font doesn't have some of the characters used.", detail: text.slice(0, 300) });
    } else if (/^(This document format requires a nonempty|Deprecated|Could not deduce format)/.test(text)) {
      // About how Pandoc was called, not about the document.
    } else if (text) {
      out.push({ kind: "other", message: text.split("\n")[0].slice(0, 300), detail: text.includes("\n") ? text.slice(0, 600) : undefined });
    }
  }
  return tidyWarnings(out);
}

export function tidyWarnings(warnings: ExportWarning[]): ExportWarning[] {
  const seen = new Set<string>();
  return warnings.filter((w) => {
    const key = `${w.message}\n${w.detail ?? ""}`;
    return !seen.has(key) && seen.add(key);
  });
}
