// Turn each service's answer into the same shape. Pure functions, tested on recorded answers.
import { abstractText, cleanCsl, cleanDoi, decodeEntities, doiUrl, escapeMarkdown, identify, monthNumber, parseDate, parseName, plainText, type CslItem, type CslName, type Paper, type WorkNotice } from "../../shared/csl";
import { at, inner, kids, parseXml, text, type XmlNode } from "../../shared/xml";

type Json = Record<string, unknown>;

// ---------------------------------------------------------------- Crossref and DataCite

/** Retractions and expressions of concern, from the "updated-by" list on the work itself. */
export function crossrefNotice(work: Json): WorkNotice | undefined {
  const updates = ((work["updated-by"] ?? []) as { type?: string; label?: string; DOI?: string; updated?: { "date-parts"?: number[][] } }[]).map((u) => ({
    ...u,
    kind: (u.type ?? "").toLowerCase().replace(/[\s-]+/g, "_"),
    date: (u.updated?.["date-parts"]?.[0] ?? []).map((n) => String(n).padStart(2, "0")).join("-"),
  }));
  const latest = (re: RegExp) => updates.filter((u) => re.test(u.kind)).sort((a, b) => b.date.localeCompare(a.date))[0];
  const make = (kind: WorkNotice["kind"], u: (typeof updates)[number], label: string): WorkNotice => ({ kind, label: u.label || label, date: u.date, url: u.DOI ? doiUrl(u.DOI) : "" });
  const retraction = latest(/^(partial_)?(retraction|withdrawal|removal)$/);
  const reinstated = latest(/reinstat/);
  if (retraction && !(reinstated && reinstated.date >= retraction.date)) return make("retracted", retraction, "Retraction");
  // Publishers also mark the title.
  const title = String((Array.isArray(work.title) ? work.title[0] : work.title) ?? "");
  if (/^\W*(retracted|withdrawn)\b( article)?\s*[:\]]/i.test(title) && !reinstated) return { kind: "retracted", label: "Marked as retracted in its title", date: "", url: "" };
  const concern = latest(/concern/);
  return concern ? make("concern", concern, "Expression of concern") : undefined;
}

export function fromCrossref(work: Json, via = "Crossref"): Paper {
  const csl = cleanCsl(work);
  const doi = cleanDoi(csl.DOI);
  return { csl, abstract: typeof work.abstract === "string" ? abstractText(work.abstract) : "", url: doi ? doiUrl(doi) : plainText(csl.URL), via: [via], notice: crossrefNotice(work) };
}

/** Records that aren't works in their own right. */
const SKIP_TYPES = new Set(["component", "journal", "journal-issue", "journal-volume", "grant", "peer-review", "book-series", "book-set", "report-series", "proceedings-series", "database"]);

export const fromCrossrefList = (body: Json): Paper[] =>
  (((body.message as Json)?.items ?? []) as Json[]).filter((w) => !SKIP_TYPES.has(String(w.type)) && Array.isArray(w.title) && w.title.length).map((w) => fromCrossref(w));

// ---------------------------------------------------------------- arXiv

export function fromArxiv(xml: string): Paper[] {
  return kids(at(parseXml(xml), "feed"), "entry").flatMap((e) => {
    const id = identify(text(at(e, "id")).replace(/^http:/, "https:"));
    if (id?.kind !== "arxiv") return []; // an error entry
    const authors = kids(e, "author").map((a) => parseName(text(at(a, "name"))));
    // arXiv titles are plain text with LaTeX math, and "$" there really is math.
    const title = text(at(e, "title"))
      .split(/(\$[^$]+\$)/)
      .map((p, i) => (i % 2 ? p : escapeMarkdown(p)))
      .join("");
    const csl: CslItem = {
      type: "article",
      title,
      author: authors,
      issued: parseDate(text(at(e, "published"))),
      publisher: "arXiv",
      number: `arXiv:${id.value}`,
      DOI: `10.48550/arxiv.${id.value.toLowerCase()}`,
      URL: `https://arxiv.org/abs/${id.value}`,
    };
    return [{ csl, abstract: text(at(e, "summary")), url: `https://arxiv.org/abs/${id.value}`, via: ["arXiv"] }];
  });
}

// ---------------------------------------------------------------- PubMed

export function fromPubmed(xml: string): Paper[] {
  const set = at(parseXml(xml), "PubmedArticleSet");
  return kids(set, "PubmedArticle").map(pubmedArticle).concat(kids(set, "PubmedBookArticle").map(pubmedBook));
}

