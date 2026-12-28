// The line that opens a code block: `python`, or `{.python #lst:mean caption="…"}`.
import { figureLanguage } from "../../shared/figures";
import { formatAttrs, isAttrs, parseAttrs, type PandocAttrs } from "./pandoc";

/** Null when the line is in a form that can't be rewritten without losing something. */
export function readInfo(info: string | null | undefined, language: string | null | undefined): PandocAttrs | null {
  const text = (info ?? language ?? "").trim();
  if (!text) return { id: "", classes: [], kv: [] };
  const m = /^([^\s{}]*)\s*(\{[\s\S]*\})?$/.exec(text);
  if (!m || (m[2] && !isAttrs(m[2]))) return null;
  const attrs = parseAttrs(m[2]);
  return m[1] ? { ...attrs, classes: [m[1], ...attrs.classes] } : attrs;
}

/** The shortest form: a plain language name when there's nothing else to say. */
export function writeInfo(a: PandocAttrs): string | null {
  if (!a.id && !a.kv.length && a.classes.length <= 1) return a.classes[0] ?? null;
  return formatAttrs({
    ...a,
    // A backtick or a line break would end the line early.
    kv: a.kv.map(([k, v]) => [k, v.replace(/`/g, "'").replace(/\s+/g, " ").trim()]),
  });
}

export const getKv = (a: PandocAttrs, key: string) => a.kv.find(([k]) => k === key)?.[1] ?? "";

/** With one attribute set, or removed when the value is empty. */
export function withKv(a: PandocAttrs, key: string, value: string): PandocAttrs {
  const has = a.kv.some(([k]) => k === key);
  const kv = value ? (has ? a.kv.map(([k, v]): [string, string] => [k, k === key ? value : v]) : [...a.kv, [key, value] as [string, string]]) : a.kv.filter(([k]) => k !== key);
  return { ...a, kv };
}

/** A drawn figure to put in the document: a figure when it has a caption. */
export function figureFence(language: string, source: string, caption = "", id = ""): string {
  return `\`\`\`${writeInfo({ id, classes: [language], kv: caption ? [["caption", caption]] : [] })}\n${source.trim()}\n\`\`\``;
}

/** Markdown that is nothing but a drawn figure's code block, taken apart. */
export function figureIn(markdown: string): { language: string; source: string; caption: string } | null {
  const m = /^```([^\n]*)\n([\s\S]*?)\n```$/.exec(markdown.trim());
  const info = m && readInfo(m[1], null);
  const language = info && figureLanguage(info.classes);
  return m && info && language && !m[2].includes("```") ? { language, source: m[2], caption: getKv(info, "caption") } : null;
}
