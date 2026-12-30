import {rolePrefix} from "../../shared/sectionRoles.js";
// From a saved document to a finished file.
//
//   1. Pandoc reads the Markdown, sandboxed, into its document tree (JSON).
//   2. The tree is made safe and its images are vetted (ast.ts, images.ts).
//   3. Pandoc writes the format, sandboxed, numbering things and setting citations on the way.
//   4. HTML is finished here (html.ts); PDF is made from HTML, Typst or LaTeX by an engine.
//
// Pandoc never sees the document's front matter, folder or image paths, so nothing in a
// document can make it read other files, use the network, or run a filter.
import {parseAttrs} from "../../src/lib/pandoc.js";
import { computeDocument } from "../../shared/quantities.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { numberParts, partLevels, partPrefix, withoutPrefix, type Level } from "../../shared/curriculum.js";
import type { ExportFormat, ExportOptions, ExportWarning, PdfEngine } from "../../shared/export.js";
import { addDiagrams, endsWithReferencesHeading, hasCitations, imageSources, makeSafe, nameParts, naturalWidth, placeImages, promoteHeadings, alignColumns, type Block, type MetaValue, type PandocDoc, type PlacedImage } from "./ast.js";
import { metaInlines, metaList, metaNocite, metaParagraphs, splitDocument, type FrontMatter } from "./frontmatter.js";
import { finishHtml } from "./html.js";
import { fetchImage, MIME, readDataImage, readLocalImage, toPng, type ImageType } from "./images.js";
import { ASSETS, lookFile, styleFile, templateFile } from "./library.js";
import { engineLabel, findChrome, findEngine, findEngines, findPandoc, printWithChrome, run } from "./tools.js";
import { readWarnings, tidyWarnings } from "./warnings.js";
import { readZip, writeZip } from "./zip.js";

/**
 * Pandoc's Markdown, with what other files or raw code could come in by turned off, and lists
 * and headings read the way the editor shows them.
 */
export const READER =
  "markdown-yaml_metadata_block-pandoc_title_block-mmd_title_block-raw_tex-raw_attribute-markdown_in_html_blocks-latex_macros" +
  "-fancy_lists-example_lists-blank_before_header-blank_before_blockquote" +
  "+mark+autolink_bare_uris+lists_without_preceding_blankline";

const filter = (name: string) => path.join(ASSETS, `${name}.lua`);
/** A memory limit, so that a small document can't be made to need a huge amount. */
const RTS = ["+RTS", "-M2g", "-RTS"];

export function readArgs(input: string): string[] {
  return [...RTS, "--sandbox", "--data-dir=.", `--from=${READER}`, "--to=json", `--lua-filter=${filter("normalise")}`, input];
}

export type Target = "docx" | "html" | "latex" | "typst" | "plain";

export function writeArgs(target: Target, output: string, opts: ExportOptions, extra: { cite: boolean; referenceDoc?: string; pdf?: boolean }): string[] {
  const args = [...RTS, "--sandbox", "--data-dir=.", "--from=json", `--to=${target === "docx" ? "docx+native_numbering" : target}`, "--standalone", `--output=${output}`];
  // Order matters: cross-references must be resolved before citeproc looks for them.
  args.push(`--lua-filter=${filter("crossref")}`);
  if (extra.cite) args.push("--citeproc", "--bibliography=references.json", `--csl=${styleFile(opts.style)}`);
  if (opts.numbered && target !== "plain") args.push("--number-sections");
  if (opts.toc) args.push("--toc", "--toc-depth=3");
  if (target === "docx") {
    args.push(`--lua-filter=${filter("media")}`);
    if (extra.referenceDoc) args.push(`--reference-doc=${extra.referenceDoc}`);
  }
  if (target === "html") args.push("--katex", "--wrap=none", `--template=${path.join(ASSETS, "template.html")}`);
  if (target === "latex") {
    args.push("--variable=colorlinks", `--variable=papersize:${opts.paper}`, "--variable=geometry:margin=1in", `--variable=fontsize:${opts.look === "manuscript" ? "12pt" : "11pt"}`);
    if (opts.look === "manuscript") args.push("--variable=linestretch:2");
    args.push("--variable=linkcolor=MidnightBlue", "--variable=urlcolor=MidnightBlue", "--variable=toccolor=black", "--include-in-header=header.tex");
  }
  if (target === "typst") {
    args.push(`--variable=papersize:${opts.paper === "a4" ? "a4" : "us-letter"}`, `--variable=fontsize:${opts.look === "manuscript" ? "12pt" : "10.5pt"}`, "--include-in-header=header.typ");
  }
  if (target === "plain") args.push("--columns=80");
  return args;
}

