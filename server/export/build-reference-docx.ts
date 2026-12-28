// Builds the Word looks in assets/docx from Pandoc's own default reference document:
//
//   npx tsx server/export/build-reference-docx.ts
//
// Run it again after changing a look below, and commit the results. The same input always
// gives the same bytes.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ExportLook } from "../../shared/export.js";
import { readZip, writeZip, type ZipEntries } from "./zip.js";

interface Look {
  body: string;
  head: string;
  code: string;
  /** Sizes in points. */
  size: number;
  headings: [number, number, number, number];
  title: number;
  /** Line spacing, as a multiple. */
  line: number;
  after: number;
  indentFirst: boolean;
  accent: string;
  ink: string;
  tint: string;
  rule: string;
  margin: number;
  titleAlign: "left" | "center";
  headingItalic: boolean;
  table: "rules" | "grid";
}

const LOOKS: Record<ExportLook, Look> = {
  // Clean report: Calibri, blue-grey headings, ruled tables.
  clean: { body: "Calibri", head: "Calibri", code: "Consolas", size: 11, headings: [17, 13.5, 11.5, 11], title: 26, line: 1.15, after: 8, indentFirst: false, accent: "1F4E79", ink: "1D1D1F", tint: "F3F6FA", rule: "BFC5CC", margin: 1440, titleAlign: "left", headingItalic: false, table: "rules" },
  // Academic manuscript: Times New Roman 12 pt, double-spaced, indented paragraphs, black headings.
  manuscript: { body: "Times New Roman", head: "Times New Roman", code: "Courier New", size: 12, headings: [14, 12, 12, 12], title: 17, line: 2, after: 0, indentFirst: true, accent: "000000", ink: "000000", tint: "F7F7F7", rule: "000000", margin: 1440, titleAlign: "center", headingItalic: true, table: "rules" },
  // Training handout: Arial, teal headings, boxed asides, gridded tables with a filled header.
  handout: { body: "Arial", head: "Arial", code: "Consolas", size: 10.5, headings: [18, 14, 11.5, 10.5], title: 28, line: 1.3, after: 8, indentFirst: false, accent: "0B6B6B", ink: "1D1D1F", tint: "EEF6F5", rule: "C9DCDA", margin: 1224, titleAlign: "left", headingItalic: false, table: "grid" },
};

const half = (pt: number) => Math.round(pt * 2);
const twips = (pt: number) => Math.round(pt * 20);

interface Para {
  id: string;
  name: string;
  based?: string;
  next?: string;
  custom?: boolean;
  ui?: number;
  keepNext?: boolean;
  keepLines?: boolean;
  borders?: string;
  shade?: string;
  tabs?: string;
  noWrap?: boolean;
  before?: number;
  after?: number;
  line?: number;
  left?: number;
  right?: number;
  first?: number;
  hanging?: number;
  align?: "left" | "center" | "right" | "both";
  outline?: number;
  font?: string;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  size?: number;
}

const fonts = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:eastAsia="${f}" w:cs="${f}"/>`;

// Element order inside pPr and rPr matters to Word, so everything goes through these.
function runProps(s: Partial<Para>) {
  return (
    (s.font ? fonts(s.font) : "") +
    (s.bold === undefined ? "" : `<w:b${s.bold ? "" : ' w:val="0"'}/><w:bCs${s.bold ? "" : ' w:val="0"'}/>`) +
    (s.italic === undefined ? "" : `<w:i${s.italic ? "" : ' w:val="0"'}/><w:iCs${s.italic ? "" : ' w:val="0"'}/>`) +
    (s.color ? `<w:color w:val="${s.color}"/>` : "") +
    (s.size ? `<w:sz w:val="${half(s.size)}"/><w:szCs w:val="${half(s.size)}"/>` : "")
  );
}

function paraStyle(s: Para): string {
  const spacing = [
    s.before !== undefined ? `w:before="${twips(s.before)}"` : "",
    s.after !== undefined ? `w:after="${twips(s.after)}"` : "",
    s.line !== undefined ? `w:line="${Math.round(s.line * 240)}" w:lineRule="auto"` : "",
  ].filter(Boolean);
  const indent = [
    s.left !== undefined ? `w:left="${s.left}"` : "",
    s.right !== undefined ? `w:right="${s.right}"` : "",
    s.first !== undefined ? `w:firstLine="${s.first}"` : "",
    s.hanging !== undefined ? `w:hanging="${s.hanging}"` : "",
  ].filter(Boolean);
  const p =
    (s.keepNext ? "<w:keepNext/>" : "") +
    (s.keepLines ? "<w:keepLines/>" : "") +
    (s.borders ? `<w:pBdr>${s.borders}</w:pBdr>` : "") +
    (s.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${s.shade}"/>` : "") +
    (s.tabs ? `<w:tabs>${s.tabs}</w:tabs>` : "") +
    (s.noWrap ? '<w:wordWrap w:val="0"/>' : "") +
    (spacing.length ? `<w:spacing ${spacing.join(" ")}/>` : "") +
    (indent.length ? `<w:ind ${indent.join(" ")}/>` : "") +
    (s.align ? `<w:jc w:val="${s.align}"/>` : "") +
    (s.outline !== undefined ? `<w:outlineLvl w:val="${s.outline}"/>` : "");
  const r = runProps(s);
  return (
    `<w:style w:type="paragraph"${s.custom ? ' w:customStyle="1"' : ""}${s.id === "Normal" ? ' w:default="1"' : ""} w:styleId="${s.id}"><w:name w:val="${s.name}"/>` +
    (s.based ? `<w:basedOn w:val="${s.based}"/>` : "") +
    (s.next ? `<w:next w:val="${s.next}"/>` : "") +
    (s.ui ? `<w:uiPriority w:val="${s.ui}"/>` : "") +
    "<w:qFormat/>" +
    (p ? `<w:pPr>${p}</w:pPr>` : "") +
    (r ? `<w:rPr>${r}</w:rPr>` : "") +
    "</w:style>"
  );
}

