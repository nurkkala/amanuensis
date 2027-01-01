// Searching the scholarly services together, and looking single works up.
import { cleanDoi, mergePapers, normTitle, plainText, sameWork, shortAuthors, yearOf, type CslItem, type Paper } from "../../shared/csl";
import type { PaperSearch } from "../../shared/scholarship";
import type { Settings, WritingMode } from "../../shared/schemas";
import { traceTool } from "../trace";
import { get, getJson, ServiceError } from "./http";
import { fromArxiv, fromCrossref, fromCrossrefList, fromOpenAlex, fromOpenAlexList, fromPubmed } from "./map";
import { overlap, terms } from "./quotes";

export type PaperSource = "crossref" | "openalex" | "arxiv" | "pubmed";
const NAMES: Record<PaperSource, string> = { crossref: "Crossref", openalex: "OpenAlex", arxiv: "arXiv", pubmed: "PubMed" };

type Json = Record<string, unknown>;
const EUTILS = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils";
const OA_FIELDS = "id,doi,title,type,publication_date,publication_year,authorships,primary_location,biblio,is_retracted,abstract_inverted_index";

/** The words worth searching for. Services that require every word do badly with whole sentences. */
export const keywords = (q: string, max: number) => terms(q).slice(0, max);

// ---------------------------------------------------------------- one service each

async function searchOne(source: PaperSource, query: string, limit: number, signal?: AbortSignal): Promise<Paper[]> {
  const opts = { signal, timeoutMs: 15_000 };
  switch (source) {
    case "crossref": {
      const fields = "DOI,title,subtitle,author,editor,container-title,issued,type,abstract,URL,volume,issue,page,publisher,ISBN,updated-by";
      return fromCrossrefList(await getJson<Json>("crossref-list", `https://api.crossref.org/works?query.bibliographic=${encodeURIComponent(query.slice(0, 300))}&rows=${limit}&select=${fields}`, opts));
    }
    case "openalex":
      return fromOpenAlexList(await getJson<Json>("openalex", `https://api.openalex.org/works?search=${encodeURIComponent(keywords(query, 8).join(" ") || query)}&per-page=${limit}&select=${OA_FIELDS}`, opts));
    case "arxiv": {
      const words = keywords(query, 5).map((w) => `all:${w.replace(/[^\p{L}\p{N}]+/gu, " ").trim().replace(/ /g, "_")}`).filter((w) => w !== "all:");
      if (!words.length) return [];
      const q = words.map((w) => (w.includes("_") ? `all:"${w.slice(4).replace(/_/g, " ")}"` : w)).join(" AND ");
      return fromArxiv(await get("arxiv", `https://export.arxiv.org/api/query?search_query=${encodeURIComponent(q)}&max_results=${limit}&sortBy=relevance`, opts));
    }
    case "pubmed":
      return pubmedSearch(keywords(query, 6).join(" ") || query, limit, signal);
  }
}

async function pubmedSearch(term: string, limit: number, signal?: AbortSignal): Promise<Paper[]> {
  const opts = { signal, timeoutMs: 15_000 };
  const found = await getJson<{ esearchresult?: { idlist?: string[] } }>("pubmed", `${EUTILS}/esearch.fcgi?db=pubmed&retmode=json&sort=relevance&retmax=${limit}&term=${encodeURIComponent(term)}`, opts);
  const ids = found.esearchresult?.idlist ?? [];
  return ids.length ? fromPubmed(await get("pubmed", `${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${ids.join(",")}`, opts)) : [];
}

// ---------------------------------------------------------------- which services suit a topic

const BIOMEDICAL =
  /\b(?:patient|clinical|disease|cancer|tumou?r|drug|dose|therap|treatment|trial|vaccin|virus|viral|bacteri|infect|protein|gene(?!ral|rat)|genom|dna|rna|cell(?:s|ular)?\b|brain|neuro|cortex|cognit|memory consolidation|sleep|heart|cardi|blood|insulin|diabet|obes|nutrition|diet|mortality|epidemi|symptom|syndrome|depress|anxiety|schizo|autis|surg|hospital|nurs|medic|health|pharma|immun|antibod|enzyme|mice|mouse model|pregnan|infant|metabol|hormon|kidney|liver|lung|skin|bone|muscle|toxic)/i;
const ARXIV_FIELDS =
  /\b(?:neural network|deep learning|machine learning|language model|transformer|attention mechanism|reinforcement learning|algorithm|computational|comput(?:er|ing)|cryptograph|quantum|qubit|photon|boson|quark|particle physics|relativity|gravitation|black hole|cosmolog|galax|astro|stellar|dark matter|telescope|superconduct|semiconductor|condensed matter|lattice|topolog|theorem|conjecture|manifold|algebra|stochastic|bayesian|optimi[sz]ation|convex|robot|computer vision|signal processing|information theory|statistical|differential equation|graph(?:s| theory)|distributed system|latency|compiler|software)/i;
