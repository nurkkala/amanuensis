import { describe, expect, it } from "vitest";
import { baseKey, cleanCsl, cleanDoi, cleanIsbn, dateText, identify, identifyAll, makeKey, markupToMarkdown, mergePapers, parseDate, parseName, plainText, sameWork, sanitizeKey, shortAuthors, uniqueKey, type Paper } from "./csl";

describe("text", () => {
  it("turns markup into Markdown and back into plain text", () => {
    const md = markupToMarkdown("The <i>E. coli</i> H<sub>2</sub>O test: p &lt; 0.05 &amp; C*-algebras, $5");
    expect(md).toBe("The *E. coli* H~2~O test: p < 0.05 & C\\*-algebras, \\$5");
    expect(plainText(md)).toBe("The E. coli H2O test: p < 0.05 & C*-algebras, $5");
  });
  it("reads doubly encoded tags", () => expect(markupToMarkdown("A &amp;lt;b thing")).toBe("A \\<b thing"));
  it("keeps snake_case and protected capitals readable", () => expect(plainText("snake_case_name by [Bayes]{.nocase}")).toBe("snake_case_name by Bayes"));
});

describe("identifiers", () => {
  it.each([
    ["10.1038/nature14539", "doi", "10.1038/nature14539"],
    ["https://doi.org/10.1016/S0140-6736(97)11096-0", "doi", "10.1016/s0140-6736(97)11096-0"],
    ["doi: 10.1038/nature14539.", "doi", "10.1038/nature14539"],
    ["https://doi.org/10.1002/%28SICI%291097-4571", "doi", "10.1002/(sici)1097-4571"],
    ["arXiv:1706.03762v7", "arxiv", "1706.03762"],
    ["https://arxiv.org/pdf/1706.03762v7.pdf", "arxiv", "1706.03762"],
    ["https://arxiv.org/abs/hep-th/9901001", "arxiv", "hep-th/9901001"],
    ["10.48550/arXiv.1706.03762", "arxiv", "1706.03762"],
    ["PMID: 26017442", "pmid", "26017442"],
    ["https://pubmed.ncbi.nlm.nih.gov/26017442/", "pmid", "26017442"],
    ["978-0-262-03561-3", "isbn", "9780262035613"],
    ["ISBN 0-262-03561-8", "isbn", "0262035618"],
    ["https://www.bipm.org/en/publications/si-brochure", "url", "https://www.bipm.org/en/publications/si-brochure"],
    ["www.nist.gov/time", "url", "https://www.nist.gov/time"],
  ])("%s", (input, kind, value) => expect(identify(input)).toEqual({ kind, value }));
  it("leaves words alone", () => {
    expect(identify("sleep and memory")).toBeNull();
    expect(identify("978-0-262-03561-4")).toBeNull(); // wrong check digit
    expect(identifyAll("deep learning 10.1038/nature14539")).toBeNull();
  });
  it("reads several at once", () => expect(identifyAll("10.1038/nature14539, arXiv:1706.03762\nPMID: 26017442")?.map((i) => i.kind)).toEqual(["doi", "arxiv", "pmid"]));
  it("reads several on one line", () => expect(identifyAll("arXiv:1706.03762, PMID: 26017442, ISBN 9780262035613")?.map((i) => i.kind)).toEqual(["arxiv", "pmid", "isbn"]));
  it("trims sentence punctuation from DOIs", () => {
    expect(cleanDoi("(see 10.1000/xyz123).")).toBe("10.1000/xyz123");
    expect(cleanIsbn("not one")).toBe("");
  });
});

describe("names and dates", () => {
  it("parses names", () => {
    expect(parseName("Ludwig van Beethoven")).toEqual({ given: "Ludwig", family: "Beethoven", "non-dropping-particle": "van" });
    expect(parseName("LeCun, Yann")).toEqual({ family: "LeCun", given: "Yann" });
    expect(parseName("King, Jr., Martin Luther")).toEqual({ family: "King", suffix: "Jr.", given: "Martin Luther" });
    expect(parseName("World Health Organization")).toEqual({ literal: "World Health Organization" });
  });
  it("shortens author lists", () => {
    expect(shortAuthors("Jane Q. Smith")).toBe("Smith");
    expect(shortAuthors([{ family: "A" }, { family: "B" }, { family: "C" }])).toBe("A, B and C");
    expect(shortAuthors([{ family: "A" }, { family: "B" }, { family: "C" }, { family: "D" }])).toBe("A et al.");
  });
  it.each([
    ["2015-05-27", "2015-05-27"],
    ["2015/05/27", "2015-05-27"],
    ["3 January 2017", "2017-01-03"],
    ["Mar 1998", "1998-03"],
    ["2015 May 28", "2015-05-28"],
    ["2019", "2019"],
    ["1998-04-22T10:00:00Z", "1998-04-22"],
  ])("reads the date %s", (input, out) => expect(dateText(parseDate(input))).toBe(out));
});