const line = (side: string, color: string, size = 4, space = 0) => `<w:${side} w:val="single" w:sz="${size}" w:space="${space}" w:color="${color}"/>`;

function paragraphStyles(l: Look): Para[] {
  const heading = (n: 1 | 2 | 3 | 4, extra: Partial<Para> = {}): Para => ({
    id: `Heading${n}`,
    name: `heading ${n}`,
    based: "Normal",
    next: "BodyText",
    ui: 9,
    keepNext: true,
    keepLines: true,
    before: [20, 15, 12, 10][n - 1],
    after: [6, 5, 4, 3][n - 1],
    line: 1.1,
    outline: n - 1,
    // Pandoc puts a tab after a section's number.
    tabs: `<w:tab w:val="left" w:pos="${[460, 620, 720, 860][n - 1]}"/>`,
    font: l.head,
    bold: !(l.headingItalic && n === 4),
    italic: l.headingItalic && n >= 3,
    color: n >= 4 && !l.headingItalic ? "5B5B60" : l.accent,
    size: l.headings[n - 1],
    ...extra,
  });
  const box = ["top", "left", "bottom", "right"].map((s) => line(s, l.rule, 4, 6)).join("");
  return [
    { id: "Normal", name: "Normal", font: l.body, size: l.size },
    { id: "BodyText", name: "Body Text", based: "Normal", before: 0, after: l.after, line: l.line, ...(l.indentFirst ? { first: 720 } : {}) },
    { id: "FirstParagraph", name: "First Paragraph", based: "BodyText", next: "BodyText", custom: true, ...(l.indentFirst ? { first: 0 } : {}) },
    { id: "Compact", name: "Compact", based: "BodyText", custom: true, before: 2, after: 2, line: Math.min(l.line, 1.15), ...(l.indentFirst ? { first: 0 } : {}) },
    { id: "Title", name: "Title", based: "Normal", next: "BodyText", ui: 10, keepNext: true, before: 0, after: 6, line: 1.05, align: l.titleAlign, font: l.head, bold: true, color: l.accent, size: l.title },
    { id: "Subtitle", name: "Subtitle", based: "Normal", next: "BodyText", ui: 11, keepNext: true, after: 6, align: l.titleAlign, font: l.head, color: "5B5B60", size: l.size + 3 },
    { id: "Author", name: "Author", based: "Normal", next: "BodyText", custom: true, keepNext: true, after: 2, align: l.titleAlign, color: l.indentFirst ? undefined : "5B5B60" },
    { id: "Date", name: "Date", based: "Normal", next: "BodyText", keepNext: true, after: 18, align: l.titleAlign, color: l.indentFirst ? undefined : "5B5B60" },
    { id: "AbstractTitle", name: "Abstract Title", based: "Normal", next: "Abstract", custom: true, keepNext: true, before: 12, after: 4, align: l.titleAlign, font: l.head, bold: true, size: l.size },
    { id: "Abstract", name: "Abstract", based: "Normal", next: "BodyText", custom: true, after: 14, line: Math.min(l.line, 1.5), left: 432, right: 432, size: l.size - 0.5 },
    { id: "Bibliography", name: "Bibliography", based: "Normal", after: l.indentFirst ? 0 : 6, line: l.line, left: 504, hanging: 504 },
    heading(1, l.table === "grid" ? { borders: line("bottom", l.accent, 12, 4) } : {}),
    heading(2),
    heading(3),
    heading(4),
    ...([5, 6, 7, 8, 9] as const).map((n): Para => ({ id: `Heading${n}`, name: `heading ${n}`, based: "Heading4", next: "BodyText", ui: 9, outline: n - 1 })),
    { id: "TOCHeading", name: "TOC Heading", based: "Normal", next: "BodyText", ui: 39, keepNext: true, before: 12, after: 6, font: l.head, bold: true, color: l.accent, size: l.headings[1] },
    ...([1, 2, 3] as const).map((n): Para => ({ id: `TOC${n}`, name: `toc ${n}`, based: "Normal", next: "Normal", ui: 39, tabs: `<w:tab w:val="right" w:leader="dot" w:pos="${12240 - 2 * l.margin}"/>`, after: 3, left: (n - 1) * 280, bold: n === 1 })),
    {
      id: "BlockText",
      name: "Block Text",
      based: "BodyText",
      next: "BodyText",
      ui: 9,
      before: 6,
      after: Math.max(l.after, 6),
      left: l.table === "grid" ? 240 : 480,
      right: l.table === "grid" ? 240 : 480,
      ...(l.indentFirst ? { first: 0 } : { borders: line("left", l.table === "grid" ? l.accent : l.rule, 24, 10) }),
      ...(l.table === "grid" ? { shade: l.tint } : {}),
    },
    { id: "FootnoteText", name: "footnote text", based: "Normal", next: "FootnoteText", ui: 9, after: 3, line: 1, size: l.size - 1.5 },
    { id: "FootnoteBlockText", name: "Footnote Block Text", based: "FootnoteText", next: "FootnoteText", ui: 9, left: 480, right: 480 },
    { id: "DefinitionTerm", name: "Definition Term", based: "Normal", next: "Definition", custom: true, keepNext: true, keepLines: true, after: 0, line: l.line, bold: true },
    { id: "Definition", name: "Definition", based: "Normal", custom: true, after: Math.max(l.after, 4), line: l.line, left: 432 },
    { id: "Caption", name: "caption", based: "Normal", ui: 35, line: 1.1, size: l.size - 1.5, color: l.indentFirst ? undefined : "44444A", ...(l.indentFirst ? { size: l.size - 1 } : {}) },
    { id: "TableCaption", name: "Table Caption", based: "Caption", custom: true, keepNext: true, before: 12, after: 5 },
    { id: "ImageCaption", name: "Image Caption", based: "Caption", custom: true, before: 4, after: 14, align: "center" },
    { id: "Figure", name: "Figure", based: "Normal", custom: true, before: 10, after: 4, align: "center" },
    { id: "CaptionedFigure", name: "Captioned Figure", based: "Figure", custom: true, keepNext: true },
    { id: "SourceCode", name: "Source Code", based: "Normal", custom: true, borders: box, shade: l.tint, noWrap: true, before: 8, after: 12, line: 1.05, left: 140, right: 140 },
    { id: "PurposeNote", name: "Purpose Note", based: "Normal", next: "BodyText", custom: true, borders: line("left", l.accent, 18, 8), shade: l.tint, after: 10, line: 1.1, left: 200, right: 200, size: l.size - 1 },
    { id: "Footer", name: "footer", based: "Normal", ui: 99, after: 0, align: "center", size: 9, color: l.indentFirst ? undefined : "5B5B60" },
  ];
}

