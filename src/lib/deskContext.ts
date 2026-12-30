import type { ChatMessage } from "./app";
import type { Step } from "./course";
import { hash } from "./store";
import type { Node } from "@tiptap/pm/model";
import type { Range } from "./workspace";
import { diffWords } from "./diff";
import { acceptedChange, type Accepted } from "./settled";

export function stamp(doc: Node, blocks: Range[]) {
  if (
    !blocks.length ||
    blocks.some((b, i) => b.from < 0 || b.from >= b.to || b.to > doc.content.size || (i && blocks[i - 1].to > b.from))
  )
    return "";
  return hash(JSON.stringify(blocks.map((b) => doc.slice(b.from, b.to).toJSON())));
}
export function savedPassage(doc: Node, m?: ChatMessage) {
  const target = m?.target;
  return target?.stamp && stamp(doc, target.blocks) === target.stamp ? target : undefined;
}

// Only collect short substitutions. A long rewrite is not a style preference.
export function wordingChoices(before: string, after: string): Accepted[] {
  if (!before || before.length > 6000) return [];
  const runs = diffWords(before, after);
  let at = 0;
  const decisions: Accepted[] = [];
  for (const [i, run] of runs.entries()) {
    const next = runs[i + 1];
    if (
      run.op === "del" &&
      next?.op === "add" &&
      [run.text, next.text].every((s) => /^[\p{L}][\p{L} ’'-]{0,48}$/u.test(s))
    ) {
      const change = acceptedChange(
        before,
        before.slice(0, at) + next.text + before.slice(at + run.text.length),
        at,
        run.text,
      );
      if (change) decisions.push(change);
    }
    if (run.op !== "add") at += run.text.length;
  }
  return decisions;
}

export function localConcern(steps: Step[], here?: Step) {
  if (!here) return;
  const index = steps.indexOf(here);
  const previous = steps.slice(0, index);
  for (const term of here.requires) {
    if (previous.some((s) => s.defines.has(term))) continue;
    const later = steps.slice(index + 1).find((s) => s.defines.has(term));
    if (later)
      return {
        term,
        step: later,
        text: "This passage requires “" + term + "”. Its first definition comes later, in “" + later.title + "”.",
      };
  }
  for (const [term, meaning] of here.defines) {
    const other = previous.find((s) => s.defines.has(term) && s.defines.get(term) !== meaning);
    if (other)
      return {
        term,
        step: other,
        text: "“" + term + "” has a different definition in “" + other.title + "”. Do both meanings fit?",
      };
  }
  return undefined;
}