const headerTex = (opts: ExportOptions) =>
  [
    // Long lines of code wrap instead of running off the page.
    "\\usepackage{fvextra}",
    "\\fvset{breaklines,breakanywhere}",
    "\\makeatletter\\@ifundefined{Highlighting}{}{\\RecustomVerbatimEnvironment{Highlighting}{Verbatim}{breaklines,breakanywhere,commandchars=\\\\\\{\\}}}\\makeatother",
    opts.look === "handout" ? "\\renewcommand{\\familydefault}{\\sfdefault}" : "",
  ].join("\n");
const headerTypst = (opts: ExportOptions) =>
  [
    // Captions already carry their numbers (see crossref.lua).
    "#set figure(numbering: none)",
    "#show figure.where(kind: table): set figure.caption(position: top)",
    "#show <refs>: set block(spacing: 0.9em)",
    "#show <refs>: set par(leading: 0.6em, justify: false)",
    // The usual fonts have no ballot boxes for checklists.
    '#show "☐": box(width: 0.7em, height: 0.7em, stroke: 0.5pt)',
    '#show "☒": box(width: 0.7em, height: 0.7em, stroke: 0.5pt, align(center + horizon, text(size: 0.7em, sym.times)))',
    "#show link: set text(fill: rgb(\"#1f4e79\"))",
    opts.look === "handout" ? '#show heading: set text(fill: rgb("#0b6b6b"))' : "",
    opts.look === "manuscript" ? "#set par(leading: 1.3em, spacing: 1.6em)" : "",
  ].join("\n");

// ------------------------------------------------------------------ the pieces

/** The information Pandoc gets about the document, rebuilt field by field. */
export function buildMeta(front: FrontMatter, opts: ExportOptions, target: Target, extra: { addHeading: boolean }): Record<string, MetaValue> {
  const meta: Record<string, MetaValue> = {};
  const title = front.title || "Untitled";
  if (target === "html") meta.pagetitle = { t: "MetaString", c: title.replace(/[$\\{}]+/g, "") }; // no equations in a window's title
  if (front.lang) meta.lang = metaInlines(front.lang);
  if (opts.titleBlock) {
    meta.title = metaInlines(title);
    if (front.subtitle) meta.subtitle = metaInlines(front.subtitle);
    const authors = opts.author.trim() ? opts.author.split(";").map((a) => a.trim()).filter(Boolean) : [];
    if (authors.length) meta.author = metaList(authors.map(metaInlines));
    if (opts.date.trim()) meta.date = metaInlines(opts.date.trim());
    if (front.abstract) meta.abstract = metaParagraphs(front.abstract);
  }
  if (front.keywords.length) meta.keywords = metaList(front.keywords.map(metaInlines));
  if (front.nocite.length) meta.nocite = metaNocite(front.nocite);
  if (extra.addHeading) meta["reference-section-title"] = metaInlines("References");
  if (target === "docx" || target === "typst" || target === "latex") meta["toc-title"] = metaInlines("Contents");
  if (target === "typst") meta.margin = { t: "MetaMap", c: { x: { t: "MetaString", c: "1in" }, y: { t: "MetaString", c: "1in" } } };
  meta["am-number-sections"] = { t: "MetaBool", c: opts.numbered };
  meta["am-bibliography"] = metaList(front.references.map((r) => ({ t: "MetaString", c: String(r.id) })));
  return meta;
}

/** The kinds of image each format can show. The rest are converted to PNG. */
const ACCEPTS: Record<Target, ImageType[]> = {
  html: ["png", "jpg", "gif", "webp", "avif", "svg"],
  docx: ["png", "jpg", "gif"],
  latex: ["png", "jpg"],
  typst: ["png", "jpg", "gif", "webp", "svg"],
  plain: [],
};

interface ImageJob {
  docId: string;
  docsDir: string;
  dir: string;
  target: Target;
  remote: boolean;
  /** Whether a browser will show the result. Other programs can't draw HTML labels or CSS variables in an SVG. */
  browser: boolean;
  signal?: AbortSignal;
}

