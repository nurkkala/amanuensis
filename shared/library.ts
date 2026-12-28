// The document's library: the author's own sources (PDFs, specs, notes…) and how a
// place in one of them is written down.

export type LibraryKind = "pdf" | "docx" | "md" | "html" | "txt";

export interface LibraryFile {
  id: string;
  /** The name of the file as added. */
  name: string;
  /** What the author calls it; editable. */
  title: string;
  kind: LibraryKind;
  size: number;
  addedAt: number;
  sha256: string;
  status: "processing" | "ready" | "error";
  /** While processing: pages read so far. */
  progress?: { done: number; total: number };
  error?: string;
  /** Something the author should know, e.g. that some pages have no text. */
  note?: string;
  pages: number;
  /** "page" for PDFs and paginated text; "section" for headings; "part" for plain runs of text. */
  unit: LibraryUnit;
  words: number;
  /** Stable key used to cite this file before it has a reference in the document. */
  citeKey: string;
  /** The document reference (front matter id) this file is the text of; "" if none yet. */
  referenceId: string;
  /** The DOI printed on a PDF's first page, if there is exactly one. */
  doi: string;
}

export type LibraryUnit = "page" | "section" | "part";

export interface LibraryPage {
  /** 1-based position in the file. */
  n: number;
  /** Where this is, as a reader would say it: "p. 12", "sec. 3.2", "“Scope”", "part 2". */
  where: string;
  text: string;
}

export interface LibraryPassage {
  fileId: string;
  title: string;
  n: number;
  where: string;
  text: string;
}

export interface LibraryPlace {
  fileId: string;
  n: number;
  where: string;
}

/** Library sources travel in `Source.url` as library:<file>/<page>/<where>. */
export function libraryUrl(p: LibraryPlace): string {
  return `library:${p.fileId}/${p.n}/${encodeURIComponent(p.where)}`;
}

export function isLibraryUrl(url: string): boolean {
  return url.startsWith("library:");
}

export function parseLibraryUrl(url: string): LibraryPlace | null {
  const m = url.match(/^library:([a-f0-9]{12})\/(\d+)\/(.*)$/);
  if (!m) return null;
  try {
    return { fileId: m[1], n: Number(m[2]), where: decodeURIComponent(m[3]) };
  } catch {
    return null;
  }
}

/** The Pandoc locator for a place, or "" when Pandoc has no way to say it. */
export function locatorOf(where: string): string {
  return /^(pp?|sec)\. [\w.–-]+$/.test(where) ? where : "";
}
