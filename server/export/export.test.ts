import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { partLevels } from "../../shared/curriculum.js";
import { diagramKey, ExportOptionsSchema, type ExportOptions } from "../../shared/export.js";
import { splitDocument, toCsl } from "./frontmatter.js";
import { setMath } from "./html.js";
import { fetchImage, identify, isPrivateAddress, readLocalImage } from "./images.js";
import { ASSETS, checkStyle, checkTemplate, listStyles, styleFile } from "./library.js";
import { choosePdfEngine, exportDocument, fileName, inspect, nameHeadings, readArgs, READER, stripNotes, writeArgs } from "./pipeline.js";
import { sanitiseSvg, svgSize } from "./svg.js";
import { chromeArgs, findPandoc, pandocTooOld } from "./tools.js";
import { readWarnings } from "./warnings.js";
import { readZip, writeZip } from "./zip.js";

const pandoc = await findPandoc();
const withPandoc = describe.skipIf(!pandoc || pandoc.tooOld);
it("knows which Pandoc releases are too old", () => {
  expect(["2.19", "3.1.3", "3.6", "0"].every(pandocTooOld)).toBe(true);
  expect(["3.6.1", "3.6.1.1", "3.7", "3.15", "4.0"].some(pandocTooOld)).toBe(false);
});
const options = (o: Partial<ExportOptions> = {}) => ExportOptionsSchema.parse(o);
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

let docsDir: string;
beforeAll(() => {
  docsDir = mkdtempSync(path.join(os.tmpdir(), "amanuensis-test-"));
  mkdirSync(path.join(docsDir, "assets/doc"), { recursive: true });
  mkdirSync(path.join(docsDir, "assets/other"), { recursive: true });
  writeFileSync(path.join(docsDir, "assets/doc/a.png"), PNG);
  writeFileSync(path.join(docsDir, "assets/other/b.png"), PNG);
  writeFileSync(path.join(docsDir, "assets/doc/fake.png"), "TOP SECRET");
  writeFileSync(path.join(docsDir, "secret.md"), "TOP SECRET");
  symlinkSync(path.join(docsDir, "assets/other/b.png"), path.join(docsDir, "assets/doc/link.png"));
});
afterAll(() => rmSync(docsDir, { recursive: true, force: true }));

const make = (markdown: string, o: Partial<ExportOptions> = {}, diagrams: Record<string, string> = {}) => exportDocument({ docId: "doc", docsDir, markdown, options: options(o), diagrams });
const text = async (markdown: string, o: Partial<ExportOptions> = {}) => (await make(markdown, { format: "html", ...o })).data.toString().replace(/<style>[\s\S]*?<\/style>/, "");

describe("arguments", () => {
  it("reads and writes sandboxed, with raw code and metadata off", () => {
    expect(readArgs("input.md")).toContain("--sandbox");
    for (const off of ["yaml_metadata_block", "raw_tex", "raw_attribute"]) expect(READER).toContain(`-${off}`);
    for (const target of ["docx", "html", "latex", "typst", "plain"] as const) expect(writeArgs(target, "o", options(), { cite: true })).toContain("--sandbox");
  });
  it("resolves cross-references before citations, and media after", () => {
    const args = writeArgs("docx", "o.docx", options({ style: "ieee" }), { cite: true });
    const at = (s: string) => args.findIndex((a) => a.includes(s));
    expect(at("crossref.lua")).toBeLessThan(at("--citeproc"));
    expect(args).toContain(`--csl=${styleFile("ieee")}`);
  });
  it("leaves citeproc out when nothing is cited", () => {
    expect(writeArgs("html", "o", options(), { cite: false })).not.toContain("--citeproc");
  });
  it("turns options into flags", () => {
    const args = writeArgs("latex", "o", options({ toc: true, numbered: true, paper: "a4" }), { cite: false });
    expect(args).toEqual(expect.arrayContaining(["--toc", "--number-sections", "--variable=papersize:a4"]));
  });
  it("ignores option values it doesn't know", () => {
    expect(options({ format: "exe" as never, look: "../../x" as never })).toMatchObject({ format: "docx", look: "clean" });
    expect(styleFile("../../../etc/passwd")).toBe(styleFile("apa"));
    expect(styleFile("constructor")).toBe(styleFile("apa"));
  });
  it("keeps Chrome offline and in its own profile", () => {
    const args = chromeArgs("/tmp/p", [], "file:///x");
    expect(args).toContain("--host-resolver-rules=MAP * ~NOTFOUND");
    expect(args).toContain("--user-data-dir=/tmp/p");
  });
  it("picks the wanted PDF engine when it's there", () => {
    expect(choosePdfEngine("auto", ["typst", "chrome"])).toBe("typst");
    expect(choosePdfEngine("chrome", ["typst", "chrome"])).toBe("chrome");
    expect(choosePdfEngine("xelatex", ["chrome"])).toBe("chrome");
    expect(choosePdfEngine("auto", [])).toBeNull();
  });
});