const pubmedAuthors = (list: XmlNode | undefined): CslName[] =>
  kids(list, "Author").flatMap((a): CslName[] => {
    const group = text(at(a, "CollectiveName"));
    if (group) return [{ literal: group }];
    const family = text(at(a, "LastName"));
    const suffix = text(at(a, "Suffix"));
    return family ? [{ family, given: text(at(a, "ForeName")) || text(at(a, "Initials")), ...(suffix ? { suffix } : {}) }] : [];
  });

const pubmedDate = (d: XmlNode | undefined) => {
  const year = text(at(d, "Year"));
  if (!year) return parseDate(text(at(d, "MedlineDate")));
  const month = monthNumber(text(at(d, "Month")));
  const day = Number(text(at(d, "Day")));
  return { "date-parts": [[Number(year), ...(month ? [month, ...(day ? [day] : [])] : [])]] };
};

const pubmedAbstract = (a: XmlNode | undefined) =>
  kids(a, "AbstractText")
    .map((t) => (t.attrs.Label ? `${t.attrs.Label}: ${text(t)}` : text(t)))
    .join(" ");

function pubmedArticle(node: XmlNode): Paper {
  const cit = at(node, "MedlineCitation");
  const art = at(cit, "Article");
  const issue = at(art, "Journal", "JournalIssue");
  const pmid = text(at(cit, "PMID"));
  const ids = kids(at(node, "PubmedData", "ArticleIdList"), "ArticleId");
  const doi = cleanDoi(text(ids.find((i) => i.attrs.IdType === "doi")) || text(kids(art, "ELocationID").find((i) => i.attrs.EIdType === "doi")));
  const pmc = text(ids.find((i) => i.attrs.IdType === "pmc"));
  const start = text(at(art, "Pagination", "StartPage"));
  const end = text(at(art, "Pagination", "EndPage"));
  const title = inner(at(art, "ArticleTitle")).trim().replace(/\.$/, "") || inner(at(art, "VernacularTitle"));
  const csl = cleanCsl({
    type: "article-journal",
    title,
    author: pubmedAuthors(at(art, "AuthorList")),
    issued: pubmedDate(at(issue, "PubDate")) ?? pubmedDate(at(art, "ArticleDate")),
    "container-title": inner(at(art, "Journal", "Title")),
    volume: text(at(issue, "Volume")),
    issue: text(at(issue, "Issue")),
    page: start ? (end && end !== start ? `${start}-${end}` : start) : text(at(art, "Pagination", "MedlinePgn")),
    DOI: doi,
    PMID: pmid,
    PMCID: pmc,
    URL: doi ? "" : `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
  });
  const notes = kids(at(cit, "CommentsCorrectionsList"), "CommentsCorrections");
  const link = (n: XmlNode | undefined) => {
    const id = text(at(n, "PMID"));
    return id ? `https://pubmed.ncbi.nlm.nih.gov/${id}/` : "";
  };
  const retraction = notes.find((n) => n.attrs.RefType === "RetractionIn");
  const concern = notes.find((n) => n.attrs.RefType === "ExpressionOfConcernIn");
  const retracted = retraction || kids(at(art, "PublicationTypeList"), "PublicationType").some((t) => text(t) === "Retracted Publication");
  return {
    csl,
    abstract: pubmedAbstract(at(art, "Abstract")),
    url: doi ? doiUrl(doi) : `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`,
    via: ["PubMed"],
    notice: retracted ? { kind: "retracted", label: "Retraction", date: "", url: link(retraction) } : concern ? { kind: "concern", label: "Expression of concern", date: "", url: link(concern) } : undefined,
  };
}

function pubmedBook(node: XmlNode): Paper {
  const doc = at(node, "BookDocument");
  const book = at(doc, "Book");
  const pmid = text(at(doc, "PMID"));
  const chapter = inner(at(doc, "ArticleTitle"));
  const url = `https://pubmed.ncbi.nlm.nih.gov/${pmid}/`;
  const csl = cleanCsl({
    type: chapter ? "chapter" : "book",
    title: chapter || inner(at(book, "BookTitle")),
    "container-title": chapter ? inner(at(book, "BookTitle")) : "",
    author: pubmedAuthors(kids(doc, "AuthorList")[0] ?? kids(book, "AuthorList")[0]),
    issued: pubmedDate(at(book, "PubDate")),
    publisher: text(at(book, "Publisher", "PublisherName")),
    "publisher-place": text(at(book, "Publisher", "PublisherLocation")),
    PMID: pmid,
    URL: url,
  });
  return { csl, abstract: pubmedAbstract(at(doc, "Abstract")), url, via: ["PubMed"] };
}

// ---------------------------------------------------------------- OpenAlex

/** OpenAlex sends abstracts as { word: [positions] }. */
export function uninvert(index: Record<string, number[]> | null | undefined): string {
  if (!index) return "";
  const words: string[] = [];
  for (const [w, at] of Object.entries(index)) for (const i of at) words[i] = w;
  return abstractText(words.filter((w) => w !== undefined).join(" "));
}

export function fromOpenAlex(w: Json): Paper {
  const loc = (w.primary_location ?? {}) as { landing_page_url?: string; raw_type?: string; source?: { display_name?: string; type?: string; host_organization_name?: string } };
  const bib = (w.biblio ?? {}) as Record<string, string | null>;
  const doi = cleanDoi(w.doi);
  const src = loc.source;
  const preprint = src?.type === "repository" || w.type === "preprint";
  const pages = bib.first_page ? (bib.last_page && bib.last_page !== bib.first_page ? `${bib.first_page}-${bib.last_page}` : bib.first_page) : "";
  const oaType = String(w.type ?? "");
  const csl = cleanCsl({
    type: preprint ? "article" : loc.raw_type || (oaType === "article" || oaType === "review" ? "article-journal" : oaType),
    title: w.title,
    author: ((w.authorships ?? []) as { author?: { display_name?: string }; raw_author_name?: string }[]).map((a) => a.author?.display_name ?? a.raw_author_name ?? "").filter(Boolean),
    issued: w.publication_date ?? w.publication_year,
    "container-title": preprint ? "" : src?.display_name,
    publisher: preprint ? src?.display_name : src?.host_organization_name,
    volume: bib.volume,
    issue: bib.issue,
    page: pages,
    DOI: doi,
    URL: loc.landing_page_url,
  });
  return {
    csl,
    abstract: uninvert(w.abstract_inverted_index as Record<string, number[]>),
    url: doi ? doiUrl(doi) : (loc.landing_page_url ?? String(w.id ?? "")),
    via: ["OpenAlex"],
    notice: w.is_retracted ? { kind: "retracted", label: "Listed as retracted by OpenAlex", date: "", url: "" } : undefined,
  };
}

export const fromOpenAlexList = (body: Json): Paper[] => ((body.results ?? []) as Json[]).filter((w) => w.title).map(fromOpenAlex);

// ---------------------------------------------------------------- Open Library (ISBN)

export function fromOpenLibrary(body: Json, isbn: string): CslItem | null {
  const doc = ((body.docs ?? []) as Json[])[0];
  if (!doc) return null;
  const editions = ((doc.editions as Json)?.docs ?? []) as Json[];
  const ed = editions.find((e) => ((e.isbn ?? []) as string[]).includes(isbn)) ?? editions[0] ?? {};
  const one = (v: unknown) => (Array.isArray(v) ? v[0] : v) as string | undefined;
  const title = one(ed.title) ?? one(doc.title);
  const subtitle = one(ed.subtitle) ?? (ed.title && ed.title !== doc.title ? undefined : one(doc.subtitle));
  return cleanCsl({
    type: "book",
    title: title && escapeAngles(title),
    subtitle: subtitle && escapeAngles(subtitle),
    author: doc.author_name,
    publisher: one(ed.publisher),
    issued: one(ed.publish_date) ?? doc.first_publish_year,
    ISBN: isbn,
  });
}

const escapeAngles = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

// ---------------------------------------------------------------- web pages

/** What a page says about itself: citation_* tags (Google Scholar's convention), Dublin Core, Open Graph and JSON-LD. */
export function fromPage(html: string, url: string): Paper {
  const meta = new Map<string, string[]>();
  const head = html.slice(0, 1_500_000);
  for (const [tag] of head.matchAll(/<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi)) {
    const attr = (name: string) => {
      const m = tag.match(new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"));
      return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? "").trim() : "";
    };
    const name = (attr("name") || attr("property") || attr("itemprop")).toLowerCase();
    const content = attr("content");
    if (name && content) meta.set(name, [...(meta.get(name) ?? []), content]);
  }
  const get = (...names: string[]) => names.map((n) => meta.get(n)?.[0]).find(Boolean) ?? "";
  const all = (...names: string[]) => names.map((n) => meta.get(n)).find((v) => v?.length) ?? [];
  const ld = jsonLd(head);
  const pageTitle = decodeEntities((head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/<[^>]+>/g, "")).replace(/\s+/g, " ").trim();
  const scholarly = Boolean(get("citation_title"));
  const container = get("citation_journal_title", "citation_conference_title", "citation_inbook_title", "citation_book_title", "prism.publicationname");
  const site = get("og:site_name", "application-name") || ld.publisher;
  const first = get("citation_firstpage", "prism.startingpage");
  const last = get("citation_lastpage", "prism.endingpage");
  const authorTags = all("citation_author", "dc.creator", "dcterms.creator", "author", "article:author", "parsely-author", "sailthru.author");
  const authors = (authorTags.length ? authorTags : ld.authors)
    .flatMap((a) => a.split(/\s*;\s*/))
    .map((a) => a.replace(/^by\s+/i, "").trim())
    .filter((a) => a && !/^https?:|^@/.test(a));
  const type = scholarly
    ? get("citation_conference_title") ? "paper-conference" : get("citation_journal_title") ? "article-journal" : get("citation_dissertation_institution") ? "thesis" : get("citation_technical_report_institution") ? "report" : get("citation_inbook_title") ? "chapter" : get("citation_isbn") ? "book" : "article"
    : "webpage";
  const esc = escapeAngles;
  const doi = cleanDoi(get("citation_doi", "prism.doi", "bepress_citation_doi") || all("dc.identifier", "dcterms.identifier").find((x) => cleanDoi(x)) || "");
  const canonical = get("citation_public_url", "og:url") || (head.match(/<link[^>]+rel=["']canonical["'][^>]*href=["']([^"']+)["']/i)?.[1] ?? "");
  // A canonical link that points at the site's front page is a mistake on the site's part.
  let link = url;
  try {
    const c = new URL(decodeEntities(canonical), url);
    if (/^https?:$/.test(c.protocol) && c.hostname.replace(/^www\./, "") === new URL(url).hostname.replace(/^www\./, "") && c.pathname.length > 1) link = c.href;
  } catch {
    /* keep the address we were given */
  }
  const csl = cleanCsl({
    type,
    title: esc(get("citation_title", "og:title", "dc.title", "dcterms.title", "twitter:title") || ld.title || pageTitle || url),
    author: authors,
    issued: get("citation_publication_date", "citation_date", "citation_online_date", "citation_cover_date", "article:published_time", "dc.date", "dcterms.issued", "dcterms.date", "date", "datepublished", "parsely-pub-date") || ld.date || undefined,
    "container-title": esc(container || (type === "webpage" ? site : "")),
    volume: get("citation_volume", "prism.volume"),
    issue: get("citation_issue", "prism.number"),
    page: first ? (last && last !== first ? `${first}-${last}` : first) : "",
    publisher: esc(get("citation_publisher", "citation_dissertation_institution", "citation_technical_report_institution") || (scholarly ? get("dc.publisher") : "")),
    ISBN: get("citation_isbn"),
    PMID: get("citation_pmid"),
    DOI: doi,
    URL: link,
  });
  const abstract = get("citation_abstract", "dc.description", "dcterms.abstract") || (scholarly ? get("description", "og:description") : "");
  return { csl, abstract: abstract.length > 200 ? abstractText(abstract) : "", url: doi ? doiUrl(doi) : link, via: ["the page itself"] };
}

function jsonLd(html: string): { title: string; authors: string[]; date: string; publisher: string } {
  const out = { title: "", authors: [] as string[], date: "", publisher: "" };
  for (const m of html.matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1]);
    } catch {
      continue;
    }
    const nodes = (Array.isArray(data) ? data : [data]).flatMap((d) => (d && typeof d === "object" ? [d as Json, ...(((d as Json)["@graph"] ?? []) as Json[])] : []));
    const node = nodes.find((n) => /Article|BlogPosting|Report|Book|Dataset|TechArticle|WebPage/.test(String(n?.["@type"])) && (n.headline || n.name));
    if (!node) continue;
    const name = (x: unknown) => (typeof x === "string" ? x : String((x as Json)?.name ?? ""));
    out.title ||= name(node.headline ?? node.name);
    if (!out.authors.length && node.author) out.authors = (Array.isArray(node.author) ? node.author : [node.author]).map(name).filter(Boolean);
    out.date ||= String(node.datePublished ?? "");
    if (node.publisher) out.publisher ||= name(node.publisher);
  }
  return out;
}
