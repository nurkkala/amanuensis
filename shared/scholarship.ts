// Shapes shared by the server and the browser for references, paper search and the citation check.
import { z } from "zod";
import type { CslItem, Paper, WorkNotice } from "./csl";
import type { Author } from "./schemas";

export const CITATION_VERDICTS = ["supported", "partly", "not_supported", "cant_tell"] as const;
export type CitationVerdict = (typeof CITATION_VERDICTS)[number];

/** What the model returns when judging one citation. Kept simple so small local models manage it. */
export const CitationJudgementSchema = z.object({
  verdict: z.enum(CITATION_VERDICTS).describe("supported, partly, not_supported or cant_tell."),
  quote: z.string().describe("The one passage of the source text your verdict rests on, copied character for character. Empty string only for cant_tell."),
  explanation: z.string().describe("One or two sentences to the author: what the source says about this, and what differs if anything does."),
});
export type CitationJudgement = z.infer<typeof CitationJudgementSchema>;

/** What was read of the source: the author's own copy, open full text, the abstract, the web page, or nothing. */
export type CitationBasis = "attachment" | "fulltext" | "abstract" | "page" | "none";

export interface CitationResult {
  verdict: CitationVerdict;
  explanation: string;
  /** Verified: these words are in the text that was read. */
  quote: string;
  /** The sentence of the source the quote comes from. */
  context: string;
  basis: CitationBasis;
  /** Where the text came from, e.g. "PubMed" or a file name. */
  basisLabel: string;
  /** Where in the source the quote is, e.g. "p. 12", when its text came with page labels. */
  where: string;
  url: string;
  notice?: WorkNotice;
  author?: Author;
}

/** One reference to add, or why it couldn't be found. */
export interface Resolved {
  input: string;
  item?: CslItem;
  notice?: WorkNotice;
  /** Something the author should know, e.g. only the link could be saved. */
  warning?: string;
  error?: string;
}

export interface PaperSearch {
  papers: Paper[];
  /** Services that didn't answer, in plain words. */
  notes: string[];
}

export interface ZoteroItem {
  key: string;
  library: string;
  item: CslItem;
}
