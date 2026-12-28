import { describe, expect, it } from "vitest";
import { joinFrontMatter, referenceFromSource, splitFrontMatter } from "./doc";

const FILE = `---
# Set by the journal
title: "Timing attacks"
author:
  - name: A. Author
    affiliation: Uni
date: 2024-03-01
bibliography: refs.bib   # keep me
tags: [a, b]

audience: engineers
references:
- id: kocher1996
  type: paper-conference
  author:
  - family: Kocher
    given: Paul C.
  issued:
    date-parts:
    - [1996, 8]
  container-title: CRYPTO '96
  title: 'Timing Attacks'
  DOI: 10.1007/3-540-68697-5_9
- id: 2020note
  url: https://x.y
  title: A note
  year: 2020
header-includes: |
  \\usepackage{x}

  \\foo
---

# Body
`;

const edit = (file: string, f: (m: ReturnType<typeof splitFrontMatter>["meta"]) => object) => {
  const { meta, body } = splitFrontMatter(file);
  return joinFrontMatter({ ...meta, ...f(meta) }, body);
};

describe("front matter", () => {
  it("is byte-identical when nothing changed", () => {
    for (const f of [
      FILE, FILE.replace(/\n/g, "\r\n"), `\ufeff${FILE}`, "# No front matter\n", "", "text", "---\n---\nx\n", "---\ntitle: x\n...\nBody", "---\ntitle: x\n---", "---\ntitle: 2024\n---\n\nx\n",
      "---\n\nA rule first.\n\n---\n", "---\ntitle: [broken\nauthor: x\n---\n\nBody\n", "---\n- a\n- b\n---\n\nBody\n", "---\ntitle: a\ntitle: b\n---\n\nBody\n", "---\n{title: x, tags: [a]}\n---\n",
    ])
      expect(edit(f, () => ({})), f).toBe(f);
  });

  it("shows structured names and dates as text", () => {
    const { meta } = splitFrontMatter(FILE);
    expect(meta.references[0]).toMatchObject({ id: "kocher1996", author: "Paul C. Kocher", issued: "1996-08" });
    expect(meta.references[0].csl).toMatchObject({ type: "paper-conference", DOI: "10.1007/3-540-68697-5_9", "container-title": "CRYPTO '96" });
    expect(meta.references[1].URL).toBe("https://x.y");
  });

  it("changes only the field that was edited", () => {
    expect(edit(FILE, () => ({ title: "New: title" }))).toBe(FILE.replace('title: "Timing attacks"', 'title: "New: title"'));
    expect(edit(FILE, () => ({ audience: "" }))).toBe(FILE.replace("audience: engineers\n", ""));
    expect(edit(FILE, () => ({ purpose: "Why" }))).toBe(FILE.replace("  \\foo\n---", "  \\foo\npurpose: Why\n---"));
    expect(edit(FILE, (m) => ({ references: [...m.references].slice(1) }))).toBe(FILE.replace(/- id: kocher[\s\S]*?(?=- id: 2020)/, ""));
  });

  it("adds a reference without touching the others", () => {
    const out = edit(FILE, (m) => ({ references: [...m.references, { ...referenceFromSource({ title: "Clocks", url: "https://man7.org/c", quote: "", stance: "context" }, m.references), accessed: "2026-01-02" }] }));
    expect(out).toBe(FILE.replace("  year: 2020\n", "  year: 2020\n- id: man7-clocks\n  type: webpage\n  title: Clocks\n  URL: https://man7.org/c\n  accessed:\n    date-parts:\n      - - 2026\n        - 1\n        - 2\n"));
  });

  it("editing one field of a reference keeps its others", () => {
    const text = edit(FILE, (m) => ({ references: m.references.map((r, i) => (i ? r : { ...r, title: "TA" })) }));
    expect(text).toBe(FILE.replace("title: 'Timing Attacks'", "title: TA"));
    const out = splitFrontMatter(text);
    expect(out.meta.references[0].title).toBe("TA");
    expect(out.meta.references[0].csl).toEqual({ ...splitFrontMatter(FILE).meta.references[0].csl, title: "TA" });
    const renamed = splitFrontMatter(edit(FILE, (m) => ({ references: m.references.map((r, i) => (i ? r : { ...r, author: "Kocher" })) })));
    expect(renamed.meta.references[0]).toMatchObject({ author: "Kocher", issued: "1996-08" });
    expect(renamed.meta.references[0].csl).toMatchObject({ DOI: "10.1007/3-540-68697-5_9" });
  });

  it("never replaces front matter it can't read", () => {
    const broken = "---\ntitle: [broken\nauthor: x\n---\n\nBody\n";
    expect(splitFrontMatter(broken).meta.source?.error).toBeTruthy();
    expect(edit(broken, () => ({ title: "New" }))).toBe(broken);
  });

  it("adds front matter to a file without any only when it is needed", () => {
    expect(edit("# Hi\n", () => ({ title: "T" }))).toBe("---\ntitle: T\n---\n\n# Hi\n");
    expect(joinFrontMatter({ title: "", mode: "general", purpose: "", audience: "", styleNotes: "", references: [] }, "Hi")).toBe("---\ntitle: Untitled\nmode: general\n---\n\nHi\n");
  });

  it("saving again changes nothing more", () => {
    const once = edit(FILE, (m) => ({ title: "X", references: m.references.map((r) => ({ ...r, note: "n" })) }));
    expect(edit(once, () => ({}))).toBe(once);
  });
});
