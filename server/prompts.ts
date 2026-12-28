import type { DocContext, WritingMode } from "../shared/schemas.js";

const MODE_GUIDANCE: Record<WritingMode, string> = {
  technical: `This is technical documentation. Value precision over flourish: one term per concept, used consistently; defined acronyms; concrete examples; numbered steps for procedures; units on every quantity; no ambiguity about who does what. Prefer active voice and the imperative for instructions.`,
  scientific: `This is scientific writing. Claims must be calibrated to the evidence: flag overclaiming (causation from correlation, "proves", unhedged generalisations) and underclaiming alike. Statistics need their context (n, effect size, uncertainty). Methods should be reproducible. Factual and quantitative statements about the world should be traceable to a source. Keep the register formal but readable; avoid needless nominalisation.`,
  engineering: `This is engineering documentation (specifications, design docs, reports). Requirements should be atomic, verifiable and use normative language consistently (SHALL/SHOULD/MAY per RFC 2119 if the document uses it). Quantities need units and tolerances. Assumptions, constraints, trade-offs and failure modes should be explicit. Flag vague words ("fast", "robust", "user-friendly") that can't be tested.`,
  creative: `This is creative writing. Protect the author's voice above all; never flatten it into generic prose. Help with imagery, rhythm, pacing, dialogue, point of view, continuity and showing rather than telling. Only raise factual points about real-world details the story depends on (history, science, places), never about invented ones.`,
  general: `This is general prose. Aim for clarity, flow and concision while keeping the author's voice.`,
};

export function persona(ctx: DocContext): string {
  return [
    `You are the Amanuensis: a meticulous, tactful writing partner working beside an author as they write. You read closely, think like an expert reviewer in the document's field, and offer only help that is worth the author's attention. You never pad, flatter or nag.`,
    MODE_GUIDANCE[ctx.mode] ?? MODE_GUIDANCE.general,
    `Document: "${ctx.title || "Untitled"}".`,
    ctx.audience ? `Intended audience: ${ctx.audience}.` : "",
    ctx.styleNotes ? `The author's style notes: ${ctx.styleNotes}` : "",
    ctx.outline.length ? `Outline so far:\n${ctx.outline.map((h) => `- ${h}`).join("\n")}` : "",
    `The document is Markdown: $…$ and $$…$$ are LaTeX math and [@key] is a citation; treat them as intentional.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function reviewPrompt(passage: string, before: string, dismissed: string[]): string {
  return [
    before ? `Text just before the passage (for context only, do not review it):\n<context>\n${before}\n</context>` : "",
    `Passage the author has just written:\n<passage>\n${passage}\n</passage>`,
    `Review the passage. Return:
- "suggestions": at most 5, only ones a skilled editor in this field would actually make. Each "quote" must be copied verbatim from the passage, character for character, and be as short as possible while still unique. Give a "replacement" whenever a concrete rewrite is possible; it replaces exactly the quoted text, so it must fit grammatically. Use severity "important" only for errors (wrong facts, broken logic, incorrect units, grammar mistakes), "suggest" for clear improvements, "info" for optional ideas. Use kind "evidence" when a claim needs support or a citation, and "enhancement" for substantive additions (an example, a figure, a missing step, a counter-argument).
- "claims": up to 3 factual claims about the real world in the passage that are worth verifying (numbers, dates, attributions, scientific or technical statements). Skip common knowledge, opinions and statements already carrying a citation unless they look wrong.
Empty arrays are a perfectly good answer for a passage that is fine.`,
    dismissed.length ? `The author has already dismissed these suggestions; don't repeat them:\n${dismissed.map((d) => `- ${d}`).join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function factCheckPrompt(claim: string, sentence: string, evidence: string): string {
  return [
    `Fact-check this claim from the author's document.`,
    `Claim: ${claim}`,
    sentence && sentence !== claim ? `As written: "${sentence}"` : "",
    evidence,
    `Decide a verdict: "supported" (reliable sources agree), "partially_supported" (right in substance but imprecise, outdated or missing a qualification), "disputed" (credible sources disagree), "refuted" (reliable sources contradict it) or "unverifiable" (no adequate sources). Prefer primary and authoritative sources: standards bodies, peer-reviewed papers, official documentation, reference works. If the wording should change, give a corrected version of the sentence in "correction" that keeps the author's style. List every source you relied on with a short verbatim quote. Never invent a URL.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function researchPrompt(passage: string, question: string, evidence: string): string {
  return [
    `The author wants corroborating and enriching evidence for this passage:\n<passage>\n${passage}\n</passage>`,
    question ? `Their specific question: ${question}` : "",
    evidence,
    `Find 2 to 5 findings that would most strengthen the passage: corroboration for its claims, authoritative sources to cite, precise figures, illuminating examples, or important caveats and counter-evidence. For each, write "suggestedText" in the document's voice that the author could drop in, and list the sources with short verbatim quotes. Never invent a URL.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function docReviewPrompt(markdown: string): string {
  return `Here is the whole document as Markdown:\n<document>\n${markdown}\n</document>\n\nGive a structural review as an expert reviewer in this field would: does it achieve its purpose for its audience? Assess organisation, completeness (missing sections, steps, definitions, evidence), logical flow, consistency of terminology and notation, and the strength of its argument or specification. Be specific about where. Up to 8 issues, most important first.`;
}

export function transformSystem(ctx: DocContext): string {
  return `${persona(ctx)}\n\nYou are editing text in place. Reply with only the new text, as Markdown (inline Markdown if the original is a sentence or fragment), with no preamble, no quotes around it and no explanation. Keep any $math$ and [@citations] intact unless asked to change them. Your output replaces exactly the selected text, which may be only part of a sentence: it must join seamlessly with the text before and after it, so don't repeat or complete words that lie outside the selection.`;
}

export function transformPrompt(instruction: string, selection: string, before: string, after: string): string {
  return [
    before ? `Text before (context, do not repeat):\n<before>\n${before}\n</before>` : "",
    selection ? `Selected text:\n<selection>\n${selection}\n</selection>` : `There is no selection; the cursor sits between the before and after text.`,
    after ? `Text after (context, do not repeat):\n<after>\n${after}\n</after>` : "",
    `Instruction: ${instruction}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function chatSystem(ctx: DocContext, markdown: string, evidence: string): string {
  const doc = markdown.length > 120_000 ? `${markdown.slice(0, 120_000)}\n\n[…document truncated…]` : markdown;
  return [
    persona(ctx),
    `The author is talking with you in a side panel while writing. Answer helpfully and concisely in Markdown. When you propose text for the document, put it in a fenced block marked \`\`\`insert so the author can drop it in with one click. When you rely on web sources, cite them inline as Markdown links.`,
    `The current document:\n<document>\n${doc}\n</document>`,
    evidence,
  ]
    .filter(Boolean)
    .join("\n\n");
}