describe("file names", () => {
  it("keeps the title readable and safe", () => {
    expect(fileName("Report: A/B testing?", "doc", "pdf")).toBe("Report A B testing.pdf");
    expect(fileName("../../etc", "doc", "pdf")).toBe("etc.pdf");
    expect(fileName("  ", "my-doc", "docx")).toBe("my-doc.docx");
    expect(fileName("Über größe", "x", "md")).toBe("Über größe.md");
  });
});

describe("front matter", () => {
  it("takes only the fields it knows", () => {
    const { front, body } = splitDocument("---\ntitle: T\nauthor: [A, {name: B}]\nbibliography: /etc/passwd\nlang: ../x\n---\n\nHello");
    expect(front).toMatchObject({ title: "T", authors: ["A", "B"], lang: "", broken: false });
    expect(JSON.stringify(front)).not.toContain("passwd");
    expect(body.trim()).toBe("Hello");
  });
  it("copes with broken YAML and none", () => {
    expect(splitDocument("---\ntitle: [\n---\nx").front.broken).toBe(true);
    expect(splitDocument("Just text\n---\nmore").body).toBe("Just text\n---\nmore");
  });
  it("turns the app's plain references into CSL", () => {
    expect(toCsl({ id: "k", title: "T", author: "Knuth, Donald; World Health Organization", issued: "1984-05", accessed: 2026 })).toEqual({
      id: "k",
      type: "webpage",
      title: "T",
      author: [{ family: "Knuth", given: "Donald" }, { literal: "World Health Organization" }],
      issued: { "date-parts": [[1984, 5]] },
      accessed: { "date-parts": [[2026]] },
    });
  });
  it("keeps full CSL references", () => {
    const ref = { id: "k", type: "book", author: [{ family: "A", given: "B" }], issued: { "date-parts": [[2020, 1, 2]] }, DOI: "10.1/x" };
    expect(toCsl(ref)).toEqual(ref);
  });
});

describe("images", () => {
  it("reads only from the document's own folder", async () => {
    expect((await readLocalImage("assets/doc/a.png", docsDir, "doc")).type).toBe("png");
    expect((await readLocalImage("./assets/doc/a%2Epng", docsDir, "doc")).type).toBe("png");
    for (const bad of ["assets/other/b.png", "assets/doc/../other/b.png", "assets/doc/%2e%2e/other/b.png", "assets/doc/link.png", "/etc/passwd", "secret.md", "assets/doc"]) await expect(readLocalImage(bad, docsDir, "doc"), bad).rejects.toThrow("own images folder");
    await expect(readLocalImage("assets/doc/none.png", docsDir, "doc")).rejects.toThrow("missing");
    await expect(readLocalImage("assets/doc/fake.png", docsDir, "doc")).rejects.toThrow("image type");
  });
  it("won't fetch from this machine or network", async () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "::1", "fd00::1", "::ffff:127.0.0.1", "0.0.0.0"]) expect(isPrivateAddress(ip), ip).toBe(true);
    expect(isPrivateAddress("93.184.215.14")).toBe(false);
    for (const url of ["http://127.0.0.1:8787/x.png", "http://[::1]/x.png", "http://localhost/x.png", "http://2130706433/x.png"]) await expect(fetchImage(url), url).rejects.toThrow("private network");
    await expect(fetchImage("file:///etc/passwd")).rejects.toThrow("only web addresses");
  });
  it("goes by an image's content", () => {
    expect(identify(PNG)?.type).toBe("png");
    expect(identify(Buffer.from("<html></html>"))).toBeNull();
  });
});

