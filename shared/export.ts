// Shapes shared by the Export dialog and the export server.
import { z } from "zod";

export const EXPORT_FORMATS = ["docx", "pdf", "latex", "html", "text", "markdown"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

/** The oldest release the exporter works with. */
export const PANDOC_MINIMUM = "3.6.1";

export const EXPORT_LOOKS = ["clean", "manuscript", "handout"] as const;
export type ExportLook = (typeof EXPORT_LOOKS)[number];

export const PDF_ENGINES = ["typst", "tectonic", "xelatex", "chrome", "weasyprint"] as const;
export type PdfEngine = (typeof PDF_ENGINES)[number];

/** Remembered for each document. Every field has a default, so older saved choices still load. */
export const ExportOptionsSchema = z.object({
  format: z.enum(EXPORT_FORMATS).catch("docx"),
  /** A citation style's id, from ExportInfo.styles. */
  style: z.string().catch("apa"),
  look: z.enum(EXPORT_LOOKS).catch("clean"),
  /** The id of the author's own Word template, or "" for one of the built-in looks. */
  template: z.string().catch(""),
  engine: z.enum(["auto", ...PDF_ENGINES]).catch("auto"),
  paper: z.enum(["letter", "a4"]).catch("letter"),
  toc: z.boolean().catch(false),
  numbered: z.boolean().catch(false),
  /** Curriculum material: "Lesson 1.2: " in front of the headings, in place of section numbers. */
  partNames: z.boolean().catch(true),
  titleBlock: z.boolean().catch(true),
  author: z.string().max(500).catch(""),
  date: z.string().max(100).catch(""),
  /** Show the hidden notes on what each section is for. */
  notes: z.boolean().catch(false),
  /** Download images the document links to on the web, so the file has them. */
  remoteImages: z.boolean().catch(true),
});
export type ExportOptions = z.infer<typeof ExportOptionsSchema>;

export interface LibraryItem {
  id: string;
  name: string;
  /** Added by the author (so it can be removed), rather than shipped with Amanuensis. */
  own: boolean;
}

export interface ExportInfo {
  /** Null when Pandoc isn't installed; `tooOld` when it is, but can't be used. */
  pandoc: { version: string; tooOld: boolean } | null;
  /** The PDF engines found, best first. */
  engines: { id: PdfEngine; label: string }[];
  styles: LibraryItem[];
  templates: LibraryItem[];
  options: ExportOptions;
  document: {
    citations: boolean;
    curriculum: boolean;
    sectionNotes: number;
    /** Hosts of images on the web. */
    remoteImageHosts: string[];
  };
}

export interface ExportWarning {
  kind: "citation" | "math" | "image" | "reference" | "other";
  message: string;
  /** The technical text behind it, when there's more to say. */
  detail?: string;
}

export interface ExportRequest {
  options: ExportOptions;
  /** False for a one-off that shouldn't change what the dialog offers next time. "look" remembers all but the format. */
  remember?: boolean | "look";
  /**
   * Drawn figures: diagramKey(source of a ```mermaid block, its language) → SVG. (See shared/figures.ts.) Blocks without one stay
   * as code. Render with `htmlLabels: false` where possible; plain SVG text converts best.
   */
  diagrams?: Record<string, string>;
}

export interface ExportResult {
  /** Fetch it from /api/export/files/<file>, within a few minutes. */
  file: string;
  name: string;
  size: number;
  warnings: ExportWarning[];
}

/** SHA-256 (hex) of a diagram's source, without the white space around it. Same in the browser and the server. */
export async function diagramKey(source: string, language = "mermaid"): Promise<string> {
  const bytes = new TextEncoder().encode(language === "mermaid" ? source.trim() : `${language}\n${source.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
