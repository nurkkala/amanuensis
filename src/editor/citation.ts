import { Node, mergeAttributes } from "@tiptap/core";
import { emptyIndex, lookup, renderRefs, targetName, type CrossRefIndex } from "../lib/crossref";
import { formatCitation, isCrossRef, parseCitation, type CiteItem } from "../lib/pandoc";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin } from "@tiptap/pm/state";
import { isLabel } from "./crossrefs";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    citation: {
      insertCitation: (key: string, pos?: number) => ReturnType;
    };
  }
}

/** Callback the app fills in to edit a citation's source (opens a small dialog). */
export const citationHandlers = {
  edit: (_pos: number, _source: string) => {},
  /** Go to what a cross-reference points at. False if it can't, and the click should edit it. */
  jump: (_source: string): boolean => false,
};

/** A citation as written in Markdown. */
export const citationSource = (attrs: Record<string, unknown> | undefined) => String(attrs?.source || `[@${attrs?.key ?? ""}]`);

/** A citation node for some source, or null if that isn't one citation. */
export function citationNode(source: string) {
  const parts = parseCitation(source);
  if (!parts) return null;
  const key = parts.items[0].key;
  // The plain form needs no source of its own.
  return { type: "citation", attrs: { key, source: source === `[@${key}]` ? null : source } };
}

/**
 * An inline citation in any of Pandoc's forms: `[@key]`, `[see @a, p. 4; -@b]`, `@key`.
 * `source` holds the citation as written (null for a plain `[@key]`) and `key` its first
 * key; use parseCitation(citationSource(attrs)) for the parts. It renders as a numbered
 * chip; numbers follow the order of first appearance (see numberCitations).
 */
export const Citation = Node.create({
  name: "citation",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addAttributes() {
    return {
      key: {
        default: "",
        parseHTML: (el) => el.getAttribute("data-key"),
        renderHTML: (attrs) => ({ "data-key": attrs.key }),
      },
      source: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-source"),
        renderHTML: (attrs) => (attrs.source ? { "data-source": attrs.source } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-cite]" }];
  },

  renderHTML({ HTMLAttributes, node }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-cite": "", class: "cite" }), citationSource(node.attrs)];
  },

  renderText: ({ node }) => citationSource(node.attrs),

  addNodeView() {
    return ({ node, getPos }) => {
      const dom = document.createElement("span");
      dom.className = "cite";
      dom.dataset.cite = "";
      dom.dataset.key = node.attrs.key;
      dom.dataset.source = citationSource(node.attrs);
      dom.contentEditable = "false";
      dom.textContent = "[?]";
      dom.addEventListener("click", (e) => {
        if (!e.altKey && citationHandlers.jump(citationSource(node.attrs))) return;
        const pos = getPos();
        if (pos !== undefined) citationHandlers.edit(pos, citationSource(node.attrs));
      });
      return { dom };
    };
  },

  addCommands() {
    return {
      insertCitation:
        (key, pos) =>
        ({ commands, tr }) =>
          commands.insertContentAt(pos ?? tr.selection.to, { type: this.name, attrs: { key } }),
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        // Citations that end up side by side become one, `[@a; @b]`: added, pasted, or left so by a deletion.
        appendTransaction: (trs, old, state) => {
          if (!trs.some((t) => t.docChanged) || trs.some((t) => t.getMeta("history$") || t.getMeta("addToHistory") === false)) return null;
          const start = state.doc.content.findDiffStart(old.doc.content);
          const end = state.doc.content.findDiffEnd(old.doc.content)?.a;
          if (start === null || end === undefined) return null;
          const runs = neighbors(state.doc, Math.min(start, end) - 1, Math.max(start, end) + 1);
          if (!runs.length) return null;
          const { tr } = state;
          for (const r of runs.reverse()) tr.replaceWith(r.from, r.to, state.schema.nodeFromJSON(citationNode(formatCitation({ items: r.items, textual: false }))));
          return tr;
        },
      }),
    ];
  },

  // Parsing is in markdown/lexer.ts, with the rest of Pandoc's inline syntax.
  renderMarkdown: (node) => citationSource(node.attrs),
});

