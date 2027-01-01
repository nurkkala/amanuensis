import type { Node as PMNode } from "@tiptap/pm/model";
import { atomSource } from "./markdown/serialize";

/**
 * The text of a block as Amanuensis sees it (inline math, citations, notes
 * and images as their Markdown source), with a map from each character back to its document position, so a
 * quote the model returns can be located precisely.
 */
export interface BlockText {
  pos: number; // position before the block
  end: number; // position after the block
  type: string;
  text: string;
  map: number[];
}

const SKIP = new Set(["codeBlock", "blockMath", "horizontalRule", "image", "table", "rawBlock", "sectionNote"]);

export function blockText(node: PMNode, pos: number): BlockText {
  let text = "";
  const map: number[] = [];
  let firstTextblock = true;
  node.descendants((child, childPos) => {
    const abs = pos + 1 + childPos;
    if (child.isTextblock) {
      if (!firstTextblock) {
        text += "\n";
        map.push(abs);
      }
      firstTextblock = false;
      return true;
    }
    if (child.isText) {
      const t = child.text ?? "";
      for (let i = 0; i < t.length; i++) map.push(abs + i);
      text += t;
      return false;
    }
    if (child.isInline) {
      let rep = "";
      if (child.type.name === "hardBreak") rep = "\n";
      else rep = atomSource(child.type.name, child.attrs) ?? "\uFFFC";
      for (let i = 0; i < rep.length; i++) map.push(abs);
      text += rep;
      return false;
    }
    return true;
  });
  return { pos, end: pos + node.nodeSize, type: node.type.name, text, map };
}

/** Top-level blocks worth reviewing. */
export function reviewableBlocks(doc: PMNode): BlockText[] {
  const out: BlockText[] = [];
  doc.forEach((node, offset) => {
    if (SKIP.has(node.type.name)) return;
    const bt = blockText(node, offset);
    if (bt.text.trim()) out.push(bt);
  });
  return out;
}

/** Every top-level block with text, code and tables included (for finding quotes). */
export function allBlocks(doc: PMNode): BlockText[] {
  const out: BlockText[] = [];
  doc.forEach((node, offset) => {
    const bt = blockText(node, offset);
    if (bt.text.trim()) out.push(bt);
  });
  return out;
}

const span = (bt: BlockText, at: number, length: number) => ({ from: bt.map[at], to: bt.map[at + length - 1] + 1 });

/** Where `quote` first occurs in the block, to show it. To change it, ask `anchor`. */
export function locate(bt: BlockText, quote: string): { from: number; to: number } | null {
  const at = quote ? bt.text.indexOf(quote) : -1;
  return at < 0 ? null : span(bt, at, quote.length);
}

export interface Anchored {
  /**
   * `found`: exactly these words. `ambiguous`: they occur more than once, somewhere in this range.
   * `splits`: they are part of a formula, citation or the like, and the range is all of it.
   */
  kind: "found" | "ambiguous" | "splits";
  from: number;
  to: number;
}

const inWord = (a: string | undefined, b: string | undefined) => !!a && !!b && /[\p{L}\p{N}]/u.test(a) && /[\p{L}\p{N}]/u.test(b);

/** The place a quote stands for, and whether it can be replaced there. Null if it isn't in the block. */
export function anchor(bt: BlockText, quote: string): Anchored | null {
  const { text, map } = bt;
  const all: number[] = [];
  for (let at = quote ? text.indexOf(quote) : -1; at >= 0; at = text.indexOf(quote, at + 1)) all.push(at);
  if (!all.length) return null;
  // "use" means the word, when there is one, and not the end of "because".
  const words = all.filter((at) => !inWord(text[at - 1], text[at]) && !inWord(text[at + quote.length - 1], text[at + quote.length]));
  const places = words.length ? words : all;
  const at = places[0];
  const end = places.at(-1)! + quote.length;
  const range = { from: map[at], to: map[end - 1] + 1 };
  if (places.length > 1) return { kind: "ambiguous", ...range };
  // All the characters of a formula's source share its position.
  return { kind: map[at - 1] === map[at] || map[end - 1] === map[end] ? "splits" : "found", ...range };
}

