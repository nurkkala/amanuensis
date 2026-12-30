// Sources as they are shown. A model gives one quote with each source, so it lists a page again for every
// passage it used; shown like that, one page looks like several that agree.
import { normUrl } from "../../shared/csl";
import { isLibraryUrl } from "../../shared/library";
import type { Source } from "../../shared/schemas";

export interface SourcePage extends Source {
  quotes: { text: string; stance: Source["stance"] }[];
  /** Some passages support the point and others contradict it. */
  mixed: boolean;
}

/** One entry for each page, with everything quoted from it. Passages from the author's own files stay apart: each is cited by its page. */
export function onePerPage(sources: Source[]): SourcePage[] {
  const out = new Map<string, SourcePage>();
  for (const s of sources) {
    const key = isLibraryUrl(s.url) ? `${s.url}\n${s.quote}` : normUrl(s.url);
    const page = out.get(key) ?? { ...s, quotes: [], mixed: false };
    out.set(key, page);
    page.title ||= s.title;
    const text = s.quote.trim();
    if (text && !page.quotes.some((q) => q.text === text)) page.quotes.push({ text, stance: s.stance });
    if (page.stance === "context") page.stance = s.stance;
    else if (s.stance !== "context" && s.stance !== page.stance) page.mixed = true;
  }
  return [...out.values()].map((p) => (p.mixed ? { ...p, stance: "context" } : p));
}
