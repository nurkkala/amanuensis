// Finding a passage again in a document that may have changed since it was marked.
import type { Node as PMNode } from "@tiptap/pm/model";

/** The document as one string, with the position each character came from. */
export interface FlatText {
  text: string;
  pos: number[];
}

/** Same conventions as the annotations' own text: "\n" between blocks, U+FFFC for anything that isn't text. */
export function flatten(doc: PMNode): FlatText {
  let text = "";
  const pos: number[] = [];
  let first = true;
  doc.descendants((node, at) => {
    if (node.isBlock && (node.isLeaf || node.isTextblock)) {
      if (!first) {
        text += "\n";
        pos.push(at);
      }
      first = false;
    }
    if (node.isText) {
      const t = node.text ?? "";
      for (let i = 0; i < t.length; i++) pos.push(at + i);
      text += t;
    } else if (node.isLeaf) {
      text += "\uFFFC";
      pos.push(at);
    }
    return true;
  });
  return { text, pos };
}

export interface Anchor {
  from: number;
  to: number;
  text: string;
  /** The text on either side, to tell identical passages apart. */
  before: string;
  after: string;
}

export const CONTEXT = 60;

/** The first character at or after a document position. */
function indexAt(flat: FlatText, at: number) {
  let lo = 0;
  let hi = flat.pos.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (flat.pos[mid] < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Describe a range so it can be found again; null if it holds no text. */
export function anchorFor(flat: FlatText, from: number, to: number): Anchor | null {
  const i = indexAt(flat, from);
  const j = indexAt(flat, to);
  if (j <= i) return null;
  return { from, to, text: flat.text.slice(i, j), before: flat.text.slice(Math.max(0, i - CONTEXT), i), after: flat.text.slice(j, j + CONTEXT) };
}

function commonEnd(a: string, b: string) {
  let n = 0;
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++;
  return n;
}
function commonStart(a: string, b: string) {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n;
}

/** Enough shared context to believe a passage is the one that was marked. */
const ENOUGH = 8;
/** Passages at least this long are distinctive on their own. */
const DISTINCT = 24;

/**
 * Where the passage is now, or null if it's gone or can't be told from another just like
 * it. With `unchanged` (the document is exactly as it was) the old position is right.
 */
export function reanchor(flat: FlatText, a: Anchor, unchanged = false): { from: number; to: number } | null {
  if (!a.text) return null;
  const range = (i: number) => ({ from: flat.pos[i], to: flat.pos[i + a.text.length - 1] + 1 });
  if (unchanged) {
    const i = indexAt(flat, a.from);
    if (flat.pos[i] === a.from && flat.text.startsWith(a.text, i)) return range(i);
  }
  let best = -1;
  let score = -1;
  let tie = false;
  let count = 0;
  for (let i = flat.text.indexOf(a.text); i >= 0; i = flat.text.indexOf(a.text, i + 1)) {
    count++;
    const s = commonEnd(a.before, flat.text.slice(Math.max(0, i - CONTEXT), i)) + commonStart(a.after, flat.text.slice(i + a.text.length, i + a.text.length + CONTEXT));
    if (s > score) [best, score, tie] = [i, s, false];
    else if (s === score) tie = true;
  }
  if (best < 0 || tie) return null;
  const wanted = Math.min(ENOUGH, a.before.length + a.after.length);
  if (score < wanted && !(count === 1 && a.text.length >= DISTINCT)) return null;
  return range(best);
}

/** Where a cursor position went, judged by the text around it; null if that text is gone. */
export function relocate(old: FlatText, at: number, now: FlatText): number | null {
  const i = indexAt(old, at);
  for (const [b, a] of [[20, 20], [30, 0], [0, 30]]) {
    const before = old.text.slice(Math.max(0, i - b), i);
    const around = before + old.text.slice(i, i + a);
    if (around.trim().length < 8) continue;
    const j = now.text.indexOf(around);
    if (j < 0 || now.text.indexOf(around, j + 1) >= 0) continue;
    const k = j + before.length;
    return k < now.pos.length ? now.pos[k] : now.pos[k - 1] + 1;
  }
  return null;
}
