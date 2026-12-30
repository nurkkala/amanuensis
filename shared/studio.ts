// The figure studio: what the editor and the server say to each other, and what is remembered about each figure.
import { z } from "zod";
import type { ChartDesign, ColumnSummary } from "./chart/design";
import { FIGURE_LANGUAGES } from "./figures";

export const FIGURE_KINDS = ["diagram", "chart", "illustration"] as const;
export type FigureKind = (typeof FIGURE_KINDS)[number];
export const LANGUAGE_OF = { diagram: "mermaid", chart: "chart", illustration: "illustration" } as const;

// ------------------------------------------------------------------ suggesting

export const SuggestionsSchema = z.object({
  figures: z.array(
    z.object({
      block: z.number().int().describe("Number of the block to put the figure after"),
      kind: z.enum(FIGURE_KINDS),
      shows: z.string().describe("What the figure would show, in under 25 words"),
      reason: z.string().describe("Why it would help the reader here, in one short sentence"),
    }),
  ),
});
export type SuggestedFigure = z.infer<typeof SuggestionsSchema>["figures"][number];

/** One numbered part of the document, as the model sees it. */
export interface DocBlock {
  n: number;
  kind: "heading" | "text" | "table" | "number-table" | "figure" | "other";
  text: string;
}

// ------------------------------------------------------------------ designing a chart

export interface ChartRequest {
  columns: ColumnSummary[];
  rows: number;
  /** What the author asked for. */
  description: string;
  nearby: string;
  /** The design now, when it's being changed. */
  current?: Partial<ChartDesign>;
  approach?: string;
  /** What the author asked for before, oldest first. */
  earlier?: string[];
  failed?: { design: string; error: string };
}

// ------------------------------------------------------------------ remembered beside the document

const MAX_REQUEST = 500;
const MAX_REQUESTS = 12;
/** The requests that led to a figure, with one more. The first says what it's for, so it's kept longest. */
export function withRequest(asked: readonly string[] | undefined, words: string): string[] {
  const all = [...(asked ?? []), words.replace(/\s+/g, " ").trim().slice(0, MAX_REQUEST)].filter(Boolean);
  return all.length > MAX_REQUESTS ? [all[0], ...all.slice(1 - MAX_REQUESTS)] : all;
}
/** A list of requests from the browser, cut to size. */
export const cleanRequests = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []).slice(-MAX_REQUESTS).map((x) => x.slice(0, MAX_REQUEST));

const Text = z.string().max(200_000);
export const VersionSchema = z.object({ language: z.enum(FIGURE_LANGUAGES), source: Text, caption: z.string().max(2000), note: z.string().max(400), /** The AI that made it. */ by: z.string().max(200).optional(), /** When the AI made it. */ at: z.number().optional(), /** What the author asked for on the way to it, oldest first. */ asked: z.array(z.string().max(MAX_REQUEST)).max(MAX_REQUESTS).optional() });
export type FigureVersion = z.infer<typeof VersionSchema>;

export const BasisSchema = z.discriminatedUnion("kind", [
  /** Paragraphs, list items and so on, or the selected parts of them. `whole`: complete blocks, so a new list item counts as a change. */
  z.object({ kind: z.literal("text"), parts: z.array(Text).max(400), whole: z.boolean() }),
  z.object({ kind: z.literal("table"), label: z.string().max(200), data: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }) }),
]);
/** What a figure was drawn from, as it read at the time. */
export type Basis = z.infer<typeof BasisSchema>;

export const FigureRecordSchema = z.object({
  id: z.string().max(40),
  /** How to find the figure again: its label, or else the fingerprint of its source. */
  label: z.string().max(200),
  hash: z.string().max(40),
  basis: BasisSchema.nullable(),
  /** The diagram or chart a hand-edited SVG was made from. */
  original: VersionSchema.nullable(),
  versions: z.array(VersionSchema).max(30),
  at: z.number(),
});
export type FigureRecord = z.infer<typeof FigureRecordSchema>;
export const FiguresFileSchema = z.object({ v: z.literal(1), figures: z.array(z.unknown()) });