const SCHOLARLY =
  /\b(?:stud(?:y|ies)|research(?:ers)?|evidence|experiment|trial|meta-analys|systematic review|hypothes|theor(?:y|em)|literature|journal|paper|findings?|significant(?:ly)?|correlat|causes?|effects? (?:of|on)|increases?|reduces?|participants|sample|survey|percent|measured|estimated|scientists?|psycholog|learning outcomes|pedagog|cognitive load|physics|chemi|biolog|climate|species|economic)\b|\d\s?%/i;
const SOFTWARE_HOWTO = /\b(?:kubectl|npm|docker|git|cli|command line|config(?:uration)? file|yaml|api endpoint|click|menu|install(?:ing|ation)?|version \d|release notes|deprecated|localhost|flag)\b/i;

export function pickSources(topic: string): PaperSource[] {
  const out: PaperSource[] = ["crossref", "openalex"];
  if (BIOMEDICAL.test(topic)) out.push("pubmed");
  if (ARXIV_FIELDS.test(topic)) out.push("arxiv");
  return out;
}

/** Whether papers are worth searching for when gathering evidence. */
export function wantsPapers(setting: Settings["search"]["scholarly"], topic: string, mode: WritingMode): boolean {
  if (setting === "off") return false;
  if (setting === "always") return true;
  if (mode === "scientific") return true;
  if (BIOMEDICAL.test(topic) || SCHOLARLY.test(topic)) return !(SOFTWARE_HOWTO.test(topic) && !BIOMEDICAL.test(topic));
  return mode !== "creative" && mode !== "general" && ARXIV_FIELDS.test(topic) && !SOFTWARE_HOWTO.test(topic);
}

// ---------------------------------------------------------------- all together

/** Search several services at once; whatever fails or is slow is noted and left out. */
export async function searchPapers(query: string, opts: { sources?: PaperSource[]; limit?: number; signal?: AbortSignal } = {}): Promise<PaperSearch> {
  const sources = opts.sources ?? pickSources(query);
  const limit = opts.limit ?? 8;
  const notes: string[] = [];
  const lists = await Promise.all(
    sources.map((s) =>
      traceTool({ destination: "Web", kind: "search", step: `Search ${NAMES[s]}: ${query.slice(0, 120)}`, command: `${NAMES[s]} search "${query.slice(0, 300)}"` }, async (t) => {
        const r = await searchOne(s, query, limit, opts.signal);
        t.set({ result: r.map(({ csl, url, notice }) => ({ title: csl.title, url, notice })), raw: r.map((p, i) => `${i + 1}. ${paperTitle(p)}\n   ${p.url}\n   ${p.abstract.slice(0, 300) || "(no abstract)"}`).join("\n\n") || "(no results)" });
        return r;
      }).catch((err) => {
        if (opts.signal?.aborted) throw err;
        notes.push(err instanceof ServiceError ? err.message : `${NAMES[s]} failed: ${(err as Error).message}`);
        return [] as Paper[];
      }),
    ),
  );
  return { papers: rankPapers(query, mergePapers(lists)), notes };
}

/** Put papers that match more of the query first, and drop ones that hardly match at all. */
export function rankPapers(query: string, papers: Paper[]): Paper[] {
  const wanted = terms(query);
  if (!wanted.length) return papers;
  const need = Math.min(0.5, 2 / wanted.length);
  return papers
    .map((p, i) => {
      const title = plainText(p.csl.title);
      const match = overlap(wanted, `${title} ${p.abstract} ${shortAuthors(p.csl.author)} ${yearOf(p.csl)} ${plainText(p.csl["container-title"])}`);
      return { p, match, score: match + 0.5 * overlap(wanted, title) + (p.abstract ? 0.15 : 0) + 0.1 * (p.via.length - 1) - i * 0.02 };
    })
    .filter((x) => x.match >= need)
    .sort((a, b) => b.score - a.score)
    .map((x) => x.p);
}

/** "Deep learning (LeCun, Bengio and Hinton, 2015, Nature)" */
export function paperTitle(p: Paper): string {
  const bits = [shortAuthors(p.csl.author), yearOf(p.csl), plainText(p.csl["container-title"]) || plainText(p.csl.publisher)].filter(Boolean);
  return `${plainText(p.csl.title)}${bits.length ? ` (${bits.join(", ")})` : ""}`;
}

export interface PaperHit {
  title: string;
  url: string;
  snippet: string;
  /** The whole abstract: no page needs reading. */
  text: string;
}