function otherStyles(l: Look): Record<string, string> {
  const char = (id: string, name: string, props: string) => `<w:style w:type="character" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="BodyTextChar"/><w:rPr>${props}</w:rPr></w:style>`;
  const cells = (top: number, side: number) => `<w:tblCellMar><w:top w:w="${top}" w:type="dxa"/><w:left w:w="${side}" w:type="dxa"/><w:bottom w:w="${top}" w:type="dxa"/><w:right w:w="${side}" w:type="dxa"/></w:tblCellMar>`;
  const grid = l.table === "grid";
  const borders = grid
    ? ["top", "left", "bottom", "right", "insideH", "insideV"].map((s) => line(s, l.rule)).join("")
    : line("top", l.ink, 10) + line("bottom", l.ink, 10) + (l.indentFirst ? "" : line("insideH", "DDE1E6"));
  const header = grid
    ? `<w:rPr><w:b/><w:bCs/><w:color w:val="FFFFFF"/></w:rPr><w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="${l.accent}"/><w:vAlign w:val="bottom"/></w:tcPr>`
    : `<w:rPr><w:b/><w:bCs/></w:rPr><w:tcPr><w:tcBorders>${line("bottom", l.ink, 6)}</w:tcBorders><w:vAlign w:val="bottom"/></w:tcPr>`;
  return {
    Table: `<w:style w:type="table" w:default="1" w:styleId="Table"><w:name w:val="Table"/><w:basedOn w:val="TableNormal"/><w:qFormat/><w:tblPr>${l.indentFirst ? '<w:jc w:val="center"/>' : ""}<w:tblInd w:w="0" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders>${cells(grid ? 50 : 30, 108)}</w:tblPr><w:tblStylePr w:type="firstRow">${header}</w:tblStylePr></w:style>`,
    Equation: `<w:style w:type="table" w:customStyle="1" w:styleId="Equation"><w:name w:val="Equation"/><w:basedOn w:val="TableNormal"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/>${cells(60, 0)}</w:tblPr><w:tcPr><w:vAlign w:val="center"/></w:tcPr></w:style>`,
    VerbatimChar: char("VerbatimChar", "Verbatim Char", fonts(l.code) + `<w:sz w:val="${half(l.size - 1.5)}"/><w:szCs w:val="${half(l.size - 1.5)}"/>`),
    SectionNumber: char("SectionNumber", "Section Number", l.indentFirst ? "" : `<w:color w:val="${l.accent}"/>`),
    Hyperlink: `<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:basedOn w:val="BodyTextChar"/><w:rPr><w:color w:val="${l.indentFirst ? "000000" : l.accent}"/></w:rPr></w:style>`,
  };
}

