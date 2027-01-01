// What a rewrite did to the text: what it dropped, what it made up, and whether it's worth comparing.
import { diffWords } from "./diff";
import { parseCitation } from "./pandoc";

export interface Detail {
  kind: "citation" | "reference" | "link" | "label" | "footnote" | "image" | "equation";
  /** As written in the Markdown. */
  source: string;
}

const PATTERNS: [Detail["kind"], RegExp][] = [
  ["image", /!\[[^\]\n]*\]\(([^)\s]+)[^)\n]*\)/g],
  ["link", /(?<!!)\[[^\]\n]+\]\(([^)\s]+)[^)\n]*\)/g],
  ["link", /<(https?:\/\/[^>\s]+)>/g],
  ["footnote", /\[\^([^\]\s]+)\](?!:)/g],
  ["label", /\{[^{}\n]*#([^\s{}]+)[^{}\n]*\}/g],
  ["equation", /\$\$([\s\S]+?)\$\$/g],
  ["equation", /(?<![\\$\w])\$(?!\s)([^$\n]+?)(?<!\s)\$(?![\d$])/g],
];
const CROSS_REF = /^(fig|tbl|eq|sec|lst):/;

/** Everything in a passage that points somewhere or can't be retyped from memory, by what it points at. */
export function details(markdown: string): Map<string, Detail> {
  const out = new Map<string, Detail>();
  // Code is left out: `$HOME` isn't an equation.
  const text = markdown.replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, (m) => m.split("\n")[0]).replace(/`[^`\n]+`/g, "``");
  for (const [kind, re] of PATTERNS) for (const m of text.matchAll(re)) out.set(`${kind}:${m[1].replace(/\s+/g, "")}`, { kind, source: m[0] });
  const cites = [...text.matchAll(/\[[^\][]*@[^\][]*\]/g)].flatMap((m) => parseCitation(m[0])?.items.map((i) => i.key) ?? []);
  const bare = [...text.replace(/\[[^\][]*\]/g, " ").matchAll(/(?<![\w@.])@([A-Za-z0-9_][\w:.#$%&+?<>~/-]*[\w])/g)].map((m) => m[1]);
  for (const key of [...cites, ...bare]) out.set(`cite:${key}`, { kind: CROSS_REF.test(key) ? "reference" : "citation", source: `[@${key}]` });
  return out;
}

/** What the original had that the rewrite no longer does. */
export function dropped(before: string, after: string): Detail[] {
  const now = details(after);
  return [...details(before)].filter(([k]) => !now.has(k)).map(([, d]) => d);
}

/** Citations the rewrite added that aren't in the document's references. */
export function unknownCitations(before: string, after: string, known: string[]): string[] {
  const had = details(before);
  return [...details(after)].filter(([k, d]) => d.kind === "citation" && !had.has(k) && !known.includes(k.slice(5))).map(([, d]) => d.source);
}

/** Whether marking up the differences helps. A sentence turned into a table is easier to read as it is. */
export function comparable(before: string, after: string): boolean {
  if (/^\|.*\|\s*$/m.test(after) !== /^\|.*\|\s*$/m.test(before)) return false;
  const runs = diffWords(before, after);
  const same = runs.filter((r) => r.op === "same").reduce((n, r) => n + r.text.trim().length, 0);
  return same / Math.max(1, Math.min(before.length, after.length)) > 0.3;
}

const DETAIL_NAME: Record<Detail["kind"], string> = { citation: "citation", reference: "reference", link: "link", label: "label", footnote: "footnote", image: "image", equation: "equation" };

/** "link [docs](http://a.b), citation [@key]", shortened. */
export const listLost = (lost: Detail[]) => lost.map((d) => `${DETAIL_NAME[d.kind]} ${d.source.length > 60 ? `${d.source.slice(0, 57)}…` : d.source}`).join(", ");
