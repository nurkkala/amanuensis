// The text of a cited source, as far as it can be read: the author's own copy, open full
// text, the abstract, or the web page.
import { arxivId, cleanDoi, doiUrl, plainText, type CslItem, type Paper, type WorkNotice } from "../../shared/csl";
import type { CitationBasis } from "../../shared/scholarship";
import { at, kids, parseXml, text as xmlText, type XmlNode } from "../../shared/xml";
import { htmlToText } from "../research/search";
import { traceTool } from "../trace";
import { fetchPage, get } from "./http";
import { fromPage } from "./map";
import { lookupArxiv, lookupDoi, lookupPmid, matchByTitle, openAlexByDoi, pubmedByDoi } from "./papers";
import { overlap, terms } from "./quotes";

/** A reference as the document stores it: CSL fields, with the citation key in `id`. */
export type CitedReference = CslItem & { id: string };

export interface ProvidedText {
  /** Either the whole text, or its pages (or sections) in order, so a quotation can be placed. */
  text?: string;
  pages?: { where: string; text: string }[];
  /** Shown to the author as what was read, e.g. the file's name. */
  label?: string;
}

/**
 * Something that may hold a cited source's text, such as a library of attached PDFs.
 * Return null when it has nothing for this reference. With `pages`, results name the page.
 */
export type CitationTextProvider = (ref: CitedReference, ctx: { docId: string; signal?: AbortSignal }) => Promise<ProvidedText | string | null | undefined>;

const providers: CitationTextProvider[] = [];

/** Offer text for the citation check. Providers are asked in order, before anything online. */
export function registerCitationTextProvider(fn: CitationTextProvider): () => void {
  providers.push(fn);
  return () => {
    const i = providers.indexOf(fn);
    if (i >= 0) providers.splice(i, 1);
  };
}

export interface SourceText {
  text: string;
  basis: CitationBasis;
  label: string;
  url: string;
  notice?: WorkNotice;
  /** Where each page starts in `text`, when the text came in pages. */
  pages?: { where: string; at: number }[];
}

/** The page a position in the text falls on, or "". */
export const placeOf = (s: SourceText, at: number) => s.pages?.findLast((p) => p.at <= at)?.where ?? "";

function joinPages(got: ProvidedText): Pick<SourceText, "text" | "pages"> {
  if (!got.pages?.length) return { text: got.text ?? "" };
  let text = "";
  const pages = got.pages.map((p) => {
    if (text) text += "\n";
    const at = text.length;
    text += p.text;
    return { where: p.where, at };
  });
  return { text, pages };
}

/** Less than this from the web is a stub or a notice, not something to judge by. */
const ENOUGH = 200;
/** What the author attached is the source itself, however short. */
const ENOUGH_OWN = 20;

export async function citationText(ref: CitedReference, docId: string, signal?: AbortSignal): Promise<SourceText> {
  // Whether it has been retracted matters even when the author has the PDF.
  const [own, online] = await Promise.all([provided(ref, docId, signal), cachedOnline(ref, signal)]);
  return own ? { ...own, url: online.url, notice: online.notice } : online;
}

async function provided(ref: CitedReference, docId: string, signal?: AbortSignal): Promise<Omit<SourceText, "url"> | null> {
  for (const fn of providers) {
    try {
      const r = await fn(ref, { docId, signal });
      const got = typeof r === "string" ? { text: r } : r;
      const own = got && joinPages(got);
      if (own && own.text.trim().length >= ENOUGH_OWN) return { ...own, basis: "attachment", label: got!.label ?? "your copy" };
    } catch (err) {
      if (signal?.aborted) throw err;
      console.error("[amanuensis] citation text provider:", (err as Error).message);
    }
  }
  return null;
}

// Several sentences often cite the same source, so remember what was read for a while.
const recent = new Map<string, { at: number; value: SourceText }>();

async function cachedOnline(ref: CitedReference, signal?: AbortSignal): Promise<SourceText> {
  const key = JSON.stringify([ref.DOI, ref.URL, ref.title, ref.number, ref.PMID]);
  const hit = recent.get(key);
  if (hit && Date.now() - hit.at < 600_000) return hit.value;
  const value = await online(ref, signal);
  recent.set(key, { at: Date.now(), value });
  if (recent.size > 200) recent.delete(recent.keys().next().value!);
  return value;
}

