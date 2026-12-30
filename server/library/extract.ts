// Reading the text out of files the author adds. Files are untrusted: nothing in them is
// run or rendered, sizes are capped, and PDFs are parsed in a worker with limits.
import { Worker } from "node:worker_threads";
import { inflateRawSync } from "node:zlib";
import { parse as parseYaml } from "yaml";
import { capital, counted } from "../../shared/counts.js";
import type { LibraryKind } from "../../shared/library.js";
import { markdownBlocks, pdfPages, plainText, sections, type Block, type Extracted, type PdfLine } from "./text.js";

export const MAX_FILE = 60 * 1024 * 1024;
export const MAX_TEXT_FILE = 10 * 1024 * 1024;
export const MAX_PAGES = 2000;
const STALL_MS = 60_000;

/** An error whose message is meant for the author. */
export class LibraryError extends Error {}

export interface Reading extends Extracted {
  title: string;
  doi: string;
  note: string;
}

export function kindOf(name: string, data: Buffer): LibraryKind {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  if (data.length === 0) throw new LibraryError("This file is empty.");
  if (data.subarray(0, 1024).includes("%PDF-")) return "pdf";
  if (data.subarray(0, 4).toString("hex") === "d0cf11e0")
    throw new LibraryError(ext === "docx" ? "This Word file is password-protected. Remove the password in Word, then add it again." : "This is an old Office file. Save it as .docx or PDF, then add it again.");
  if (ext === "pdf") throw new LibraryError("This file isn't a valid PDF; it may be damaged or only partly downloaded.");
  if (ext === "docx") return "docx";
  if (ext === "md" || ext === "markdown") return "md";
  if (ext === "html" || ext === "htm") return "html";
  if (["txt", "text", "vtt", "srt", "tex", "rst", "org", "csv", "tsv", "log"].includes(ext)) return "txt";
  throw new LibraryError("Amanuensis can read PDF, Word (.docx), Markdown, plain text and HTML files.");
}

export async function extract(kind: LibraryKind, data: Buffer, onProgress: (done: number, total: number) => void = () => {}, signal?: AbortSignal): Promise<Reading> {
  const plain = { title: "", doi: "", note: "" };
  if (kind === "pdf") return readPdf(data, onProgress, signal);
  if (kind === "docx") return nonEmpty({ ...plain, ...sections(docxBlocks(data)) });
  if (data.length > MAX_TEXT_FILE) throw new LibraryError(`This file is too large for a text file (the limit is ${MAX_TEXT_FILE / 1024 / 1024} MB).`);
  const text = decodeText(data);
  if (kind === "html") {
    const { title, blocks } = htmlBlocks(text);
    return nonEmpty({ ...plain, title, ...sections(blocks) });
  }
  if (kind === "md") {
    const blocks = markdownBlocks(text);
    return nonEmpty({ ...plain, title: yamlTitle(text) || (blocks.find((b) => b.level === 1)?.text ?? ""), ...sections(blocks) });
  }
  return nonEmpty({ ...plain, ...plainText(text) });
}

function nonEmpty(r: Reading): Reading {
  if (!r.pages.some((p) => p.text.trim())) throw new LibraryError("There's no text in this file.");
  return r;
}

function yamlTitle(md: string): string {
  const m = md.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return "";
  try {
    const t = (parseYaml(m[1]) as { title?: unknown } | null)?.title;
    return typeof t === "string" ? t : "";
  } catch {
    return "";
  }
}

export function decodeText(data: Buffer): string {
  if (data[0] === 0xff && data[1] === 0xfe) return new TextDecoder("utf-16le").decode(data);
  if (data[0] === 0xfe && data[1] === 0xff) return new TextDecoder("utf-16be").decode(data);
  if (data.subarray(0, 8192).includes(0)) throw new LibraryError("This doesn't look like a text file.");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    return new TextDecoder("windows-1252").decode(data);
  }
}

// ---------------------------------------------------------------- PDF

type PdfMessage =
  | { type: "start"; pages: number; title: string }
  | { type: "page"; n: number; label: string; lines: PdfLine[]; failed: boolean }
  | { type: "end" }
  | { type: "error"; name: string; message: string };

