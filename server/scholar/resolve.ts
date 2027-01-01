// From whatever the author pastes (a DOI, arXiv number, PMID, ISBN or link) to a reference.
import { cleanIsbn, escapeMarkdown, escapeUrl, identify, plainText, type CslItem, type Identifier, type Paper } from "../../shared/csl";
import type { Resolved } from "../../shared/scholarship";
import { traceTool } from "../trace";
import { fetchPage, getJson, ServiceError } from "./http";
import { fromOpenLibrary, fromPage } from "./map";
import { lookupArxiv, lookupDoi, lookupPmid } from "./papers";

export async function resolveIdentifier(id: Identifier, signal?: AbortSignal): Promise<Resolved> {
  const input = id.value;
  try {
    return await traceTool({ destination: "Web", kind: "read", step: `Look up ${id.kind === "url" ? "page" : id.kind === "arxiv" ? "arXiv" : id.kind.toUpperCase()} ${input}`, command: `Look up ${input}` }, async (t) => {
      const r = id.kind === "url" ? await resolvePage(input, signal) : id.kind === "isbn" ? await resolveIsbn(input, signal) : asResolved(input, await (id.kind === "doi" ? lookupDoi : id.kind === "arxiv" ? lookupArxiv : lookupPmid)(input, signal));
      t.set({ result: r, raw: JSON.stringify(r.item, null, 2) });
      return r;
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return { input, error: (err as Error).message };
  }
}

const asResolved = (input: string, p: Paper): Resolved => ({ input, item: p.csl, notice: p.notice });

async function resolveIsbn(isbn: string, signal?: AbortSignal): Promise<Resolved> {
  const fields = "key,title,subtitle,author_name,publisher,first_publish_year,editions,editions.title,editions.subtitle,editions.publisher,editions.publish_date,editions.isbn";
  const item = fromOpenLibrary(await getJson<Record<string, unknown>>("openlibrary", `https://openlibrary.org/search.json?q=isbn:${cleanIsbn(isbn)}&limit=1&fields=${fields}`, { signal }), isbn);
  if (!item) throw new ServiceError(`Open Library has no book with the ISBN ${isbn}.`, 404);
  return { input: isbn, item, warning: "Volunteers maintain Open Library's records, so check the authors and year." };
}

const today = (): CslItem["accessed"] => {
  const d = new Date();
  return { "date-parts": [[d.getFullYear(), d.getMonth() + 1, d.getDate()]] };
};

async function resolvePage(url: string, signal?: AbortSignal): Promise<Resolved> {
  // Publishers put the DOI in the address; its record is better than the page's tags.
  const inPath = decodeSafely(url).match(/\/(10\.\d{4,9}\/[^?#\s]+)/)?.[1]?.replace(/\/(?:full|pdf|epdf|abstract|html|meta|summary|fulltext)(?:\/.*)?$|\.pdf$/i, "");
  if (inPath) {
    const id = identify(inPath);
    if (id?.kind === "doi") {
      try {
        return { ...asResolved(url, await lookupDoi(id.value, signal)) };
      } catch (err) {
        if (signal?.aborted) throw err;
      }
    }
  }
  let page: Paper;
  try {
    const got = await fetchPage(url, signal);
    if (!/html/.test(got.type)) throw new Error("it isn't a web page");
    page = fromPage(got.body, got.url);
  } catch (err) {
    if (signal?.aborted) throw err;
    return { input: url, item: bare(url), warning: `The page couldn't be read (${(err as Error).message.replace(/\.$/, "")}), so only the link was saved. Edit the reference to add its title and author.` };
  }
  const doi = plainText(page.csl.DOI);
  if (doi) {
    try {
      return asResolved(url, await lookupDoi(doi, signal));
    } catch (err) {
      if (signal?.aborted) throw err;
    }
  }
  if (/^(?:just a moment|access denied|attention required|are you a robot|robot check|security check|page not found|404\b|403\b)/i.test(plainText(page.csl.title)))
    return { input: url, item: bare(url), warning: "The site didn't let Amanuensis read the page, so only the link was saved. Edit the reference to add its title and author." };
  return { input: url, item: { ...page.csl, accessed: today() }, notice: page.notice };
}

const decodeSafely = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

const bare = (url: string): CslItem => ({ type: "webpage", title: escapeMarkdown(url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")), URL: escapeUrl(url), accessed: today() });