describe("SVG", () => {
  it("removes everything active", () => {
    const svg = sanitiseSvg(
      `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg viewBox="0 0 10 20" onload="a()"><script>alert(1)</script><style>@import url(http://e.x/a.css); .a{fill:url(http://e.x/b)} .b{fill:url(#g)}</style><image href="file:///etc/passwd"/><image href="http://e.x/i.png"/><a xlink:href="javascript:alert(1)"><text>Hi &amp; bye</text></a><foreignObject><div onclick="x()">Label<br></div><iframe src="x">no</iframe></foreignObject><use href="#g"/></svg>`,
    )!;
    expect(svg).not.toMatch(/script|alert|onload|onclick|passwd|http:\/\/e\.x|import|iframe|javascript|ENTITY/i);
    expect(svg).toContain("Hi &amp; bye");
    expect(svg).toContain("Label<br/>");
    expect(svg).toContain("url(#g)");
    expect(svg).toContain('href="#g"');
  });
  it("closes what was left open, and rejects what isn't SVG", () => {
    expect(sanitiseSvg("<svg><g><rect/>")).toBe('<svg xmlns="http://www.w3.org/2000/svg"><g><rect/></g></svg>');
    expect(sanitiseSvg("hello")).toBeNull();
  });
  it("finds the natural size", () => {
    expect(svgSize('<svg width="100%" viewBox="0 0 300 100">')).toEqual({ width: 300, height: 100 });
    expect(svgSize('<svg width="150" viewBox="0 0 300 100">')).toEqual({ width: 150, height: 50 });
  });
});

describe("styles and templates", () => {
  it("ships its styles with their licence", () => {
    for (const s of listStyles().filter((s) => !s.own)) expect(() => checkStyle(execFileSync("cat", [styleFile(s.id)]).toString())).not.toThrow();
    expect(readdirSync(path.join(ASSETS, "csl"))).toContain("NOTICE.md");
  });
  it("explains what's wrong with a file", () => {
    expect(() => checkStyle("hello")).toThrow("isn't a citation style");
    expect(() => checkStyle('<style xmlns="http://purl.org/net/xbiblio/csl"><link href="http://www.zotero.org/styles/nature" rel="independent-parent"/></style>')).toThrow("“nature”");
    expect(() => checkTemplate(Buffer.from("hello"))).toThrow("isn't a Word document");
    expect(() => checkTemplate(writeZip([["a.txt", "x"]]))).toThrow("isn't a Word document");
  });
  it("reads back the ZIP files it writes", () => {
    const files = readZip(writeZip([["a.txt", "hello"], ["dir/é.bin", PNG]]));
    expect(files.get("a.txt")!.toString()).toBe("hello");
    expect(files.get("dir/é.bin")).toEqual(PNG);
  });
});

describe("warnings", () => {
  it("puts Pandoc's messages in plain words", () => {
    const w = readWarnings("[WARNING] Citeproc: citation smith not found\n[WARNING] Citeproc: citation smith not found\n[WARNING] Could not convert TeX math \n  \\foo\n  , rendering as TeX:\n  \\foo\n      ^\n  unexpected control sequence \\foo\n  expecting x\n[AMANUENSIS] missing-label\tfig:x\n");
    expect(w.map((x) => x.kind)).toEqual(["citation", "math", "reference"]);
    expect(w[0].message).toContain("“smith”");
    expect(w[1].detail).toBe("\\foo (unexpected control sequence \\foo)");
  });
});

describe("the document at a glance", () => {
  it("finds citations, notes and web images", () => {
    expect(inspect("See [@fig:a].\n\n`[@code]` and me@example.com").citations).toBe(false);
    expect(inspect("As shown [see @smith, p. 3].").citations).toBe(true);
    expect(inspect("![x](https://e.org/a.png)\n<!-- intent: y -->")).toMatchObject({ remoteImageHosts: ["e.org"], sectionNotes: 1 });
  });
  it("strips purpose notes, except in code", () => {
    expect(stripNotes("## A\n\n<!-- intent: secret -->\n\nText\n\n```\n<!-- intent: shown -->\n```\n")).toBe("## A\n\nText\n\n```\n<!-- intent: shown -->\n```\n");
  });
});

describe("equations", () => {
  it("sets good ones and shows the source of bad ones", () => {
    const r = setMath('<span\nclass="math inline">x &lt; y</span> <span class="math display">\\nope{&lt;b&gt;}</span>');
    expect(r.html).toContain("katex-html");
    expect(r.html).toContain("<code>\\nope{&lt;b&gt;}</code>");
    expect(r.warnings).toHaveLength(1);
  });
});

