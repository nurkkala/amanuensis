// Does a cited source support the sentence that cites it?
import { plainText } from "../../shared/csl";
import { CitationJudgementSchema, type CitationJudgement, type CitationResult } from "../../shared/scholarship";
import type { DocContext } from "../../shared/schemas";
import type { Backend } from "../backends/types";
import { persona } from "../prompts";
import { citationCheckPrompt } from "../prompts/scholarship";
import { citationText, placeOf, type CitedReference, type SourceText } from "./evidence";
import { onlyTitle, selectPassages, verifyQuote } from "./quotes";

/** Hold the model to its evidence: every verdict but "can't tell" needs words that are really in the source. */
export function settle(j: CitationJudgement, source: SourceText, title: string): CitationResult {
  const base = { basis: source.basis, basisLabel: source.label, url: source.url, notice: source.notice };
  const none = { quote: "", context: "", where: "" };
  const found = j.quote.trim() ? verifyQuote(j.quote, source.text) : null;
  if (j.verdict === "cant_tell") return { ...base, verdict: "cant_tell", explanation: j.explanation, ...(found ? { quote: found.quote, context: found.context, where: placeOf(source, found.at) } : none) };
  if (!found) {
    const why = j.quote.trim() ? "The AI gave a verdict, but the words it quoted aren't in the source, so the verdict was set aside." : "The AI gave a verdict without quoting the source, so it was set aside.";
    return { ...base, verdict: "cant_tell", explanation: `${why} Read the source to check this one.`, ...none };
  }
  if (j.verdict !== "not_supported" && onlyTitle(found.quote, title))
    return { ...base, verdict: "cant_tell", explanation: "Only the source's title bears this out, which isn't enough to go on. Read the source to check this one.", ...none };
  return { ...base, verdict: j.verdict, explanation: j.explanation, quote: found.quote, context: found.context, where: placeOf(source, found.at) };
}

export interface CheckRequest {
  docId: string;
  statement: string;
  paragraph: string;
  reference: CitedReference;
  /** How many other sources the same sentence cites. */
  others: number;
}

export async function checkCitation(backend: Backend, ctx: DocContext, req: CheckRequest, signal?: AbortSignal): Promise<CitationResult> {
  const source = await citationText(req.reference, req.docId, signal);
  if (source.basis === "none")
    return {
      verdict: "cant_tell",
      explanation: "Amanuensis couldn't read this source: no abstract or open page was found. A title alone isn't enough to judge by.",
      quote: "",
      context: "",
      where: "",
      basis: "none",
      basisLabel: "",
      url: source.url,
      notice: source.notice,
    };
  const shown = selectPassages(source.text, req.statement);
  const { data } = await backend.generateJson({
    system: persona({ ...ctx, outline: [] }),
    prompt: citationCheckPrompt(req.statement, req.paragraph.slice(0, 2500), req.reference, shown, source.basis, req.others),
    schema: CitationJudgementSchema,
    name: "citation_check",
    web: false,
    effort: "medium",
    signal,
  });
  return settle(data, source, plainText(req.reference.title));
}