/** Plain text of the blocks just before `pos`, for context. */
const leafText = (node: PMNode) =>
  node.type.name === "hardBreak" ? "\n" : (atomSource(node.type.name, node.attrs) ?? "");

/**
 * The text around a range, including the rest of the paragraph the range sits in,
 * which textBefore/textAfter (whole blocks only) leave out.
 */
export function surroundings(doc: PMNode, from: number, to: number, maxBefore = 3000, maxAfter = 800) {
  const $from = doc.resolve(from);
  const $to = doc.resolve(to);
  const startBlock = $from.depth > 0 ? $from.start(1) : from;
  const endBlock = $to.depth > 0 ? $to.end(1) : to;
  const inBefore = doc.textBetween(startBlock, from, "\n\n", leafText);
  const inAfter = doc.textBetween(to, endBlock, "\n\n", leafText);
  const outBefore = textBefore(doc, from, maxBefore);
  const outAfter = textAfter(doc, to, maxAfter);
  return {
    before: [outBefore, inBefore].filter(Boolean).join("\n\n").slice(-maxBefore),
    after: [inAfter, outAfter].filter(Boolean).join("\n\n").slice(0, maxAfter),
    /** Just the words on either side within the same paragraph (for overlap trimming). */
    inBefore,
    inAfter,
  };
}

/**
 * Models rewriting part of a sentence sometimes repeat the words just outside the
 * selection ("…at your elbow." when "elbow." already follows). Remove such overlaps.
 */
export function trimOverlap(text: string, inBefore: string, inAfter: string): string {
  let t = text;
  const isWord = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
  const a = inAfter.replace(/^\s+/, "").slice(0, 200);
  for (let k = Math.min(t.length - 1, a.length); k >= 3; k--) {
    const piece = a.slice(0, k);
    if (!/\p{L}/u.test(piece) || isWord(a[k])) continue;
    if (t.endsWith(piece) && !isWord(t[t.length - k - 1])) {
      t = t.slice(0, t.length - k).replace(/\s+$/, "");
      break;
    }
  }
  const b = inBefore.replace(/\s+$/, "").slice(-200);
  for (let k = Math.min(t.length - 1, b.length); k >= 4; k--) {
    const piece = b.slice(b.length - k);
    if (!/\p{L}/u.test(piece) || isWord(b[b.length - k - 1])) continue;
    if (t.startsWith(piece) && !isWord(t[k])) {
      t = t.slice(k).replace(/^\s+/, "");
      break;
    }
  }
  return t || text;
}

/** Models rewriting whole blocks sometimes go on into the ones that follow. Take off blocks at the end that already come next. */
export function trimNext(text: string, after: string): string {
  // The two are written differently: one as Markdown, the other as plain text.
  const plain = (s: string) => s.replace(/\s*\{[^{}]*\}\s*$/, "").replace(/^\s*(#{1,6}|[-*+]|\d+\.)\s+/gm, "").replace(/[*_`\\]/g, "").replace(/\s+/g, " ").trim();
  const split = (s: string) => s.trim().split(/\n\s*\n/);
  const mine = split(text);
  const next = split(after).map(plain);
  for (let k = Math.min(mine.length - 1, next.length); k > 0; k--) {
    if (mine.slice(-k).every((b, i) => plain(b) && plain(b) === next[i])) return mine.slice(0, -k).join("\n\n").trimEnd();
  }
  return text;
}

export function textBefore(doc: PMNode, pos: number, maxChars = 1500): string {
  const parts: string[] = [];
  let total = 0;
  const blocks: string[] = [];
  doc.forEach((node, offset) => {
    if (offset + node.nodeSize <= pos) blocks.push(node.textContent);
  });
  for (let i = blocks.length - 1; i >= 0 && total < maxChars; i--) {
    parts.unshift(blocks[i]);
    total += blocks[i].length;
  }
  const joined = parts.join("\n\n");
  return joined.length > maxChars ? joined.slice(-maxChars) : joined;
}

export function textAfter(doc: PMNode, pos: number, maxChars = 800): string {
  const blocks: string[] = [];
  doc.forEach((node, offset) => {
    if (offset >= pos) blocks.push(node.textContent);
  });
  return blocks.join("\n\n").slice(0, maxChars);
}