/** Papers as evidence for a model: those with abstracts, never retracted ones. Throws if none of the services could be searched. */
export async function paperEvidence(query: string, limit: number, signal?: AbortSignal): Promise<PaperHit[]> {
  const sources = pickSources(query);
  const { papers, notes } = await searchPapers(query, { sources, limit: 6, signal });
  if (notes.length === sources.length) throw new Error(notes[0]);
  return papers
    .filter((p) => p.abstract.length > 150 && p.notice?.kind !== "retracted")
    .slice(0, limit)
    .map((p) => {
      const caution = p.notice ? `[Note: an expression of concern has been published about this paper.] ` : "";
      return { title: paperTitle(p), url: p.url, snippet: p.abstract.slice(0, 280), text: `${caution}Abstract: ${p.abstract.slice(0, 1800)}` };
    });
}

/** Papers and web pages alternately, so neither crowds the other out. */
export function interleave<T extends { url: string }>(a: T[], b: T[], limit: number): T[] {
  const out: T[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < Math.max(a.length, b.length) && out.length < limit; i++)
    for (const x of [a[i], b[i]]) {
      if (x && !seen.has(x.url) && out.length < limit) {
        seen.add(x.url);
        out.push(x);
      }
    }
  return out;
}

// ---------------------------------------------------------------- single works

const missing = (err: unknown) => err instanceof ServiceError && err.status === 404;

/** A DOI's record: from Crossref (which knows about retractions), or whichever agency registered it. */
export async function lookupDoi(doi: string, signal?: AbortSignal): Promise<Paper> {
  const path = encodeURIComponent(doi);
  try {
    return fromCrossref((await getJson<{ message: Json }>("crossref", `https://api.crossref.org/works/${path}`, { signal })).message);
  } catch (err) {
    if (signal?.aborted) throw err;
    try {
      const p = fromCrossref(await getJson<Json>("doi", `https://doi.org/${path}`, { accept: "application/vnd.citationstyles.csl+json", signal }), "doi.org");
      if (!p.csl.title) throw new ServiceError("That DOI's record has no title.", 404);
      return p;
    } catch (second) {
      if (missing(second) || (second instanceof ServiceError && second.status === 406)) throw new ServiceError(`There's no record for the DOI ${doi}. Check it for typing mistakes.`, 404);
      throw missing(err) ? second : err;
    }
  }
}

export async function lookupArxiv(id: string, signal?: AbortSignal): Promise<Paper> {
  try {
    const [p] = fromArxiv(await get("arxiv", `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(id)}&max_results=1`, { signal }));
    if (p) return p;
  } catch (err) {
    if (signal?.aborted) throw err;
    // arXiv's search is often slow; every paper also has a DataCite DOI.
    if (!(err instanceof ServiceError) || err.status === 400) throw err;
    const p = fromCrossref(await getJson<Json>("doi", `https://doi.org/10.48550/arxiv.${encodeURIComponent(id)}`, { accept: "application/vnd.citationstyles.csl+json", signal }), "doi.org");
    return { ...p, url: `https://arxiv.org/abs/${id}`, csl: { ...p.csl, number: `arXiv:${id}` } };
  }
  throw new ServiceError(`arXiv has no paper numbered ${id}.`, 404);
}

export async function lookupPmid(pmid: string, signal?: AbortSignal): Promise<Paper> {
  const [p] = fromPubmed(await get("pubmed", `${EUTILS}/efetch.fcgi?db=pubmed&retmode=xml&id=${encodeURIComponent(pmid)}`, { signal }));
  if (!p) throw new ServiceError(`PubMed has no record numbered ${pmid}.`, 404);
  return p;
}

export async function pubmedByDoi(doi: string, signal?: AbortSignal): Promise<Paper | undefined> {
  // Quoted, because DOIs may contain brackets that PubMed would read as field names.
  return (await pubmedSearch(`"${doi}"[doi]`, 2, signal)).find((p) => cleanDoi(p.csl.DOI) === doi);
}

export async function openAlexByDoi(doi: string, signal?: AbortSignal): Promise<Paper> {
  return fromOpenAlex(await getJson<Json>("openalex", `https://api.openalex.org/works/doi:${encodeURIComponent(doi)}?select=${OA_FIELDS}`, { signal }));
}

/** Find a reference that carries no identifier by its title and author. */
export async function matchByTitle(item: CslItem, signal?: AbortSignal): Promise<Paper | undefined> {
  if (normTitle(item.title).length < 15) return undefined;
  const q = `${plainText(item.title)} ${shortAuthors(item.author).replace(/ et al\.$/, "")}`;
  return (await searchOne("crossref", q, 4, signal)).find((p) => sameWork(p.csl, item));
}


