import type { Editor } from "@tiptap/core";
import type { Proposal } from "./app";
import { revisionChoices } from "./diff";
import { sentences } from "./settled";
import { placeElsewhere, selectionMarkdown } from "./amanuensis";

export type Change = {
  from: number;
  to: number;
  before: string;
  after: string;
  related?: string;
  also?: Proposal["also"];
};

// Split only where original Markdown boundaries agree with editor positions.
// A list, table, fenced block or merge may need to stay together.
function primary(editor: Editor, p: Proposal): Change[] {
  const { from, to, original: before = "", text: after, also } = p;
  const whole = [{ from, to, before, after, also }];
  if (also || !before || !after || to > editor.state.doc.content.size) return whole;
  const doc = editor.state.doc;
  const pieces = revisionChoices(before, after);
  const changes: Change[] = [];
  if (doc.resolve(from).depth || doc.resolve(to).depth) return splitSentence(editor, whole[0]);
  if (!pieces.length) return whole;
  let start = from;
  for (const part of pieces) {
    let end = start;
    if (part.before) {
      const count = part.before.length;
      let length = 0;
      while (end < to && length < count) {
        const node = doc.nodeAt(end);
        if (!node) return whole;
        const next = end + node.nodeSize;
        length += selectionMarkdown(editor, end, next).length + (end > start ? 2 : 0);
        end = next;
      }
      if (end > to || selectionMarkdown(editor, start, end) !== part.before) return whole;
    }
    if (part.before !== part.after) changes.push(...splitSentence(editor, { ...part, from: start, to: end }));
    start = end;
  }
  return start === to && changes.length ? changes : whole;
}

function splitSentence(editor: Editor, c: Change) {
  const { doc } = editor.state;
  const { before, after } = c;
  if (!before || !after || /[\n*_~`[\]<>$\\]/.test(before + after)) return [c];
  const pos = doc.resolve(c.from);
  const start = pos.depth ? c.from : c.from + 1;
  const node = pos.depth ? pos.parent : pos.nodeAfter;
  if (node?.type.name !== "paragraph" || doc.textBetween(start, c.to) !== before) return [c];
  const old = sentences(before),
    next = sentences(after);
  if (old.length < 2 || old.length !== next.length) return [c];
  const edits = old.flatMap((s, i) =>
    s.text === next[i].text
      ? []
      : [
          {
            from: start + s.from,
            to: start + s.to,
            before: s.text,
            after: next[i].text,
          },
        ],
  );
  let rebuilt = before;
  for (const e of edits.slice().reverse())
    rebuilt = rebuilt.slice(0, e.from - start) + e.after + rebuilt.slice(e.to - start);
  return rebuilt === after && edits.length ? edits : [c];
}

export function revisionQueue(editor: Editor, p: Proposal) {
  const queue = primary(editor, p);
  for (const e of p.elsewhere?.edits ?? []) {
    const at = placeElsewhere(e.old, p);
    if (!at || queue.some((c) => c.from < at.to && c.to > at.from)) continue;
    queue.push({
      from: at.from,
      to: at.to,
      before: selectionMarkdown(editor, at.from, at.to),
      after: e.new,
      related: e.why,
    });
  }
  return queue;
}
