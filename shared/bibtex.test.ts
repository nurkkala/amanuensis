import { describe, expect, it } from "vitest";
import { detectFormat, latexToText, parseBibliography, parseBibtex, parseRis, toBibtex } from "./bibtex";

const BIB = String.raw`
Some preamble text.
@string{nat = "Nature"}
@comment{ @article{hidden, title={No}} }
@article{lecun2015deep,
  title = {{Deep Learning} for {DNA} and {B}ayesian $\alpha$-models: 50\% of \emph{E. coli}},
  author = {LeCun, Yann and Bengio, Yoshua and {The ATLAS Collaboration} and others},
  journal = nat, volume = 521, number = "7553", pages = {436--444},
  year = 2015, month = may, day = {28},
  doi = {https://doi.org/10.1038/NATURE14539},
}
@inproceedings{erdos,
  author = "Erd{\H o}s, P{\'a}l and G{\"o}del, Kurt and \c{C}elik, \v{S}. and Mart\'{\i}nez, J. and van der Berg, {\O}ystein",
  title = "On the {TCP/IP} model",
  booktitle = {Proc. of \textit{SIGCOMM} \& Friends},
  year = {1999}
}
@misc{vaswani, title={Attention Is All You Need}, author={Ashish Vaswani}, year={2017}, eprint={1706.03762}, archivePrefix={arXiv}, primaryClass={cs.CL}}
@online{go, title={Go}, url={https://go.dev/a\_b?x=1\%20y}, urldate={2024-02-01}, organization={Google}}
@phdthesis(x1, title = {A Thesis}, author = {Doe, Jane}, school = {MIT}, year = {2001})
@article{broken, title = {Unclosed, year = 2003
@book{last, title={Last One}, publisher={P}, year={2004}}
`;

describe("BibTeX", () => {
  const items = parseBibtex(BIB);
  const get = (id: string) => items.find((i) => i.id === id)!;
  it("reads an article", () => {
    expect(get("lecun2015deep")).toMatchObject({
      type: "article-journal",
      title: String.raw`[Deep Learning]{.nocase} for DNA and [Bayesian]{.nocase} $\alpha$-models: 50% of *E. coli*`,
      author: [{ family: "LeCun", given: "Yann" }, { family: "Bengio", given: "Yoshua" }, { literal: "The ATLAS Collaboration" }],
      "container-title": "Nature",
      volume: "521",
      issue: "7553",
      page: "436-444",
      issued: { "date-parts": [[2015, 5, 28]] },
      DOI: "10.1038/nature14539",
    });
  });
  it("reads LaTeX accents", () => {
    expect(get("erdos").author).toEqual([
      { family: "Erdős", given: "Pál" },
      { family: "Gödel", given: "Kurt" },
      { family: "Çelik", given: "Š." },
      { family: "Martínez", given: "J." },
      { family: "Berg", given: "Øystein", "non-dropping-particle": "van der" },
    ]);
    expect(get("erdos")["container-title"]).toBe("Proc. of *SIGCOMM* & Friends");
    expect(latexToText('Stra{\\ss}e na\\"{\\i}ve \\L{}\\\'od\\\'z --- ``quoted\'\'')).toBe("Straße naïve Łódź — “quoted”");
  });
  it("reads arXiv, web and thesis entries", () => {
    expect(get("vaswani")).toMatchObject({ type: "article", number: "arXiv:1706.03762", URL: "https://arxiv.org/abs/1706.03762" });
    expect(get("go")).toMatchObject({ type: "webpage", URL: "https://go.dev/a_b?x=1%20y", accessed: { "date-parts": [[2024, 2, 1]] } });
    expect(get("x1")).toMatchObject({ type: "thesis", genre: "PhD thesis", publisher: "MIT" });
  });
  it("skips comments and survives a broken entry", () => {
    expect(items.some((i) => i.id === "hidden")).toBe(false);
    expect(get("last").title).toBe("Last One");
  });
  it("round-trips", () => {
    for (const id of ["lecun2015deep", "erdos", "x1", "last"]) {
      const again = parseBibtex(toBibtex(get(id), id))[0];
      const { genre: _g, ...want } = get(id);
      expect(again).toMatchObject(want);
    }
    expect(toBibtex(get("vaswani"), "v")).toContain("eprint = {1706.03762}");
  });
});

describe("RIS", () => {
  const RIS = "TY  - JOUR\r\nAU  - LeCun, Yann\r\nAU  - Bengio, Yoshua\r\nPY  - 2015\r\nDA  - 2015/05/01\r\nTI  - Deep learning\r\nJO  - Nature\r\nSP  - 436\r\nEP  - 444\r\nVL  - 521\r\nIS  - 7553\r\nAB  - First line\r\ncontinued here.\r\nUR  - https://doi.org/10.1038/nature14539\r\nDO  - 10.1038/nature14539\r\nID  - LeCun2015\r\nER  - \r\n\r\nTY  - BOOK\nTI  - Second\nA1  - Doe, Jane\nPY  - 2001///\nPB  - MIT Press\nER  - ";
  it("reads several entries", () => {
    const [a, b] = parseRis(RIS);
    expect(a).toEqual({ id: "LeCun2015", type: "article-journal", title: "Deep learning", author: [{ family: "LeCun", given: "Yann" }, { family: "Bengio", given: "Yoshua" }], issued: { "date-parts": [[2015, 5, 1]] }, "container-title": "Nature", volume: "521", issue: "7553", page: "436-444", DOI: "10.1038/nature14539", abstract: "First line continued here." });
    expect(b).toMatchObject({ type: "book", title: "Second", publisher: "MIT Press", issued: { "date-parts": [[2001]] } });
  });
});

describe("any format", () => {
  it("is recognised", () => {
    expect(detectFormat("@article{a, title={x}}")).toBe("bibtex");
    expect(detectFormat("TY  - JOUR\nTI  - x\nER  - ")).toBe("ris");
    expect(detectFormat('[{"id":"a","title":"x"}]')).toBe("csl-json");
    expect(detectFormat("email me @ home (please)")).toBeNull();
    expect(detectFormat("10.1038/nature14539")).toBeNull();
  });
  it("reads CSL-JSON, keeping only keys worth keeping", () => {
    const [a, b] = parseBibliography('{"items":[{"id":"http://zotero.org/users/1/items/AB","type":"book","title":"X & Y"},{"id":"smith2020","title":"Z","issued":{"raw":"2020-01-02"}}]}');
    expect(a).toEqual({ type: "book", title: "X & Y" });
    expect(b).toMatchObject({ id: "smith2020", issued: { "date-parts": [[2020, 1, 2]] } });
  });
});
