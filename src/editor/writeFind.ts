import { Extension } from "@tiptap/core";
import type { Node } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export type FindOptions = { query: string; sensitive: boolean; whole: boolean; headings: boolean };
export type Match = { from: number; to: number; code?: number };

export function findMatches(doc: Node, { query, sensitive, whole, headings }: FindOptions) {
  const matches: Match[] = [];
  if (!query.trim()) return matches;
  const word = "[\\p{L}\\p{N}\\p{M}_]";
  const literal = query
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    .replace(/['’]/g, "['’]")
    .replace(/\s+/g, "\\s+");
  const pattern = new RegExp(
    whole ? "(?<!" + word + ")" + literal + "(?!" + word + ")" : literal,
    sensitive ? "gu" : "giu",
  );
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return;
    if (headings && node.type.name !== "heading") return false;
    // Inline marks take no positions. Reserve one character for each atom,
    // so a match never bridges a citation or picks up hidden attributes.
    const text = node.textBetween(0, node.content.size, "", (n) => (n.type.name === "hardBreak" ? "\n" : "\0"));
    for (const m of text.matchAll(pattern)) {
      const from = pos + 1 + m.index;
      matches.push({ from, to: from + m[0].length, code: node.type.name === "codeBlock" ? pos : undefined });
    }
    return false;
  });
  return matches;
}

export const findKey = new PluginKey<DecorationSet>("write-find");
export const findClass = (active: boolean) => (active ? "write-hit write-current" : "write-hit");
export const WriteHighlights = Extension.create({
  name: "writeHighlights",
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      key: findKey,
      state: {
        init: () => DecorationSet.empty,
        apply(tr, previous) {
          const data = tr.getMeta(findKey) as { matches: Match[]; at: number } | undefined;
          if (!data) return tr.docChanged ? DecorationSet.empty : previous;
          const marks = data.matches.flatMap(({ from, to, code }, i) =>
            code === undefined ? [Decoration.inline(from, to, { class: findClass(i === data.at) })] : [],
          );
          return DecorationSet.create(tr.doc, marks);
        },
      },
      props: { decorations: (state) => findKey.getState(state) },
    }),
  ],
});
