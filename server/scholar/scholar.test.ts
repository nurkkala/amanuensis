import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { plainText } from "../../shared/csl";
import { settle } from "./check";
import { pmcBody, registerCitationTextProvider, citationText } from "./evidence";
import { isPrivateAddress } from "../net-guard";
import { fetchPage } from "./http";
import { crossrefNotice, fromArxiv, fromCrossref, fromCrossrefList, fromOpenAlexList, fromOpenLibrary, fromPage, fromPubmed } from "./map";
import { interleave, pickSources, rankPapers, wantsPapers } from "./papers";
import { selectPassages, verifyQuote } from "./quotes";
import { fromZotero } from "./zotero";

const raw = (f: string) => readFileSync(path.join(import.meta.dirname, "fixtures", f), "utf8");
const json = (f: string) => JSON.parse(raw(f));

describe("recorded answers", () => {
  it("Crossref", () => {
    const p = fromCrossref(json("crossref-work.json"));
    expect(p.csl).toEqual({ type: "article-journal", title: "Deep learning", "container-title": "Nature", publisher: "Springer Science and Business Media LLC", author: [{ family: "LeCun", given: "Yann" }, { family: "Bengio", given: "Yoshua" }, { family: "Hinton", given: "Geoffrey" }], issued: { "date-parts": [[2015, 5, 27]] }, volume: "521", issue: "7553", page: "436-444", DOI: "10.1038/nature14539" });
    expect(p).toMatchObject({ url: "https://doi.org/10.1038/nature14539", notice: undefined });
    expect(fromCrossrefList(json("crossref-search.json"))).toHaveLength(5);
  });
  it("Crossref retraction", () => {
    expect(fromCrossref(json("crossref-retracted.json")).notice).toEqual({ kind: "retracted", label: "Retraction", date: "2010-02-06", url: "https://doi.org/10.1016/s0140-6736(10)60175-4" });
    expect(crossrefNotice({ title: ["Fine"], "updated-by": [{ type: "correction" }] })).toBeUndefined();
    expect(crossrefNotice({ title: ["Fine"], "updated-by": [{ type: "expression_of_concern", DOI: "10.1234/x" }] })?.kind).toBe("concern");
    expect(crossrefNotice({ "updated-by": [{ type: "retraction", updated: { "date-parts": [[2020]] } }, { type: "reinstatement", updated: { "date-parts": [[2021]] } }] })).toBeUndefined();
  });
  it("DataCite", () => expect(fromCrossref(json("datacite-arxiv.json")).csl).toMatchObject({ type: "article", title: "Attention Is All You Need", publisher: "arXiv", DOI: "10.48550/arxiv.1706.03762" }));
  it("arXiv", () => {
    const [p] = fromArxiv(raw("arxiv-id.xml"));
    expect(p.csl).toMatchObject({ type: "article", title: "Attention Is All You Need", number: "arXiv:1706.03762", issued: { "date-parts": [[2017, 6, 12]] } });
    expect(p.csl.author).toHaveLength(8);
    expect(p.abstract).toMatch(/^The dominant sequence/);
    expect(fromArxiv(raw("arxiv-search.xml"))).toHaveLength(3);
    expect(fromArxiv("<feed><entry><id>http://arxiv.org/api/errors#x</id><title>Error</title></entry></feed>")).toEqual([]);
  });
  it("PubMed", () => {
    const [p] = fromPubmed(raw("pubmed.xml"));
    expect(p.csl).toMatchObject({ title: "Deep learning", "container-title": "Nature", page: "436-444", PMID: "26017442", DOI: "10.1038/nature14539", issued: { "date-parts": [[2015, 5, 28]] } });
    expect(p.abstract).toMatch(/^Deep learning allows/);
    expect(p.notice).toBeUndefined();
    expect(fromPubmed(raw("pubmed-retracted.xml"))[0].notice?.kind).toBe("retracted");
  });
  it("PubMed Central", () => expect(pmcBody(raw("pmc.xml")).length).toBeGreaterThan(500));
  it("OpenAlex", () => {
    const [p] = fromOpenAlexList(json("openalex.json"));
    expect(p.csl).toMatchObject({ type: "article-journal", "container-title": "Annals of King Edward Medical University", volume: "30", page: "423-428", DOI: "10.21649/akemu.v30i4.5799" });
    expect(p.abstract.split(" ").length).toBeGreaterThan(30);
  });
  it("Open Library", () => expect(fromOpenLibrary(json("openlibrary.json"), "9780262035613")).toMatchObject({ type: "book", title: "Deep Learning", publisher: "MIT Press", ISBN: "9780262035613", issued: { "date-parts": [[2017]] } }));
});

