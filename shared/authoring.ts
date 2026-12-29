// Figures, captions and diagrams: shapes shared by the editor and the server.
import { z } from "zod";
import type { FigureLanguage } from "./figures";

/** A picture stored with a document. */
export interface StoredImage {
  /** As written in the Markdown: assets/<docId>/<name>. */
  src: string;
}

export const FigureSchema = z.object({
  source: z.string().describe("The figure's source, without a code fence"),
  caption: z.string().describe("A short caption, without a number or a final full stop"),
});
export type FigureDraft = z.infer<typeof FigureSchema>;

/** Longer sources than this can't be changed by asking: part of them would be lost. */
export const MAX_REVISED = 12_000;

export interface FigureRequest {
  language: FigureLanguage;
  /** What the author asked for, in their words. */
  description: string;
  /** The passage to draw, when there is one. */
  selection: string;
  /** The text around the place it goes, for its terms. */
  nearby: string;
  /** A figure to change, rather than drawing a new one. */
  existing?: { source: string; caption: string };
  /** How this design should differ from others drawn for the same request. */
  approach?: string;
  /** What the author asked for before, oldest first. */
  earlier?: string[];
  /** A first attempt that couldn't be drawn, and what was wrong. */
  failed?: { source: string; error: string };
}

export const CAPTION_KINDS = ["figure", "table", "diagram", "listing"] as const;
export type CaptionKind = (typeof CAPTION_KINDS)[number];

export const CaptionSchema = z.object({
  text: z.string().describe("The caption or alt text on its own"),
});

export interface CaptionRequest {
  kind: CaptionKind;
  want: "caption" | "alt";
  /** What there is now. */
  current: string;
  /** The table, code or diagram source. Empty for a picture: pictures are never sent. */
  content: string;
  /** The text around it, and the sentences that refer to it. */
  nearby: string;
  /** The picture's file name, which often says what it shows. */
  name: string;
}