function build(entries: ZipEntries, l: Look): Buffer {
  const files = new Map(entries);
  const edit = (name: string, fn: (xml: string) => string) => files.set(name, Buffer.from(fn(files.get(name)!.toString("utf8"))));

  edit("word/styles.xml", (xml) => {
    let out = xml
      .replace(/<w:rFonts w:asciiTheme="minorHAnsi"[^>]*>/, fonts(l.body))
      .replace(/<w:sz w:val="24" \/>\s*<w:szCs w:val="24" \/>/, `<w:sz w:val="${half(l.size)}"/><w:szCs w:val="${half(l.size)}"/>`)
      .replace(/(<w:pPrDefault>[\s\S]*?)<w:spacing w:after="200" \/>/, '$1<w:spacing w:after="0"/>')
      // Paired character styles would repeat Pandoc's own heading fonts and colours.
      .replace(/<w:style [^>]*w:styleId="(Title|Subtitle|Heading\d)Char">[\s\S]*?<\/w:style>\s*/g, "");
    const styles: [string, string][] = [...paragraphStyles(l).map((s): [string, string] => [s.id, paraStyle(s)]), ...Object.entries(otherStyles(l))];
    for (const [id, style] of styles) {
      const existing = new RegExp(`<w:style [^>]*w:styleId="${id}">[\\s\\S]*?</w:style>`);
      out = existing.test(out) ? out.replace(existing, () => style) : out.replace("</w:styles>", () => `${style}\n</w:styles>`);
    }
    return out;
  });

  // Page numbers at the foot of every page.
  files.set(
    "word/footer1.xml",
    Buffer.from(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>',
    ),
  );
  edit("[Content_Types].xml", (xml) => xml.replace("</Types>", '<Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/></Types>'));
  edit("word/_rels/document.xml.rels", (xml) => xml.replace("</Relationships>", '<Relationship Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Id="rId90" Target="footer1.xml"/></Relationships>'));
  edit("word/document.xml", (xml) => {
    // US Letter here; the export changes it to A4 when asked.
    const section = `<w:sectPr><w:footerReference w:type="default" r:id="rId90"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="${l.margin}" w:right="${l.margin}" w:bottom="${l.margin}" w:left="${l.margin}" w:header="720" w:footer="600" w:gutter="0"/></w:sectPr>`;
    const at = xml.lastIndexOf("<w:sectPr>");
    if (at < 0) throw new Error("Pandoc's reference document has changed: no sectPr");
    return xml.slice(0, at) + section + xml.slice(xml.indexOf("</w:sectPr>", at) + "</w:sectPr>".length);
  });
  return writeZip(files);
}

const source = readZip(execFileSync(process.env.AMANUENSIS_PANDOC ?? "pandoc", ["--print-default-data-file", "reference.docx"], { maxBuffer: 20_000_000 }));
const outDir = fileURLToPath(new URL("./assets/docx/", import.meta.url));
mkdirSync(outDir, { recursive: true });
for (const [name, look] of Object.entries(LOOKS)) {
  const data = build(source, look);
  writeFileSync(`${outDir}${name}.docx`, data);
  console.log(`${name}.docx  ${data.length} bytes`);
}