withPandoc("the cross-reference filter", () => {
  const filter = (markdown: string, to: string, extra: string[] = []) => execFileSync(pandoc!.file, ["-f", "markdown", "-t", to, "--wrap=none", `--lua-filter=${path.join(ASSETS, "crossref.lua")}`, ...extra], { input: markdown, stdio: ["pipe", "pipe", "ignore"] }).toString();
  const DOC = "See [@fig:b; @fig:a] and [@tbl:t]; [see @eq:e, below]; [-@fig:a].\n\n![One](a.png){#fig:a}\n\n![Two](b.png){#fig:b}\n\n$$x$$ {#eq:e}\n\n| a |\n|---|\n| 1 |\n\n: Cap {#tbl:t}\n";
  it("numbers and links in HTML", () => {
    const html = filter(DOC, "html");
    expect(html).toContain('Figures <a href="#fig:b" class="xref">2</a> and <a href="#fig:a" class="xref">1</a>'.replace(" <a", "\u00a0<a"));
    expect(html).toContain('see <a href="#eq:e" class="xref">Equation\u00a0(1)</a>, below');
    expect(html).toContain("Figure\u00a02:</span> Two");
    expect(html).toContain("Table\u00a01:</span> Cap");
    expect(html).toContain('id="eq:e"');
    expect(html).toContain("(1)</span>");
  });
  it("uses LaTeX's own numbers", () => {
    const tex = filter(DOC, "latex");
    expect(tex).toContain("Figures~\\ref{fig:b} and \\ref{fig:a}");
    expect(tex).toContain("\\begin{equation}\\label{eq:e}");
    expect(tex).toContain("\\caption{One}\\label{fig:a}");
  });
  it("works in plain text and Typst", () => {
    expect(filter(DOC, "plain")).toContain("[Figure 1: One]".replace("e 1", "e\u00a01"));
    expect(filter(DOC, "typst")).toContain("#link(<tbl:t>)[Table~1]");
  });
  it("uses section numbers when there are some, and titles when not", () => {
    const md = "# A\n\n## B {#sec:b}\n\n[@sec:b], [@sec:a]\n";
    expect(filter(md, "html", ["-M", "am-number-sections=true"])).toMatch(/Section\u00a01\.1<\/a>, <a href="#a" class="xref">Section\u00a01</);
    expect(filter(md, "html")).toContain('“<a href="#sec:b" class="xref">B</a>”');
  });
  it("leaves real citations for citeproc, and marks missing labels", () => {
    const native = filter("[@fig:gone] [@smith; @fig:a]\n\n![x](a.png){#fig:a}\n", "native");
    expect(native).toContain("??");
    expect(native).toMatch(/citationId = "smith"/);
    expect(native).not.toMatch(/citationId = "fig:a"/);
  });
});

