// A chat reply, taken apart: prose, passages to insert, and outline changes.
import { figureLanguage, type FigureLanguage } from "../../shared/figures";
import { getKv, readInfo, writeInfo } from "./codeinfo";

export interface ChatPart {
  kind: "text" | "insert" | "outline";
  text: string;
}

const OPEN = /(`{3,})[ \t]*(insert|outline)\b[^\n]*(?:\n|$)/;

/**
 * Split out ```insert blocks (text to drop into the document) and ```outline blocks
 * (structural changes to apply). A passage may hold code blocks and diagrams of its own.
 * Models often fence those with as many backticks as the passage around them, so a fence
 * that names a language opens a block inside the passage, and the next bare one closes it.
 */
export function chatParts(content: string, streaming = false): ChatPart[] {
  const parts: ChatPart[] = [];
  let rest = content;
  for (let m = OPEN.exec(rest); m; m = OPEN.exec(rest)) {
    parts.push({ kind: "text", text: rest.slice(0, m.index) });
    const after = rest.slice(m.index + m[0].length);
    const { body, end } = readBlock(after, m[1].length, streaming);
    parts.push({ kind: m[2] as "insert" | "outline", text: after.slice(0, body) });
    rest = after.slice(end);
  }
  parts.push({ kind: "text", text: rest });
  return parts.filter((p) => p.kind !== "text" || p.text.trim());
}

/** Where the block's text ends, and where the reply goes on after its closing fence. */
function readBlock(text: string, outer: number, streaming: boolean): { body: number; end: number } {
  let inner = 0; // backticks of the open block inside the passage; 0 when there is none
  let lastInnerEnd = 0;
  let at = 0;
  while (at < text.length) {
    const newline = text.indexOf("\n", at);
    const next = newline < 0 ? text.length : newline + 1;
    const line = text.slice(at, next).trimEnd();
    const fence = /^(\s*)(`{3,})([^`]*)$/.exec(line);
    const ticks = fence?.[2].length ?? 0;
    const bare = !!fence && !fence[3].trim();
    if (inner) {
      if (bare && ticks >= outer && outer > inner) return { body: at, end: next };
      if (bare && ticks >= inner) {
        inner = 0;
        lastInnerEnd = next;
      }
    } else if (bare) {
      // Shorter than the passage's own fence: a plain code block, unless the passage is never closed properly.
      if (ticks < outer && new RegExp(`^\\s*\`{${outer},}\\s*$`, "m").test(text.slice(next))) inner = ticks;
      else return { body: at, end: next };
    } else if (fence) {
      inner = ticks;
    } else {
      // A closing fence run on to the end of the last line.
      const tail = /^([^`]*(?:`[^`]+`[^`]*)*[^`])`{3,}$/.exec(line);
      if (tail) return { body: at + tail[1].length, end: next };
    }
    at = next;
  }
  // Never closed. One fence was probably meant to close both the inner block and the passage,
  // so what follows is talk that doesn't belong in the document.
  if (!streaming && !inner && lastInnerEnd) return { body: lastInnerEnd, end: lastInnerEnd };
  return { body: text.length, end: text.length };
}

export interface ChatFigure {
  /** The whole block, as it stands in the reply. */
  raw: string;
  language: FigureLanguage;
  source: string;
  caption: string;
}

// Every code block is matched, so that a fence inside another block isn't taken for a figure.
const BLOCKS = /^[ \t]*(`{3,})([^`\n]*)\n([\s\S]*?)\n[ \t]*\1`*[ \t]*$/gm;

/** Some Markdown without its code blocks and diagrams. */
export const proseOf = (markdown: string) => markdown.replace(BLOCKS, "").replace(/\n{3,}/g, "\n\n").trim();

/** The diagrams and illustrations in some Markdown. Charts are left out: their numbers must come from the author's data. */
export function chatFigures(markdown: string): ChatFigure[] {
  return [...markdown.matchAll(BLOCKS)].flatMap(([raw, , line, source]) => {
    const info = readInfo(line, null);
    const language = info && figureLanguage(info.classes);
    return info && language && language !== "chart" ? [{ raw, language, source, caption: getKv(info, "caption") }] : [];
  });
}

/** The reply with one of its figures changed, or null if it no longer has that figure. */
export function replaceFigure(content: string, raw: string, now: { language: string; source: string; caption: string }, width = ""): string | null {
  if (!content.includes(raw)) return null;
  const kv = [["caption", now.caption], ["width", width]].filter(([, v]) => v) as [string, string][];
  const fence = `\`\`\`${writeInfo({ id: "", classes: [now.language], kv })}\n${now.source.trim()}\n\`\`\``;
  return content.replace(raw, () => fence);
}
