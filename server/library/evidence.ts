// Choosing library passages for a model, and checking what it says about them.
// Code does the searching, so this works with small local models; the model sees
// numbered excerpts, and its quotes are checked against the page before they are shown.
import { libraryUrl, type LibraryFile, type LibraryPage, type LibraryPassage } from "../../shared/library.js";
import type { Source, StreamEvent } from "../../shared/schemas.js";
import { libraryPromptText, type LibraryUse } from "../prompts/sources.js";
import { traceTool } from "../trace.js";
import { search } from "./search.js";
import { libraryIndex, libraryPages, listLibrary } from "./store.js";
import { findQuote, split } from "./text.js";

export interface Excerpt extends LibraryPassage {
  key: string;
}

export class LibraryEvidence {
  constructor(
    private docId: string,
    readonly excerpts: Excerpt[],
  ) {}

  /**
   * Settle the sources a model returned: those pointing at an excerpt become links to the
   * file and page, first in the list, keeping a quote only if the page really says it.
   * The rest go through `web`.
   */
  ground(sources: Source[], web: (rest: Source[]) => Source[] = (s) => s): Source[] {
    const mine: Source[] = [];
    const rest: Source[] = [];
    for (const s of sources) {
      const n = s.url.match(/^\s*\[?(?:library:\s*)?L(\d+)\]?\s*$/i)?.[1];
      if (!n) {
        if (!/^\s*\[?library:/i.test(s.url)) rest.push(s);
        continue;
      }
      const ex = this.excerpts[Number(n) - 1];
      if (!ex) continue;
      const found = s.quote ? this.locate(ex, s.quote) : null;
      mine.push({ title: ex.title, url: libraryUrl({ fileId: ex.fileId, n: found?.n ?? ex.n, where: found?.where ?? ex.where }), quote: found?.quote ?? "", stance: s.stance });
    }
    const seen = new Set<string>();
    return [...mine.filter((s) => !seen.has(s.url + s.quote) && seen.add(s.url + s.quote)), ...web(rest)];
  }

  locate(ex: Pick<Excerpt, "fileId" | "n">, quote: string) {
    return locateInPages(libraryPages(this.docId, ex.fileId), quote, ex.n);
  }

  /** The excerpts a text cites as [@key] or [@key, p. 12]. */
  cited(text: string): { excerpt: Excerpt; before: string }[] {
    const out: { excerpt: Excerpt; before: string }[] = [];
    for (const m of text.matchAll(/\[(?:see )?@([\w:./-]*\w)(?:,\s*([^\][]{1,60}))?\]/g)) {
      const same = this.excerpts.filter((e) => e.key === m[1]);
      const excerpt = same.find((e) => e.where === m[2]?.trim()) ?? same[0];
      if (excerpt) out.push({ excerpt, before: text.slice(Math.max(0, m.index - 700), m.index) });
    }
    return out;
  }
}

/** Find a quote in a file: on the expected page, then any page, then across a page break. */
export function locateInPages(pages: LibraryPage[], quote: string, expected = 0): { n: number; where: string; quote: string } | null {
  const order = [...pages].sort((a, b) => Math.abs(a.n - expected) - Math.abs(b.n - expected));
  for (const p of order) {
    const q = findQuote(p.text, quote);
    if (q) return { n: p.n, where: p.where, quote: q };
  }
  for (const p of order) {
    const next = pages.find((x) => x.n === p.n + 1);
    const q = next && findQuote(`${p.text}\n${next.text}`, quote);
    if (!q) continue;
    const both = [p.where, next.where].map((w) => w.match(/^p\. (.+)$/)?.[1]);
    return { n: p.n, where: both[0] && both[1] ? `pp. ${both[0]}–${both[1]}` : p.where, quote: q };
  }
  return null;
}

const NONE = (docId = "") => new LibraryEvidence(docId, []);

/**
 * The passages of a document's library that bear on `query`, at most `budget` characters.
 * With `fileId`, only from that file, and always something, since the author asked about it.
 */
export async function libraryEvidence(docId: string | undefined, query: string, budget = 8000, fileId = ""): Promise<LibraryEvidence> {
  if (!docId) return NONE();
  let files: LibraryFile[];
  try {
    files = listLibrary(docId).filter((f) => f.status === "ready" && (!fileId || f.id === fileId));
  } catch {
    return NONE(docId);
  }
  if (!files.length) return NONE(docId);
  const label = fileId ? `Look in “${files[0].title}”` : "Search the library";
  return traceTool({ destination: "Local code", kind: "search", step: label, command: `library search ${JSON.stringify(query.slice(0, 200))}` }, async (t) => {
    const index = libraryIndex(docId);
    let found: LibraryPassage[] = search(index, query, 200, !fileId).filter((h) => !fileId || h.fileId === fileId);
    if (fileId) found = [...found.slice(0, 8), ...tour(libraryPages(docId, fileId), files[0], budget)];
    const picked: Excerpt[] = [];
    let used = 0;
    for (const p of found) {
      if (picked.some((x) => x.fileId === p.fileId && x.n === p.n && x.text === p.text)) continue;
      if (used + p.text.length > budget) {
        if (budget - used < 300) break;
        continue;
      }
      used += p.text.length;
      const file = files.find((f) => f.id === p.fileId)!;
      picked.push({ fileId: p.fileId, title: p.title, n: p.n, where: p.where, text: p.text, key: file.referenceId || file.citeKey });
    }
    t.set({ result: picked, raw: picked.map((p, i) => `L${i + 1}. ${p.title}, ${p.where}\n${p.text}`).join("\n\n") || "(nothing relevant)" });
    return new LibraryEvidence(docId, picked);
  });
}

/** Passages spread evenly through a file, opening first, for questions about it as a whole. */
function tour(pages: LibraryPage[], file: LibraryFile, budget: number): LibraryPassage[] {
  const all = pages.flatMap((p) => split(p.text, 1100).map((c) => ({ fileId: file.id, title: file.title, n: p.n, where: p.where, text: c.text })));
  const room = Math.max(2, Math.floor(budget / 1000));
  if (all.length <= room) return all;
  return Array.from({ length: room }, (_, i) => all[Math.floor((i * all.length) / room)]);
}

/** The excerpts as a prompt section, followed by any web evidence. */
export function libraryPrompt(lib: LibraryEvidence, use: LibraryUse, webEvidence = ""): string {
  return [libraryPromptText(lib.excerpts, use), webEvidence].filter(Boolean).join("\n\n");
}

/**
 * Pass a chat reply through; then list the library pages it cited, and say so if words it
 * put in quotation marks beside a library citation aren't in that source.
 */
export async function* checkLibraryCitations(lib: LibraryEvidence, reply: AsyncIterable<StreamEvent>): AsyncIterable<StreamEvent> {
  let text = "";
  for await (const e of reply) {
    if (e.type === "text") text += e.text;
    yield e;
  }
  const wrong: string[] = [];
  const listed: Source[] = [];
  for (const { excerpt, before } of lib.cited(text)) {
    const quote = before.match(/["“]([^"“”]{12,600})["”][^"“”\n]{0,60}$/)?.[1].replace(/\n>\s?/g, " ");
    const found = quote ? lib.locate(excerpt, quote) : null;
    if (quote && !found) wrong.push(quote);
    const url = libraryUrl({ fileId: excerpt.fileId, n: found?.n ?? excerpt.n, where: found?.where ?? excerpt.where });
    const source: Source = { title: excerpt.title, url, quote: found?.quote ?? "", stance: "context" };
    if (!listed.some((s) => s.url === url && s.quote === source.quote)) listed.push(source);
  }
  // A page listed with its words needn't be listed again without them.
  for (const s of listed) if (s.quote || !listed.some((o) => o.url === s.url && o.quote)) yield { type: "source", source: s };
  if (wrong.length) yield { type: "text", text: `\n\n**Check before quoting:** these words aren't in the source exactly as given, so treat them as a paraphrase.\n${[...new Set(wrong)].map((q) => `- “${q.replace(/\s+/g, " ")}”`).join("\n")}` };
}