withPandoc("exports", () => {
  it("makes a Word file with real headings, equations, captions, an image and references", async () => {
    const md =
      "---\ntitle: T\nreferences:\n  - {id: k, title: A paper, author: 'Knuth, D.', issued: '1984'}\n---\n\n## Head\n\nCite [@k] and [@eq:e].\n\n![Plot](assets/doc/a.png){#fig:p}\n\n$$E=mc^2$$ {#eq:e}\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n: Tab {#tbl:t}\n";
    const out = await make(md, { format: "docx" });
    expect(out.name).toBe("T.docx");
    expect(out.warnings).toEqual([]);
    const files = readZip(out.data);
    const xml = files.get("word/document.xml")!.toString();
    expect(xml).toContain('w:val="Heading1"');
    expect(xml).toContain("<m:oMath>");
    expect(xml).toContain('<w:tblStyle w:val="Equation"');
    expect(xml).toContain("SEQ Figure");
    expect(xml).toContain("SEQ Table");
    expect(xml).toContain('w:val="Bibliography"');
    expect(xml).toContain("(Knuth, 1984)");
    expect(xml).not.toContain("base64");
    expect([...files.keys()].some((f) => /^word\/media\/.*\.png$/.test(f))).toBe(true);
    expect(files.has("word/footer1.xml")).toBe(true);
  });
  it("changes the paper of a built-in look", async () => {
    const page = async (paper: "letter" | "a4") => readZip((await make("Hi", { format: "docx", paper })).data).get("word/document.xml")!.toString().match(/<w:pgSz [^>]*>/)![0];
    expect(await page("letter")).toContain('w:w="12240"');
    expect(await page("a4")).toContain('w:w="11906"');
  });
  it("hides purpose notes unless asked", async () => {
    const md = "## A\n\n<!-- intent: secret plan -->\n\nText <!-- other --> here";
    expect(await text(md)).not.toMatch(/secret plan|other/);
    expect(await text(md, { notes: true })).toContain("secret plan");
  });
  it("won't let a document read files, run filters or add scripts", async () => {
    const md = [
      "---\ntitle: T\nfilters: [evil.lua]\nbibliography: /etc/passwd\ncss: file:///etc/passwd\nheader-includes: '<script>alert(1)</script>'\n---\n",
      "---\nbibliography: /etc/passwd\ntitle: second\n---\n",
      "![x](../secret.md) ![y](/etc/passwd) ![z](file:///etc/passwd) ![w](assets/doc/link.png)\n",
      '<script>alert(1)</script>\n\n<iframe src="/etc/passwd"></iframe>\n\n<img src=x onerror=alert(1)>\n',
      "[a](javascript:alert(1)) [b](JaVaScRiPt:alert(1)) [c]{onclick=alert(1)} [d](data:text/html,x)\n",
      "```{=html}\n<script>alert(2)</script>\n```\n",
      "$\\input{/etc/passwd}$\n",
    ].join("\n");
    const out = await make(md, { format: "html" });
    const html = out.data.toString();
    expect(html).not.toMatch(/root:|TOP SECRET/);
    const body = html.slice(html.indexOf("<body>"));
    expect(body).not.toMatch(/<script|<iframe|\son\w+=|href="(javascript|data)/i);
    expect(html).toContain("default-src 'none'");
    expect(body).not.toMatch(/<(img|link)[^>]*(src|href)="(?!data:)/);
    expect(out.warnings.filter((w) => w.kind === "image").length).toBeGreaterThanOrEqual(4);
  });
  it("never loads anything from the web in HTML", async () => {
    const html = (await make("$x^2$\n\n```js\nlet a\n```", { format: "html" })).data.toString();
    expect(html).not.toMatch(/(src|href)="?https?:|url\((?!data:)|@import/);
    expect(html).toContain("katex-html");
  });
  it("shows a web image as a link when it isn't to be downloaded", async () => {
    const out = await make("![Pic](https://example.org/a.png)", { format: "html", remoteImages: false });
    expect(out.data.toString()).toContain('<a href="https://example.org/a.png">Pic</a>');
    expect(out.warnings[0].message).toContain("shown as a link");
  });
  it("uses the diagrams it's given", async () => {
    const source = "graph TD; A-->B";
    const md = `\`\`\`{.mermaid #fig:d caption="Flow"}\n${source}\n\`\`\`\n\n[@fig:d]\n\n\`\`\`mermaid\nother\n\`\`\`\n`;
    const html = (await make(md, { format: "html" }, { [await diagramKey(source)]: '<svg viewBox="0 0 96 96" onload="x()"><rect/></svg>' })).data.toString();
    const svg = Buffer.from(html.match(/data:image\/svg\+xml;base64,([^"]+)/)![1], "base64").toString();
    expect(svg).toContain("<rect/>");
    expect(svg).not.toContain("onload");
    expect(html).toContain("Figure\u00a01:</span> Flow");
    expect(html).toContain(">other</");
  });
  it("puts LaTeX images beside the source", async () => {
    const out = await make("---\ntitle: T\n---\n![P](assets/doc/a.png)", { format: "latex" });
    expect(out.name).toBe("T.zip");
    expect([...readZip(out.data).keys()]).toEqual(["T.tex", "media/image1.png"]);
  });
  it("cleans up after itself, even when it fails", async () => {
    // A temporary folder of its own, as other tests export at the same time.
    const own = mkdtempSync(path.join(os.tmpdir(), "amanuensis-test-"));
    vi.stubEnv("TMPDIR", own);
    const ctl = new AbortController();
    ctl.abort();
    await expect(exportDocument({ docId: "doc", docsDir, markdown: "x", options: options({ format: "html" }), signal: ctl.signal })).rejects.toThrow("Cancelled");
    await make("x", { format: "text" });
    expect(readdirSync(own)).toEqual([]);
    vi.unstubAllEnvs();
    rmSync(own, { recursive: true });
  });
});

describe("the parts of curriculum material", () => {
  const body = "## Pods {.unit}\n\nSee [volumes](#volumes) and [@sec:volumes].\n\n### *Why* pods\n\n### Volumes {.lesson}\n\n#### Claims\n\n##### Deeper\n\n```md\n## Not a heading\n```\n\n<!--\n## Nor this\n-->\n\n### Lesson 9: Kept\n\n## Notes {-}\n\n## Nets\n";
  const doc = (mode: string) => `---\ntitle: T\nmode: ${mode}\n---\n${body}`;
  const named = ["Unit 1: Pods", "Lesson 1.1: Why pods", "Lesson 1.2: Volumes", "Topic 1.2.1: Claims", "Deeper", "Lesson 9: Kept", "Notes", "Unit 2: Nets"];
  it("are named in Markdown, leaving code and comments alone", () => {
    const md = nameHeadings(body, partLevels({ mode: "curriculum" })!);
    expect([...md.matchAll(/^#+ (.*)$/gm)].map((m) => m[1])).toEqual(["Unit 1: Pods {.unit}", "Lesson 1.1: *Why* pods", "Lesson 1.2: Volumes {.lesson}", "Topic 1.2.1: Claims", "Deeper", "Not a heading", "Nor this", "Lesson 9: Kept", "Notes {-}", "Unit 2: Nets"]);
  });
  it.skipIf(!pandoc || pandoc.tooOld)("are named in finished files, and links to them still work", async () => {
    const heads = (html: string) => [...html.matchAll(/<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/g)].map((m) => m[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim());
    const html = await text(doc("curriculum"), { numbered: true, titleBlock: false });
    expect(heads(html)).toEqual(named);
    expect(html).toContain('id="volumes"');
    expect(html).toContain('href="#volumes"');
    expect(heads(await text(doc("curriculum"), { partNames: false, titleBlock: false }))[1]).toBe("Why pods");
    expect(heads(await text(doc("general"), { titleBlock: false }))[1]).toBe("Why pods");
  });
});

withPandoc("front matter and prose", () => {
  it("retains paragraphs between horizontal rules", async () => {
    expect(await text("---\n\nOpening paragraph.\n\n---\n\nRest.")).toContain("Opening paragraph.");
  });
});

withPandoc("computational manuscript",()=>{
 it("resolves prose for publication but preserves formulas in Markdown",async()=>{
 const source="---\nvariables:\n  elapsed: 35 ms\n  gain: 120 ms / elapsed\n---\n\nMeasured {{gain}}×.";
 expect(await text(source)).toContain("3.43×");
 expect((await make(source,{format:"markdown"})).data.toString()).toContain("{{gain}}");
 });
});

describe("activity numbering", () => {
  const body =
    "## Threads {.unit}\n\n### Trace {.lesson}\n\n#### Jobs {.lab}\n\n#### Exit ticket {.assessment .formative}\n\n#### Final {.assessment .summative}\n\n#### Timing {.topic}\n\n##### Batch {.exercise}";
  const expected = [
    "Lab 1.1.1: Jobs",
    "Form 1.1.1: Exit ticket",
    "Sum 1.1.1: Final",
    "Topic 1.1.1: Timing",
    "Exercise 1.1.1.1: Batch",
  ];
  it("uses hierarchical activity labels in Markdown", () => {
    const output = nameHeadings(body, ["unit", "lesson", "topic"]);
    for (const label of expected) expect(output).toContain(label);
  });
  it.skipIf(!pandoc || pandoc.tooOld)("matches published numbering in HTML", async () => {
    const output = (await text("---\nmode: curriculum\ncurriculum-level: course\n---\n\n" + body))
      .replace(/<[^>]*>/g, "")
      .replace(/\s+/g, " ");
    for (const label of expected) expect(output).toContain(label);
  });
});

describe("section roles", () => {
  const body = '# Read this {#start .unnumbered section-role="Before class"}\n\n## First {.unit}\n\n### Notes {.instructor .unnumbered}';
  it("labels supplementary material without advancing the unit counter", () => {
    const result = nameHeadings(body, ["unit", "lesson"]);
    expect(result).toContain("# Before class: Read this");
    expect(result).toContain("## Unit 1: First");
    expect(result).toContain("### Instructor Note: Notes");
  });
  it.skipIf(!pandoc || pandoc.tooOld)("retains roles through Pandoc HTML export", async () => {
    const result = (await text("---\nmode: curriculum\ncurriculum-level: course\n---\n\n"+body)).replace(/<[^>]*>/g,"").replace(/\s+/g," ");
    expect(result).toContain("Before class: Read this");
    expect(result).toContain("Unit 1: First");
    expect(result).toContain("Instructor Note: Notes");
  });
});