function readPdf(data: Buffer, onProgress: (done: number, total: number) => void, signal?: AbortSignal): Promise<Reading> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.mjs", import.meta.url), {
      workerData: { data, maxPages: MAX_PAGES },
      resourceLimits: { maxOldGenerationSizeMb: 1024 },
      execArgv: [],
      env: {},
    });
    const pages: { n: number; label: string; lines: PdfLine[] }[] = [];
    let total = 0;
    let title = "";
    let failed = 0;
    let timer: ReturnType<typeof setTimeout>;
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      void worker.terminate();
      try {
        fn();
      } catch (err) {
        reject(err);
      }
    };
    const fail = (message: string) => finish(() => reject(new LibraryError(message)));
    const onAbort = () => fail("Cancelled.");
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => fail(`Amanuensis gave up on this PDF: ${total ? `page ${pages.length + 1}` : "opening it"} took more than a minute.`), STALL_MS);
    };
    signal?.addEventListener("abort", onAbort);
    alive();
    worker.on("message", (m: PdfMessage) => {
      alive();
      if (m.type === "start") {
        total = m.pages;
        title = m.title;
        onProgress(0, total);
      } else if (m.type === "page") {
        pages.push(m);
        if (m.failed) failed++;
        onProgress(pages.length, total);
      } else if (m.type === "error") {
        fail(
          m.name === "PasswordException"
            ? "This PDF is password-protected. Save a copy without the password, then add that."
            : m.name === "TooManyPages"
              ? `This PDF has ${Number(m.message).toLocaleString("en")} pages; the limit is ${MAX_PAGES.toLocaleString("en")}. Split it and add the parts you need.`
              : "Amanuensis couldn't read this PDF; it may be damaged or only partly downloaded.",
        );
      } else {
        finish(() => {
          const out = pdfPages(pages);
          const blank = out.filter((p) => p.text.length < 12).length;
          const letters = out.reduce((n, p) => n + p.text.length, 0);
          if (letters < 12 * total) throw new LibraryError("This PDF is a scan: its pages are pictures, with no text to search or quote. Run it through text recognition (OCR) first, then add the result.");
          const note = [
            blank ? `${blank} of ${total} pages ${blank === 1 ? "has" : "have"} little or no text (perhaps pictures), so Amanuensis can't search them.` : "",
            failed ? `${capital(counted(failed, "page"))} ${failed === 1 ? "is" : "are"} damaged and couldn't be read.` : "",
          ];
          resolve({ unit: "page", pages: out, title: usableTitle(title), doi: firstDoi(out[0]?.text ?? ""), note: note.filter(Boolean).join(" ") });
        });
      }
    });
    worker.on("error", () => fail("Amanuensis couldn't read this PDF; it may be damaged, or too complex."));
    worker.on("exit", () => fail("Amanuensis couldn't read this PDF; it may be damaged, or too complex."));
  });
}

/** PDF titles are often left over from whatever program made the file. */
export function usableTitle(t: string): string {
  const s = t.replace(/\s+/g, " ").trim();
  return s.length < 6 || s.length > 250 || /^(untitled|microsoft|about:|document\d*$|slide \d|https?:)|\.(docx?|pdf|tex|dvi|indd|qxd|html?|pptx?)$/i.test(s) ? "" : s;
}

export function firstDoi(page: string): string {
  const found = new Set([...page.matchAll(/\b10\.\d{4,9}\/[^\s"<>]+/g)].map((m) => m[0].replace(/[.,;:)\]]+$/, "")));
  return found.size === 1 ? [...found][0] : "";
}

// ---------------------------------------------------------------- HTML

const TAG = /<(\/?)([a-zA-Z][\w:.-]*)([^<>]*)>|[^<]+|</g;
const BLOCK = /^(p|div|h[1-6]|li|tr|section|article|main|pre|blockquote|table|ul|ol|dl|dt|dd|br|hr|figcaption|caption)$/;
const DROP = /^(script|style|noscript|svg|nav|template|iframe|object|head|title|select|button)$/;

export function htmlBlocks(html: string): { title: string; blocks: Block[] } {
  const src = html
    .split("<!--")
    .map((s, i) => (i === 0 ? s : s.includes("-->") ? s.slice(s.indexOf("-->") + 3) : ""))
    .join("");
  const title = entities(src.match(/<title[^<>]*>([^<]*)/i)?.[1] ?? "").replace(/\s+/g, " ").trim();
  const blocks: Block[] = [];
  let text = "";
  let level = 0;
  let pre = false;
  const close = () => {
    const t = pre ? text.trimEnd() : text.replace(/\s+/g, " ").trim();
    if (t.trim()) blocks.push({ level, text: t });
    text = "";
  };
  const re = new RegExp(TAG);
  for (let m = re.exec(src); m; m = re.exec(src)) {
    if (!m[2]) {
      text += entities(m[0]);
      continue;
    }
    const tag = m[2].toLowerCase();
    if (DROP.test(tag) && !m[1] && !m[3].endsWith("/")) {
      const end = new RegExp(`</${tag}[^<>]*>`, "gi");
      end.lastIndex = re.lastIndex;
      if (!end.exec(src)) break;
      re.lastIndex = end.lastIndex;
      continue;
    }
    if (/^t[dh]$/.test(tag)) text += m[1] ? "  " : "";
    if (!BLOCK.test(tag)) continue;
    close();
    if (/^h[1-6]$/.test(tag)) level = m[1] ? 0 : Number(tag[1]);
    if (tag === "pre") pre = !m[1];
  }
  close();
  return { title, blocks };
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", deg: "°", plusmn: "±", micro: "μ", mu: "μ", Omega: "Ω", omega: "ω", times: "×", middot: "·", le: "≤", ge: "≥", ne: "≠", minus: "−", sup2: "²", sup3: "³", frac12: "½", copy: "©", reg: "®", trade: "™", bull: "•", eacute: "é", uuml: "ü", ouml: "ö", auml: "ä", alpha: "α", beta: "β", pi: "π", sigma: "σ", Delta: "Δ" };

export function entities(s: string): string {
  return s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]\w{1,10}));/gi, (all, dec, hex, name) => {
    if (name) return NAMED[name] ?? all;
    const code = dec ? Number(dec) : parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : "";
  });
}

// ---------------------------------------------------------------- Word (.docx)

const MAX_XML = 80 * 1024 * 1024;

/** One file from a zip archive, or null if it isn't there. */
export function unzipEntry(zip: Buffer, wanted: string): Buffer | null {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("not a zip");
  const count = zip.readUInt16LE(end + 10);
  let p = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(p) !== 0x02014b50) throw new Error("bad zip directory");
    const method = zip.readUInt16LE(p + 10);
    const size = zip.readUInt32LE(p + 20);
    const nameLen = zip.readUInt16LE(p + 28);
    const local = zip.readUInt32LE(p + 42);
    if (zip.toString("utf8", p + 46, p + 46 + nameLen) === wanted) {
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + size);
      if (method === 0) return body;
      if (method === 8) return inflateRawSync(body, { maxOutputLength: MAX_XML });
      throw new Error("unsupported compression");
    }
    p += 46 + nameLen + zip.readUInt16LE(p + 30) + zip.readUInt16LE(p + 32);
  }
  return null;
}