describe("web pages", () => {
  it("reads citation tags", () => {
    const p = fromPage(`<head><title>x</title><meta name="citation_title" content="A &amp; B"><meta content="Doe, Jane" name="citation_author"><meta name="citation_author" content="Roe, R."><meta name="citation_journal_title" content="J. Test"><meta name="citation_publication_date" content="2020/03/04"><meta name="citation_firstpage" content="1"><meta name="citation_lastpage" content="9"><meta name="citation_doi" content="doi:10.1234/ab"></head>`, "https://e.org/x");
    expect(p.csl).toEqual({ type: "article-journal", title: "A & B", "container-title": "J. Test", author: [{ family: "Doe", given: "Jane" }, { family: "Roe", given: "R." }], issued: { "date-parts": [[2020, 3, 4]] }, page: "1-9", DOI: "10.1234/ab", URL: "https://e.org/x" });
  });
  it("falls back to Open Graph and JSON-LD", () => {
    const p = fromPage(`<meta property="og:title" content="It's a page"><meta property="og:site_name" content="Example"><script type="application/ld+json">{"@type":"Article","headline":"H","author":{"name":"Ann Lee"},"datePublished":"2021-01-02T00:00:00Z"}</script>`, "https://e.org/p?id=1");
    expect(p.csl).toEqual({ type: "webpage", title: "It's a page", "container-title": "Example", author: [{ family: "Lee", given: "Ann" }], issued: { "date-parts": [[2021, 1, 2]] }, URL: "https://e.org/p?id=1" });
  });
});

it("Zotero", () => {
  const items = fromZotero([
    { key: "A1", data: { itemType: "journalArticle", extra: "Citation Key: smithTitle2020" }, csljson: { id: "http://zotero.org/users/1/items/A1", type: "article-journal", title: "T", note: "Citation Key: smithTitle2020" } },
    { key: "N1", data: { itemType: "note" }, csljson: { title: "n" } },
  ], "My library");
  expect(items).toEqual([{ key: "A1", library: "My library", item: { id: "smithTitle2020", type: "article-journal", title: "T" } }]);
});

describe("choosing where to search", () => {
  it("suits the topic", () => {
    expect(pickSources("sleep deprivation in patients")).toContain("pubmed");
    expect(pickSources("graph neural network training")).toContain("arxiv");
    expect(pickSources("history of the printing press")).toEqual(["crossref", "openalex"]);
  });
  it("follows the setting and the kind of writing", () => {
    expect(wantsPapers("off", "clinical trial", "scientific")).toBe(false);
    expect(wantsPapers(undefined, "anything", "scientific")).toBe(true);
    expect(wantsPapers("auto", "how to install docker with a yaml config file", "technical")).toBe(false);
    expect(wantsPapers("auto", "spaced practice improves learning outcomes", "curriculum")).toBe(true);
    expect(wantsPapers("auto", "she walked along the harbour", "creative")).toBe(false);
  });
  it("drops papers that hardly match", () => {
    const p = (title: string) => ({ csl: { title }, abstract: "", url: title, via: ["x"] });
    expect(rankPapers("sleep deprivation memory", [p("Soil chemistry"), p("Sleep deprivation and memory")]).map((x) => x.url)).toEqual(["Sleep deprivation and memory"]);
  });
  it("interleaves", () => expect(interleave([{ url: "a" }, { url: "b" }], [{ url: "1" }, { url: "a" }], 3).map((x) => x.url)).toEqual(["a", "1", "b"]));
});