async function online(ref: CitedReference, signal?: AbortSignal): Promise<SourceText> {
  const pageUrl = plainText(ref.URL);
  let doi = cleanDoi(ref.DOI) || (/doi\.org\//i.test(pageUrl) ? cleanDoi(pageUrl) : "");
  const arxiv = arxivId(ref);
  const found: Paper[] = [];
  const attempt = async (fn: () => Promise<Paper | undefined>) => {
    try {
      const p = await fn();
      if (p) found.push(p);
      return p;
    } catch (err) {
      if (signal?.aborted) throw err;
      return undefined;
    }
  };
  const abstract = () => found.map((p) => p.abstract).sort((a, b) => b.length - a.length)[0] ?? "";
  const notice = () => found.find((p) => p.notice?.kind === "retracted")?.notice ?? found.find((p) => p.notice)?.notice;
  const result = (text: string, basis: CitationBasis, label: string, url: string): SourceText => ({ text, basis, label, url: url || pageUrl, notice: notice() });

  // The author's own documents aren't looked up by title: that would send the title out.
  const scholarly = !["document", "webpage", "post", "post-weblog", "software", "motion_picture"].includes(String(ref.type ?? "webpage"));
  if (arxiv) await attempt(() => lookupArxiv(arxiv, signal));
  if (doi && !(arxiv && /arxiv/.test(doi))) await attempt(() => lookupDoi(doi, signal));
  else if (!doi && !arxiv && !ref.PMID && scholarly) {
    const m = await attempt(() => matchByTitle(ref, signal));
    doi = cleanDoi(m?.csl.DOI);
  }
  let pubmed = ref.PMID ? await attempt(() => lookupPmid(String(ref.PMID), signal)) : undefined;
  if (!pubmed && doi && !/^10\.48550\//.test(doi)) pubmed = await attempt(() => pubmedByDoi(doi, signal));

  // Open full text beats an abstract: most cited details aren't in the abstract.
  const pmc = plainText(pubmed?.csl.PMCID);
  if (pmc) {
    const full = await pmcText(pmc, signal);
    if (full.length > 2000) return result(`${abstract()}\n\n${full}`, "fulltext", "PubMed Central", `https://pmc.ncbi.nlm.nih.gov/articles/${pmc}/`);
  }
  if (abstract().length < ENOUGH && doi) await attempt(() => openAlexByDoi(doi, signal));
  if (abstract().length >= ENOUGH) {
    const best = found.reduce((a, b) => (b.abstract.length > a.abstract.length ? b : a));
    return result(abstract(), "abstract", best.via[0], best.url);
  }

  // The page itself: what a web reference points at, or a DOI's landing page.
  const target = doi ? doiUrl(doi) : pageUrl;
  if (/^https?:/i.test(target)) {
    const page = await readSource(target, ref, signal);
    if (page) return result(page.text, page.basis, page.label, target);
  }
  // What the reference itself carried, e.g. from an imported file.
  if (typeof ref.abstract === "string" && ref.abstract.length >= ENOUGH) return result(ref.abstract, "abstract", "the reference", target);
  return result("", "none", "", target);
}

async function readSource(url: string, ref: CitedReference, signal?: AbortSignal): Promise<{ text: string; basis: CitationBasis; label: string } | null> {
  try {
    return await traceTool({ destination: "Web", kind: "read", step: `Read ${url}`, command: `GET ${url}` }, async (t) => {
      const page = await fetchPage(url, signal);
      const host = new URL(page.url).hostname.replace(/^www\./, "");
      const html = /html/.test(page.type);
      const about = html ? fromPage(page.body, page.url) : null;
      if (about?.abstract && about.abstract.length >= ENOUGH) {
        t.set({ raw: about.abstract });
        return { text: about.abstract, basis: "abstract" as const, label: host };
      }
      const text = html ? htmlToText(page.body) : page.body;
      t.set({ raw: text.slice(0, 20_000), notes: [`${text.length.toLocaleString()} characters of readable text`] });
      // A sign-in wall or a "checking your browser" page isn't the source.
      const title = terms(plainText(ref.title));
      const wall = text.length < 3000 && /enable javascript|checking your browser|verify (?:that )?you are (?:a )?human|just a moment|access denied|captcha/i.test(text);
      if (wall || text.length < ENOUGH * 2 || (title.length > 1 && overlap(title, `${page.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? ""} ${text}`) < 0.5)) {
        t.note("This doesn't look like the cited source, so it wasn't used.");
        return null;
      }
      return { text: text.slice(0, 400_000), basis: "page" as const, label: host };
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return null;
  }
}

/** Full text from PubMed Central's open collection, through its own API. Empty if it isn't open. */
async function pmcText(pmcid: string, signal?: AbortSignal): Promise<string> {
  try {
    const url = `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&retmode=xml&id=${encodeURIComponent(pmcid.replace(/^PMC/i, ""))}`;
    return await traceTool({ destination: "Web", kind: "read", step: `Read ${pmcid} from PubMed Central`, command: `GET ${url}` }, async (t) => {
      const text = pmcBody(await get("pubmed", url, { signal, timeoutMs: 25_000 }));
      t.set({ raw: text.slice(0, 20_000), notes: [text ? `${text.length.toLocaleString()} characters of full text` : "The publisher doesn't allow full text through this service."] });
      return text;
    });
  } catch (err) {
    if (signal?.aborted) throw err;
    return "";
  }
}

const BLOCKS = new Set(["p", "title"]);
const LEAVE_OUT = new Set(["table-wrap", "disp-formula", "ref-list", "supplementary-material"]);

/** The paragraphs of a JATS article body. */
export function pmcBody(xml: string): string {
  const set = at(parseXml(xml), "pmc-articleset") ?? parseXml(xml);
  const body = at(kids(set, "article")[0], "body");
  const out: string[] = [];
  const walk = (n: XmlNode) => {
    for (const k of kids(n)) {
      if (LEAVE_OUT.has(k.name)) continue;
      if (BLOCKS.has(k.name)) out.push(xmlText(k));
      else walk(k);
    }
  };
  if (body) walk(body);
  return out.filter(Boolean).join("\n");
}