export function docxBlocks(data: Buffer): Block[] {
  let doc: string;
  let notes: string;
  let levels: Map<string, number>;
  try {
    const main = unzipEntry(data, "word/document.xml");
    if (!main) throw new Error("no document");
    doc = main.toString("utf8");
    notes = unzipEntry(data, "word/footnotes.xml")?.toString("utf8") ?? "";
    levels = headingStyles(unzipEntry(data, "word/styles.xml")?.toString("utf8") ?? "");
  } catch {
    throw new LibraryError("Amanuensis couldn't read this Word file; it may be damaged. Try opening it in Word and saving it again.");
  }
  const blocks = wordBlocks(doc, levels);
  const foot = wordBlocks(notes, levels);
  return foot.length ? [...blocks, { level: 1, text: "Footnotes" }, ...foot] : blocks;
}

/** Heading styles by id: the ids are localised ("berschrift1"), the names and outline levels aren't. */
function headingStyles(xml: string): Map<string, number> {
  const out = new Map<string, number>();
  for (const style of xml.split("<w:style ").slice(1)) {
    const id = style.match(/w:styleId="([^"]*)"/)?.[1];
    const named = style.match(/<w:name w:val="heading (\d)"/i)?.[1];
    if (id && named) out.set(id, Number(named));
  }
  return out;
}

function wordBlocks(xml: string, levels: Map<string, number>): Block[] {
  const blocks: Block[] = [];
  let text = "";
  let level = 0;
  let inText = false;
  let row: string[] | null = null;
  let cell = "";
  for (const m of xml.matchAll(TAG)) {
    if (!m[2]) {
      if (inText) text += entities(m[0]);
      continue;
    }
    const tag = m[2];
    const closing = m[1] === "/";
    const empty = m[3].endsWith("/");
    if (tag === "w:t" || tag === "m:t") inText = !closing && !empty;
    else if (tag === "w:tab" && !closing) text += "\t";
    else if ((tag === "w:br" || tag === "w:cr") && !closing) text += "\n";
    else if (tag === "w:noBreakHyphen") text += "-";
    else if (tag === "w:pStyle") level = levels.get(m[3].match(/w:val="([^"]*)"/)?.[1] ?? "") ?? level;
    else if (tag === "w:p" && closing) {
      const t = text.replace(/^[\t ]+/, "").trimEnd();
      if (row) cell += (cell && t ? " " : "") + t;
      else if (t) blocks.push({ level, text: t });
      text = "";
      level = 0;
    } else if (tag === "w:tr" && !empty) {
      if (!closing) row = [];
      else if (row) {
        if (row.some(Boolean)) blocks.push({ level: 0, text: row.join(" | ") });
        row = null;
      }
    } else if (tag === "w:tc" && closing) {
      row?.push(cell);
      cell = "";
    }
  }
  return blocks;
}