describe("citation keys", () => {
  it("are readable", () => {
    expect(baseKey({ author: [{ family: "LeCun", given: "Yann" }], issued: "2015" })).toBe("lecun2015");
    expect(baseKey({ author: [{ family: "Müller-Lüdenscheidt" }], issued: 2020 })).toBe("mullerludenscheidt2020");
    expect(baseKey({ author: [{ literal: "World Health Organization" }], issued: "2021-05-01" })).toBe("who2021");
    expect(baseKey({ title: "SI Brochure", URL: "https://www.bipm.org/x" })).toBe("bipm-brochure");
    expect(baseKey({ title: "The Go Memory Model", URL: "https://go.dev/ref/mem", issued: "2022" })).toBe("go2022");
    expect(baseKey({ author: [{ family: "王" }], title: "量子", issued: "2020" })).toBe("ref2020");
  });
  it("are unique", () => {
    expect(uniqueKey("smith2020", ["Smith2020", "smith2020a"])).toBe("smith2020b");
    expect(uniqueKey("nist-time", ["nist-time"])).toBe("nist-time2");
    expect(makeKey({ author: "Smith, J", issued: "2020" }, ["smith2020"])).toBe("smith2020a");
  });
  it("are safe for Pandoc", () => expect(sanitizeKey("Müller+2020: a.")).toBe("Muller-2020:-a"));
});

describe("duplicates", () => {
  it("match on identifiers, links and titles", () => {
    expect(sameWork({ DOI: "10.1/ABC".replace("10.1", "10.1234") }, { URL: "https://doi.org/10.1234/abc" })).toBe(true);
    expect(sameWork({ URL: "https://www.example.org/a/?utm_source=x" }, { URL: "http://example.org/a" })).toBe(true);
    expect(sameWork({ title: "Deep Learning Methods", issued: "2015" }, { title: "Deep learning: methods", issued: "2016" })).toBe(true);
    expect(sameWork({ URL: "https://arxiv.org/abs/1706.03762v2" }, { DOI: "10.48550/arxiv.1706.03762" })).toBe(true);
  });
  it("keep different works apart", () => {
    expect(sameWork({ title: "Annual report on energy", issued: "2015" }, { title: "Annual report on energy", issued: "2019" })).toBe(false);
    expect(sameWork({ title: "Introduction" }, { title: "Introduction" })).toBe(false);
    expect(sameWork({ title: "Attention in networks", author: "Smith, A" }, { title: "Attention in networks", author: "Jones, B" })).toBe(false);
  });
  it("merge search results, keeping the fullest", () => {
    const p = (csl: Paper["csl"], abstract: string, via: string): Paper => ({ csl, abstract, url: "u", via: [via] });
    const [m, ...rest] = mergePapers([
      [p({ type: "article", title: "Sleep and memory in adults", DOI: "10.1234/x" }, "", "Crossref")],
      [p({ type: "article-journal", title: "Sleep and memory in adults", DOI: "10.1234/x", volume: "3" }, "Abstract here", "PubMed")],
    ]);
    expect(rest).toEqual([]);
    expect(m).toMatchObject({ abstract: "Abstract here", via: ["Crossref", "PubMed"], csl: { type: "article-journal", volume: "3" } });
  });
});

it("cleans Crossref-style JSON", () => {
  const c = cleanCsl({ type: "journal-article", title: ["A <i>B</i>"], "container-title": ["Nature", "Nat"], DOI: "10.1234/AB", URL: "http://dx.doi.org/10.1234/ab", issued: { "date-parts": [[2015, 5]] }, "is-referenced-by-count": 4, publisher: "X" });
  expect(c).toEqual({ type: "article-journal", title: "A *B*", "container-title": "Nature", DOI: "10.1234/ab", issued: { "date-parts": [[2015, 5]] }, publisher: "X" });
});