/** Collect, check and convert the images. Returns the tree pointing at the vetted copies. */
async function resolveImages(blocks: Block[], placed: Map<string, PlacedImage>, job: ImageJob, warnings: ExportWarning[]): Promise<{ blocks: Block[]; files: string[] }> {
  const short = (src: string) => (src.length > 90 ? `${src.slice(0, 90)}…` : src);
  if (job.target === "plain") return { blocks, files: [] };
  await Promise.all(
    imageSources(blocks).map(async (src) => {
      if (placed.has(src)) return;
      const web = /^(https?:)?\/\//i.test(src);
      try {
        if (web && !job.remote) {
          warnings.push({ kind: "image", message: "An image on the web was left out, and shown as a link instead.", detail: short(src) });
          return;
        }
        const picture = web ? await fetchImage(src.startsWith("//") ? `https:${src}` : src, job.signal) : /^data:/i.test(src) ? readDataImage(src) : await readLocalImage(src, job.docsDir, job.docId);
        placed.set(src, { picture });
      } catch (err) {
        if (job.signal?.aborted) throw err;
        const why = (err as Error).message || "unknown reason";
        warnings.push({ kind: "image", message: web ? "An image on the web couldn't be downloaded, so it's shown as a link." : "An image couldn't be included.", detail: `${short(src)}: ${why}` });
      }
    }),
  );
  const images = [...placed.entries()];
  const convert = images.filter(([, i]) => !ACCEPTS[job.target].includes(i.picture.type) || (i.picture.type === "svg" && !job.browser && /foreignObject|var\(--/.test(i.picture.data.toString("utf8"))));
  for (const [, i] of images) i.width = naturalWidth(i.picture);
  const pngs = await toPng(convert.map(([, i]) => i.picture), job.dir, job.signal);
  convert.forEach(([src, image], n) => {
    const png = pngs[n];
    if (png) image.picture = { type: "png", data: png };
    else {
      placed.delete(src);
      const what = src.startsWith("diagram:") ? "a diagram" : short(src);
      warnings.push({ kind: "image", message: `An image couldn't be converted to a type this format can show.${findChrome() ? "" : " Installing Chrome or Edge makes that possible."}`, detail: `${what} (${image.picture.type.toUpperCase()})` });
    }
  });
  const hrefs = new Map<string, string>();
  const files: string[] = [];
  let n = 0;
  if (job.target !== "html") await mkdir(path.join(job.dir, "media"), { recursive: true });
  for (const [src, { picture }] of placed) {
    if (job.target === "html") {
      hrefs.set(src, `data:${MIME[picture.type]};base64,${picture.data.toString("base64")}`);
      continue;
    }
    const name = `media/image${++n}.${picture.type}`;
    await writeFile(path.join(job.dir, name), picture.data);
    hrefs.set(src, name);
    files.push(name);
  }
  return { blocks: placeImages(blocks, hrefs, placed), files };
}

/** The look's Word template, on the chosen paper. */
async function referenceDoc(opts: ExportOptions, dir: string, warnings: ExportWarning[]): Promise<string> {
  if (opts.template) {
    const own = templateFile(opts.template);
    if (own) return own;
    warnings.push({ kind: "other", message: "Your Word template is no longer there, so a built-in look was used." });
  }
  const file = lookFile(opts.look);
  if (opts.paper === "letter") return file;
  const files = readZip(await readFile(file));
  files.set("word/document.xml", Buffer.from(files.get("word/document.xml")!.toString("utf8").replace(/<w:pgSz [^>]*>/, '<w:pgSz w:w="11906" w:h="16838"/>')));
  const out = path.join(dir, "reference.docx");
  await writeFile(out, writeZip(files));
  return out;
}

/** Leave out the purpose notes, but not ones shown as an example inside a code block. */
export function stripNotes(markdown: string): string {
  return markdown
    .split(/(^(?:```|~~~)[\s\S]*?^(?:```|~~~)[ \t]*$)/m)
    .map((part, i) => (i % 2 ? part : part.replace(/^[ \t]*<!--\s*intent:[\s\S]*?-->[ \t]*(?:\r?\n){0,2}/gm, "")))
    .join("");
}

// ------------------------------------------------------------------ the whole thing

export interface ExportJob {
  docId: string;
  docsDir: string;
  markdown: string;
  options: ExportOptions;
  diagrams?: Record<string, string>;
  signal?: AbortSignal;
}

export interface Exported {
  name: string;
  mime: string;
  data: Buffer;
  warnings: ExportWarning[];
}

const OUTPUT: Record<ExportFormat, { ext: string; mime: string }> = {
  docx: { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" },
  pdf: { ext: "pdf", mime: "application/pdf" },
  latex: { ext: "tex", mime: "application/x-tex" },
  html: { ext: "html", mime: "text/html; charset=utf-8" },
  text: { ext: "txt", mime: "text/plain; charset=utf-8" },
  markdown: { ext: "md", mime: "text/markdown; charset=utf-8" },
};

export function fileName(title: string, fallback: string, ext: string): string {
  const base = title
    .normalize("NFC")
    .replace(/[$\\{}]+/g, "") // TeX in a title
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 100)
    .trim();
  return `${base || fallback}.${ext}`;
}

export function choosePdfEngine(wanted: ExportOptions["engine"], available: PdfEngine[]): PdfEngine | null {
  if (wanted !== "auto" && available.includes(wanted)) return wanted;
  return available[0] ?? null;
}

export async function exportDocument(job: ExportJob): Promise<Exported> {
  if(process.env.AMANUENSIS_OFFLINE==="1"&&job.options.format==="pdf")throw Error("PDF engines may download packages. Use HTML and print locally while offline.");
  const { front, body } = splitDocument(job.options.format === "markdown" ? job.markdown : computeDocument(job.markdown));
  const levels = partLevels(front);
  // Curriculum material has the names of its parts where other documents have section numbers.
  const opts = levels ? { ...job.options, numbered: false } : job.options;
  const parts = levels && opts.partNames ? levels : null;
  const warnings: ExportWarning[] = [];
  if (front.broken) warnings.push({ kind: "other", message: "The document's front matter isn't valid YAML, so its title and references couldn't be read." });
  const { ext, mime } = OUTPUT[opts.format];
  const named = (e: string) => fileName(front.title, job.docId, e);

  const pandoc = opts.format === "markdown" ? null : await findPandoc();
  if (opts.format !== "markdown" && !pandoc) throw new Error("Exporting needs Pandoc, which isn't installed. Get it from pandoc.org/installing.html (on a Mac with Homebrew: brew install pandoc), then try again.");
  if (pandoc?.tooOld) throw new Error(`Exporting needs Pandoc 3 or newer; this is version ${pandoc.version}. Update it from pandoc.org/installing.html.`);

  const dir = await mkdtemp(path.join(os.tmpdir(), "amanuensis-export-"));
  try {
    if (opts.format === "markdown") return { ...(await exportMarkdown(job, body, levels && !parts ? false : parts, named, warnings)), warnings: tidyWarnings(warnings) };

    const engine = opts.format === "pdf" ? choosePdfEngine(opts.engine, findEngines()) : null;
    if (opts.format === "pdf" && !engine) throw new Error("Making a PDF needs one of these installed: Google Chrome, Microsoft Edge, Typst, or a LaTeX system such as Tectonic. Install one and try again, or export to Word and save as PDF from there.");

    // 1. Read
    await writeFile(path.join(dir, "input.md"), body);
    const pandocRun = async (args: string[]) => {
      const result = await run(pandoc!.file, args, { cwd: dir, signal: job.signal });
      if (result.code !== 0) throw new Error(`Pandoc couldn't convert the document: ${result.stderr.replace(/^\[(WARNING|AMANUENSIS)\].*\n?/gm, "").trim().slice(-600) || `it stopped with code ${result.code}`}`);
      return result;
    };
    const read = await pandocRun(readArgs("input.md"));
    warnings.push(...readWarnings(read.stderr));

    // 2. Make safe
    const safe = makeSafe(JSON.parse(read.stdout.toString()) as PandocDoc, opts.notes);
    warnings.push(...safe.warnings);
    const whole = promoteHeadings(safe.doc.blocks);
    const blocks = levels && !parts ? whole : nameParts(whole, parts);
    if (blocks.length === 0) warnings.push({ kind: "other", message: "The document is empty." });

    const write = async (target: Target, pdf: boolean, browser = target === "html") => {
      const placed = new Map<string, PlacedImage>();
      const own: ExportWarning[] = [];
      const diagrams = await addDiagrams(blocks, job.diagrams ?? {}, placed);
      const images = await resolveImages(diagrams.blocks, placed, { docId: job.docId, docsDir: job.docsDir, dir, target, remote: opts.remoteImages, browser, signal: job.signal }, own);
      const cite = hasCitations(images.blocks) || front.nocite.length > 0;
      const doc: PandocDoc = { ...safe.doc, meta: buildMeta(front, opts, target, { addHeading: cite && !endsWithReferencesHeading(images.blocks) }), blocks: target === "typst" ? alignColumns(images.blocks) : images.blocks };
      await writeFile(path.join(dir, "document.json"), JSON.stringify(doc));
      await writeFile(path.join(dir, "references.json"), JSON.stringify(front.references));
      if (target === "latex") await writeFile(path.join(dir, "header.tex"), headerTex(opts));
      if (target === "typst") await writeFile(path.join(dir, "header.typ"), headerTypst(opts));
      const output = `output.${target === "latex" ? "tex" : target === "typst" ? "typ" : target}`;
      const reference = target === "docx" ? await referenceDoc(opts, dir, own) : undefined;
      const result = await pandocRun([...writeArgs(target, output, opts, { cite, referenceDoc: reference }), "document.json"]);
      const said = readWarnings(result.stderr);
      if (target === "plain" && said.some((w) => w.kind === "math")) {
        own.push({ kind: "math", message: "Plain text can't show some of the equations, so their TeX source is shown instead." });
        own.push(...said.filter((w) => w.kind !== "math"));
      } else own.push(...said);
      if (target === "html") {
        const done = finishHtml(await readFile(path.join(dir, output), "utf8"), opts, pdf);
        own.push(...done.warnings);
        await writeFile(path.join(dir, output), done.html);
      }
      return { output, files: images.files, warnings: own };
    };

    // 3 and 4. Write
    const finish = (data: Buffer, name = named(ext), type = mime): Exported => ({ name, mime: type, data, warnings: tidyWarnings(warnings) });
    const load = (name: string) => readFile(path.join(dir, name));

    if (opts.format !== "pdf") {
      const target: Target = opts.format === "text" ? "plain" : opts.format;
      const made = await write(target, false);
      warnings.push(...made.warnings);
      if (target === "latex" && made.files.length) {
        const entries: [string, Buffer][] = [[named("tex"), await load(made.output)]];
        for (const f of made.files) entries.push([f, await load(f)]);
        return finish(writeZip(entries), named("zip"), "application/zip");
      }
      return finish(await load(made.output));
    }

    const attempt = async (e: PdfEngine) => {
      const target: Target = e === "typst" ? "typst" : e === "tectonic" || e === "xelatex" ? "latex" : "html";
      const made = await write(target, true, e === "chrome");
      await makePdf(e, made.output, dir, job.signal);
      return made.warnings;
    };
    try {
      warnings.push(...(await attempt(engine!)));
    } catch (err) {
      // A document can trip up LaTeX or Typst; a browser prints anything.
      if (job.signal?.aborted || engine === "chrome" || !findChrome()) throw err;
      warnings.push({ kind: "other", message: `${engineLabel(engine!)} couldn't make this PDF, so ${engineLabel("chrome")} was used instead.`, detail: (err as Error).message.slice(-500) });
      warnings.push(...(await attempt("chrome")));
    }
    return finish(await load("output.pdf"));
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch((err) => console.error("[amanuensis] couldn't remove the export's temporary folder", err));
  }
}

async function makePdf(engine: PdfEngine, input: string, dir: string, signal?: AbortSignal) {
  const program = findEngine(engine)!;
  let result;
  if (engine === "chrome") result = await printWithChrome(program, dir, input, "output.pdf", signal);
  else if (engine === "typst") result = await run(program, ["compile", "--root", dir, input, "output.pdf"], { cwd: dir, signal, timeoutMs: 90_000 });
  else if (engine === "weasyprint") result = await run(program, [input, "output.pdf"], { cwd: dir, signal, timeoutMs: 90_000 });
  // The first run may download LaTeX packages.
  else if (engine === "tectonic") result = await run(program, ["-X", "compile", "--untrusted", "--outdir", dir, input], { cwd: dir, signal, timeoutMs: 300_000 });
  else {
    const args = ["-no-shell-escape", "-interaction=nonstopmode", "-halt-on-error", input];
    // "p" (paranoid): TeX may only open files in this folder. Twice more, for references and contents.
    const env = { openin_any: "p", openout_any: "p" };
    for (let i = 0; i < 3; i++) {
      result = await run(program, args, { cwd: dir, signal, timeoutMs: 120_000, env });
      if (result.code !== 0) break;
    }
  }
  const pdf = await readFile(path.join(dir, "output.pdf")).catch(() => null);
  if (result!.code !== 0 || !pdf?.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    const log = `${result!.stderr}\n${engine === "xelatex" ? result!.stdout.toString() : ""}`.trim();
    throw new Error(`${engineLabel(engine)} couldn't make the PDF: ${log.slice(-600) || `it stopped with code ${result!.code}`}`);
  }
}

/** The document itself, with its images beside it when it has any. */
/** The same as nameParts, in the Markdown itself. */
export function nameHeadings(body: string, parts: Level[] | null): string {
  const lines = body.split("\n");
  const heads: { kv:[string,string][]; classes:string[];line: number; level: number; unnumbered: boolean; title: string; at: number }[] = [];
  let fence = "";
  let comment = false;
  lines.forEach((l, line) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(l)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length && !l.trim().slice(mark.length).trim()) fence = "";
      return;
    }
    if (mark && !comment) return void (fence = mark);
    const inside = comment;
    comment = l.lastIndexOf("<!--") > l.lastIndexOf("-->") || (comment && !l.includes("-->"));
    const m = inside ? null : /^( {0,3}(#{1,6})[ \t]+)(\S.*)$/.exec(l);
    if (m) {
      const attrs = parseAttrs(m[3].match(/\{[^{}]*\}\s*#*\s*$/)?.[0].replace(/\s*#*\s*$/,""));
      heads.push({ ...attrs, line, level: m[2].length, unnumbered: attrs.classes.includes("unnumbered"), title: m[3], at: m[1].length });
    }
  });
  const numbers = parts ? numberParts(heads, parts) : [];
  heads.forEach((h,i) => {
    const n = numbers[i];
    const prefix = rolePrefix(h,h.title) || (n?.activity || !withoutPrefix(h.title) ? partPrefix(n) : "");
    if (prefix) lines[h.line] = lines[h.line].slice(0, h.at) + prefix + h.title;
  });
  return lines.join("\n");
}

async function exportMarkdown(job: ExportJob, body: string, parts: Level[] | null | false, named: (ext: string) => string, warnings: ExportWarning[]): Promise<Omit<Exported, "warnings">> {
  const front = job.markdown.slice(0, job.markdown.length - body.length);
  const text = parts === false ? body : nameHeadings(body, parts);
  const markdown = front + (job.options.notes ? text : stripNotes(text));
  const files = new Map<string, Buffer>();
  for (const m of body.matchAll(/!\[[^\]]*\]\(\s*<?(assets\/[^)\s>]+)/g)) {
    if (files.has(m[1])) continue;
    try {
      const picture = await readLocalImage(m[1], job.docsDir, job.docId);
      files.set(decodeURIComponent(m[1]), picture.data);
    } catch (err) {
      warnings.push({ kind: "image", message: "An image couldn't be included.", detail: `${m[1]}: ${(err as Error).message}` });
    }
  }
  if (!files.size) return { name: named("md"), mime: OUTPUT.markdown.mime, data: Buffer.from(markdown) };
  return { name: named("zip"), mime: "application/zip", data: writeZip([[named("md"), markdown], ...files]) };
}

/** What the dialog shows about a document, without running anything. */
export function inspect(markdown: string) {
  const { front, body } = splitDocument(markdown);
  const text = body.replace(/^(```|~~~)[\s\S]*?^\1/gm, "");
  const hosts = new Set<string>();
  for (const m of text.matchAll(/!\[[^\]]*\]\(\s*<?(https?:\/\/[^)\s>]+)/g)) {
    try {
      hosts.add(new URL(m[1]).hostname);
    } catch {
      /* not an address */
    }
  }
  return {
    front,
    curriculum: front.mode === "curriculum",
    citations: front.nocite.length > 0 || /(^|[\s[;(-])@(?!(?:fig|tbl|eq|sec|lst):)[\w][\w:./-]*/m.test(text.replace(/`[^`\n]*`/g, "")) ,
    sectionNotes: [...text.matchAll(/<!--\s*intent:\s*[^\s-]/g)].length,
    remoteImageHosts: [...hosts],
  };
}