/** Runs of two or more bracketed citations with nothing but spaces between them, in the blocks a range touches. */
function neighbors(doc: PMNode, from: number, to: number) {
  const out: { from: number; to: number; items: CiteItem[] }[] = [];
  doc.nodesBetween(Math.max(0, from), Math.min(doc.content.size, to), (block, pos) => {
    if (!block.isTextblock) return true;
    let run: { from: number; to: number; items: CiteItem[]; n: number } | null = null;
    const finish = () => {
      if (run && run.n > 1) out.push(run);
      run = null;
    };
    block.forEach((node, offset) => {
      if (node.isText && !node.text!.trim()) return;
      const parts = node.type.name === "citation" ? parseCitation(citationSource(node.attrs)) : null;
      // A name in the sentence (`@key`) and "Figure 1" are words of the text, so they stay on their own.
      if (!parts || parts.textual || parts.items.some((i) => isCrossRef(i.key))) return finish();
      const at = pos + 1 + offset;
      run ??= { from: at, to: at, items: [], n: 0 };
      run.to = at + node.nodeSize;
      run.n++;
      for (const i of parts.items) if (!run.items.some((x) => x.key === i.key && x.prefix === i.prefix && x.suffix === i.suffix)) run.items.push(i);
    });
    finish();
    return false;
  });
  return out;
}

/** Give every citation chip its number and tooltip. Call after each document change. */
export function numberCitations(root: HTMLElement, references: { id: string; title: string; URL: string }[], index: CrossRefIndex = emptyIndex()) {
  const order = new Map<string, number>();
  const byId = new Map(references.map(r => [r.id, r]));
  root.querySelectorAll<HTMLElement>("span.cite[data-key]").forEach((el) => {
    const parts = parseCitation(el.dataset.source ?? `[@${el.dataset.key}]`);
    if (!parts) return;
    const tips: string[] = [];
    let missing = false;
    // Figures, tables and so on, worded as exports word them; literature cited with them follows.
    const refs = parts.items.filter((i) => isLabel(i.key, index, references));
    const cited = parts.items.filter((i) => !refs.includes(i));
    const said = refs.length ? renderRefs(refs, index) : null;
    for (const { key } of refs) {
      const target = lookup(index, key);
      tips.push(target ? `${targetName(target)}${target.title && target.kind !== "eq" ? `: ${target.title}` : ""}\nClick to go there, ⌥-click to edit` : `Nothing has the label ${key}`);
    }
    const labels = cited.map((item) => {
      const known = byId.has(item.key);
      // An unknown `@name` in a sentence may be a handle or a numbered example: no number.
      if (parts.textual && !known) {
        tips.push(`No reference called “${item.key}”`);
        return { label: "", item };
      }
      if (!order.has(item.key)) order.set(item.key, order.size + 1);
      const ref = byId.get(item.key);
      if (!ref) missing = true;
      tips.push(ref ? `${ref.title}${ref.URL ? `\n${ref.URL}` : ""}` : `Unknown reference “${item.key}”`);
      return { label: String(order.get(item.key)), item };
    });
    const xref = said?.text ?? "";
    if (!labels.length) el.textContent = xref;
    else if (parts.textual) {
      const { label, item } = labels[0];
      const detail = [label, item.suffix].filter(Boolean).join(", ");
      el.textContent = `@${item.key}${detail ? ` [${detail}]` : ""}`;
    } else if (cited.every((i) => !i.prefix && !i.suffix)) {
      el.textContent = `${xref && `${xref} `}[${labels.map((l) => l.label).sort((a, b) => Number(a) - Number(b)).join(", ")}]`;
    } else el.textContent = `${xref && `${xref} `}[${labels.map(({ label, item }) => `${item.prefix ? `${item.prefix} ` : ""}${label}${item.suffix}`).join("; ")}]`;
    el.title = tips.join("\n\n");
    el.classList.toggle("cite-textual", parts.textual);
    el.classList.toggle("cite-xref", !!said);
    el.classList.toggle("cite-missing", missing || !!said?.missing.length);
  });
  return order;
}