describe("quotes", () => {
  const src = "Background text. We found that sleep im-\nproved recall by 1.5% (p < 0.05) in adults. The drug was ineffective in children under five. It’s “well–known”.";
  it("finds a real quote despite case, spacing, line breaks and curly quotes", () => {
    expect(verifyQuote("sleep improved recall by 1.5% (p<0.05) in adults", src)?.context).toBe("We found that sleep im- proved recall by 1.5% (p < 0.05) in adults.");
    expect(verifyQuote('"We found that sleep improved ... in adults."', src)).not.toBeNull();
  });
  it("rejects invented, altered and clipped ones", () => {
    expect(verifyQuote("sleep improved recall by 15% in adults", src)).toBeNull();
    expect(verifyQuote("sleep improved recall by 2.5% (p < 0.05)", src)).toBeNull();
    expect(verifyQuote("effective in children under five", src)).toBeNull();
    expect(verifyQuote("in adults", src)).toBeNull();
    expect(verifyQuote("in adults We found that sleep improved recall … Background text", src)).toBeNull();
  });
  it("shows the whole sentence, so a clipped negation is in view", () => expect(verifyQuote("evidence that the drug works in adults", "We found no evidence that the drug works in adults. More.")?.context).toMatch(/^We found no evidence/));
  it("picks the passages that matter from a long text", () => {
    const long = `Opening. ${"Filler sentence about nothing much at all. ".repeat(600)}Caffeine raised alertness by 12% overall. ${"More filler here to pad it. ".repeat(600)}`;
    const s = selectPassages(long, "Caffeine raises alertness by 12%", 4000);
    expect(s.length).toBeLessThan(4200);
    expect(s).toContain("Caffeine raised alertness by 12%");
  });
});

describe("settling a verdict", () => {
  const source = { text: "Deep learning methods. Sleep improved recall in healthy adults over two weeks.", basis: "abstract" as const, label: "PubMed", url: "u" };
  it("needs a real quote", () => {
    expect(settle({ verdict: "supported", quote: "Sleep improved recall in healthy adults", explanation: "e" }, source, "T").verdict).toBe("supported");
    expect(settle({ verdict: "supported", quote: "Sleep doubled recall in all adults", explanation: "e" }, source, "T").verdict).toBe("cant_tell");
    expect(settle({ verdict: "not_supported", quote: "", explanation: "e" }, source, "T").verdict).toBe("cant_tell");
  });
  it("never rests on the title", () => expect(settle({ verdict: "supported", quote: "Deep learning methods", explanation: "e" }, source, "Deep learning methods").verdict).toBe("cant_tell"));
});

describe("reading sources", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn(async () => new Response("no", { status: 404 }))));
  afterEach(() => vi.unstubAllGlobals());
  it("prefers a provider's text", async () => {
    const off = registerCitationTextProvider(async (ref, { docId }) => (ref.id === "a" && docId === "d" ? { text: "x ".repeat(200), label: "a.pdf" } : null));
    expect(await citationText({ id: "a", title: "A long enough title here" }, "d")).toMatchObject({ basis: "attachment", label: "a.pdf" });
    off();
    expect(await citationText({ id: "a", title: "Another long enough title" }, "d")).toMatchObject({ basis: "none", text: "" });
  });
  it("reads a short attachment, and never looks one up by title", async () => {
    const own = { id: "n", title: "Notes from the pump trial", type: "document" };
    const off = registerCitationTextProvider(async () => ({ text: "The seal failed after 40 hours.", label: "trial" }));
    expect(await citationText(own, "d")).toMatchObject({ basis: "attachment", text: "The seal failed after 40 hours." });
    off();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("places a quotation on its page", async () => {
    const page = (n: number) => ({ where: `p. ${n}`, text: `Page ${n} opens here. ${"Some words that fill it. ".repeat(8)}` });
    const off = registerCitationTextProvider(async () => ({ pages: [page(1), { where: "p. 2", text: "Recall improved after a night of ordinary sleep." }, page(3)], label: "a.pdf" }));
    const src = await citationText({ id: "p", title: "Yet another long title" }, "d");
    off();
    expect(settle({ verdict: "supported", quote: "Recall improved after a night of ordinary sleep.", explanation: "" }, src, "T")).toMatchObject({ verdict: "supported", where: "p. 2" });
    expect(settle({ verdict: "supported", quote: "Page 3 opens here. Some words", explanation: "" }, src, "T").where).toBe("p. 3");
  });
  it("won't reach into the local network", async () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "::1", "::ffff:127.0.0.1", "fe80::1", "0.0.0.0"]) expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "172.32.0.1", "2606:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
    await expect(fetchPage("http://127.0.0.1:8787/api/docs")).rejects.toThrow(/local-network/);
    await expect(fetchPage("http://[::1]/")).rejects.toThrow(/local-network/);
    await expect(fetchPage("file:///etc/passwd")).rejects.toThrow();
  });
  it("shows titles as plain text", () => expect(plainText("*In vivo*")).toBe("In vivo"));
});
