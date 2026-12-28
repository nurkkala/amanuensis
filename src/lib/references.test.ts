import { describe, expect, it } from "vitest";
import { keysIn, markdownKeys, nodeKeys, sentenceAround } from "./citations";
import { joinFrontMatter, splitFrontMatter } from "./doc";
import { mergeReference, referenceFromCsl, referenceToCsl } from "./reference";

describe("references in front matter", () => {
  const md = `---
title: T
mode: scientific
references:
  - id: bipm-si
    type: webpage
    title: "The SI: a brochure"
    URL: https://www.bipm.org/en/x
    author: Jane Smith
    accessed: 2026-12-27
  - id: lecun2015
    type: article-journal
    title: "Deep *learning* by [Bayes]{.nocase}"
    author:
      - family: LeCun
        given: Yann
    issued:
      date-parts:
        - - 2015
          - 5
    volume: 521
    DOI: 10.1038/nature14539
    custom-field: kept
---

Body [@lecun2015].
`;
  const { meta, body } = splitFrontMatter(md);
  it("shows readable values", () => {
    expect(meta.references[0]).toMatchObject({ id: "bipm-si", title: "The SI: a brochure", author: "Jane Smith", accessed: "2026-12-27", URL: "https://www.bipm.org/en/x" });
    expect(meta.references[1]).toMatchObject({ title: "Deep learning by Bayes", author: "Yann LeCun", issued: "2015-05", URL: "https://doi.org/10.1038/nature14539" });
  });
  it("saves untouched entries unchanged, unknown fields included", () => {
    const again = splitFrontMatter(joinFrontMatter(meta, body)).meta.references.map((r) => r.csl);
    expect(again).toEqual(meta.references.map((r) => r.csl));
    expect(again[1]).toMatchObject({ "custom-field": "kept", volume: 521 });
  });
  it("writes changes made to the simple fields", () => {
    const c = referenceToCsl({ ...meta.references[1], title: "C* now", issued: "2016", note: "" });
    expect(c).toMatchObject({ title: "C\\* now", issued: { "date-parts": [[2016]] }, "custom-field": "kept" });
    expect("URL" in c).toBe(false);
  });
  it("accepts simple references made elsewhere", () => {
    const c = referenceToCsl({ id: "a", title: "A_b *c*", URL: "https://e.org/~u", author: "Ann Lee and Bo Ray", issued: "", accessed: "2026-01-02", note: "" });
    expect(c).toEqual({ id: "a", type: "webpage", title: "A_b \\*c\\*", URL: "https://e.org/\\~u", author: [{ family: "Lee", given: "Ann" }, { family: "Ray", given: "Bo" }], accessed: { "date-parts": [[2026, 1, 2]] } });
    expect(referenceFromCsl(c)).toMatchObject({ title: "A_b *c*", URL: "https://e.org/~u" });
  });
});

describe("adding references", () => {
  const refs = [referenceFromCsl({ id: "doi-deep", type: "webpage", title: "Deep learning", URL: "https://doi.org/10.1038/nature14539" })];
  it("fills in a bare link and keeps its key", () => {
    const r = mergeReference(refs, { type: "article-journal", title: "Deep learning", author: [{ family: "LeCun" }], DOI: "10.1038/nature14539", abstract: "long" });
    expect(r.added.how).toBe("updated");
    expect(r.refs).toHaveLength(1);
    expect(r.refs[0].csl).toMatchObject({ id: "doi-deep", type: "article-journal" });
    expect(r.refs[0].csl).not.toHaveProperty("abstract");
    expect(mergeReference(r.refs, { title: "x", DOI: "10.1038/NATURE14539" }).added.how).toBe("existing");
  });
  it("keeps an imported key, or makes one", () => {
    expect(mergeReference(refs, { id: "Smith:2020", title: "Another" }).added.ref.id).toBe("Smith:2020");
    expect(mergeReference(refs, { id: "doi-deep", title: "Another" }).added.ref.id).toBe("doi-deep2");
    expect(mergeReference(refs, { title: "Another", author: "Jane Doe", issued: "2001" }).added.ref.id).toBe("doe2001");
  });
});

describe("citations in the text", () => {
  it("finds keys in any Pandoc form", () => {
    expect(keysIn("[see @a, p. 4; -@b:c.d; @fig:x]")).toEqual(["a", "b:c.d"]);
    expect(keysIn("mail me@home.org")).toEqual([]);
    expect(nodeKeys({ key: "bipm-si" })).toEqual(["bipm-si"]);
    expect(nodeKeys({ key: "a", raw: "[see @a; @b]" })).toEqual(["a", "b"]);
    expect(nodeKeys({ items: [{ id: "a", locator: "p. 4" }, { id: "b" }] })).toEqual(["a", "b"]);
    expect(markdownKeys("A [@a]. `[@no]`\n\n```\n[@no2]\n```\n[^1]: Note [see @c, p. 3]. <!-- [@no3] --> [x@y](http://z)")).toEqual(["a", "c"]);
  });
  const sentence = (t: string, cite: string) => {
    const at = t.indexOf(cite);
    const { from, to } = sentenceAround(t, at, at + cite.length);
    return t.slice(from, to).trim();
  };
  it("finds the sentence a citation belongs to", () => {
    const t = "First one here. Smith et al. found e.g. 3.5 mg helps [@a], and more. It works. [@b] Next J. Doe said no [@c]!";
    expect(sentence(t, "[@a]")).toBe("Smith et al. found e.g. 3.5 mg helps [@a], and more.");
    expect(sentence(t, "[@b]")).toBe("It works. [@b]");
    expect(sentence(t, "[@c]")).toBe("Next J. Doe said no [@c]!");
    expect(sentence("One.\nTwo items [@z]\nThree.", "[@z]")).toBe("Two items [@z]");
  });
});
