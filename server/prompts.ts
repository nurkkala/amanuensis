import { docLevel, kindWords, levels, levelsAboveOutcomes, levelsBelow, levelWord, outcomesLevel, plural, topLevel, withArticle, type Level } from "../shared/curriculum.js";
import type { DocContext, Settled, WritingMode } from "../shared/schemas.js";

const MODE_GUIDANCE: Record<WritingMode, string> = {
  technical: `This is technical documentation. Value precision over flourish: one term per concept, used consistently; defined acronyms; concrete examples; numbered steps for procedures; units on every quantity; no ambiguity about who does what. Prefer active voice and the imperative for instructions.`,
  scientific: `This is scientific writing. Claims must be calibrated to the evidence: flag overclaiming (causation from correlation, "proves", unhedged generalisations) and underclaiming alike. Statistics need their context (n, effect size, uncertainty). Methods should be reproducible. Factual and quantitative statements about the world should be traceable to a source. Keep the register formal but readable; avoid needless nominalisation.`,
  engineering: `This is engineering documentation (specifications, design docs, reports). Requirements should be atomic, verifiable and use normative language consistently (SHALL/SHOULD/MAY per RFC 2119 if the document uses it). Quantities need units and tolerances. Assumptions, constraints, trade-offs and failure modes should be explicit. Flag vague words ("fast", "robust", "user-friendly") that can't be tested.`,
  curriculum: "", // see curriculumGuidance: it depends on the levels in Settings
  creative: `This is creative writing. Protect the author's voice above all; never flatten it into generic prose. Help with imagery, rhythm, pacing, dialogue, point of view, continuity and showing rather than telling. Only raise factual points about real-world details the story depends on (history, science, places), never about invented ones.`,
  general: `This is general prose. Aim for clarity, flow and concision while keeping the author's voice.`,
};

/** The levels as the author has named them, in the words the prompts need. */
function levelTerms() {
  const all = levels();
  const owner = levelWord(outcomesLevel());
  const above = levelsAboveOutcomes().map(levelWord);
  const below = levelsBelow(outcomesLevel()).map(levelWord);
  return { all, owner, owners: plural(owner), bigger: above.join(" or "), above, below };
}

function curriculumGuidance(): string {
  const { all, owner, owners, bigger, above, below } = levelTerms();
  const chain = all.slice(0, -1).map((l, i) => `${withArticle(levelWord(l))} contains ${plural(levelWord(all[i + 1]))}`);
  const marks = all.slice(1).filter((l) => l !== levelWord(l)).map((l) => `{.${l}} is ${withArticle(levelWord(l))}`);
  return `This is technical training material. Judge it as an instructional designer and a subject-matter expert would.
- It is organised as a hierarchy: ${chain.length > 1 ? `${chain.slice(0, -1).join(", ")}, and ${chain[chain.length - 1]}` : chain[0]}. A document may cover the whole hierarchy or one part of it, and may skip levels it doesn't need. These are the author's words for these things. Use them, and no others, even where the document still says something else${all.some((l) => levelWord(l) === "module") ? "" : ' (such as "module")'}.${marks.length ? ` A heading may be marked with its level: ${marks.join(", ")}.` : ""}
- Speak of learning outcomes, not objectives. An outcome says what the learner can do afterwards. It should be specific and measurable, using observable verbs (configure, explain, diagnose, compare) rather than "understand", "learn" or "know about". Outcomes belong to ${owners}, and only ${owners} state them. The outcomes of ${withArticle(above[0])}${above.length > 1 ? ` or ${above.slice(1).join(" or ")}` : ""} are simply those of its ${owners}: don't ask for separate ones${below.length ? `, and don't give ${below.map(plural).join(" or ")} their own` : ""}.
- Assessment is formative (during learning, low stakes, to give feedback) or summative (at the end of ${withArticle(bigger)}, to judge whether outcomes were met). A quiz is only one type: practicals, projects, assignments, case studies, presentations, portfolios, discussions, peer review and self-assessment are others. The type should suit the outcome: "configure" calls for doing, not for multiple choice.
- Keep outcomes, content, practice and assessment aligned: every ${owner}'s outcomes are taught and practised in it, checked formatively and, by the end of the ${bigger}, assessed summatively. Nothing is assessed that wasn't taught. Point out gaps either way.
- Prerequisites should be stated, and nothing should be used before it is introduced. Introduce one new idea at a time, build from the concrete to the abstract, and follow worked examples with practice.
- Watch the learner's cognitive load: break up long passages, define jargon on first use, and keep terms consistent across ${owners}.
- Exercises and labs must be doable exactly as written: name the versions, setup and starting state; give the expected output or answer; and warn about common mistakes. Hands-on steps are numbered and in the imperative.
- Quiz questions should test the outcome, not trivia or reading comprehension. Distractors should be plausible, reflect real misconceptions, and not give the answer away. Answers come with a short explanation. Other assessments need clear criteria; summative ones need a rubric or a pass mark.
- Address the learner directly ("you") in a warm, encouraging register that doesn't talk down. Examples should be realistic and inclusive.
- Technical facts, commands, APIs and version details must be accurate and current. Flag anything that is likely out of date.`;
}

export function persona(ctx: DocContext): string {
  return [
    `You are Amanuensis: a meticulous, tactful writing partner working beside an author as they write. You read closely, think like an expert reviewer in the document's field, and offer only help that is worth the author's attention. You never pad, flatter or nag.`,
    ctx.mode === "curriculum" ? curriculumGuidance() : (MODE_GUIDANCE[ctx.mode] ?? MODE_GUIDANCE.general),
    `Document: "${ctx.title || "Untitled"}".`,
    ctx.mode === "curriculum" ? `The document as a whole is ${withArticle(levelWord(docLevel(ctx.level)))}.` : "",
    ctx.purpose ? `What the document is for: ${ctx.purpose}` : "",
    ctx.audience ? `Intended audience: ${ctx.audience}.` : "",
    ctx.styleNotes ? `The author's style notes: ${ctx.styleNotes}` : "",
    ctx.style ? `The author's style guide. Follow it, and never suggest anything that goes against it:\n${ctx.style}` : "",
    ctx.outline.length ? `Outline so far:\n${ctx.outline.map((h) => `- ${h}`).join("\n")}` : "",
    `The document is Markdown: $…$ and $$…$$ are LaTeX math and [@key] is a citation (it may have more, like [see @key, p. 4]), and [^1] refers to a footnote; treat them as intentional. A hidden \`<!-- intent: … -->\` comment under a heading is the author's note on what that section is for: it is not part of the text, but judge the section against it.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

export function reviewPrompt(passage: string, before: string, { dismissed, accepted, changed }: Settled): string {
  return [
    before ? `Text just before the passage (for context only, do not review it):\n<context>\n${before}\n</context>` : "",
    `Passage the author has just written:\n<passage>\n${passage}\n</passage>`,
    `Review the passage. Return:
- "suggestions": at most 5, only ones a skilled editor in this field would actually make. Each "quote" must be copied verbatim from the passage, character for character, and be as short as possible while still unique. Give a "replacement" whenever a concrete rewrite is possible; it replaces exactly the quoted text, so it must fit grammatically. Use severity "important" only for errors (wrong facts, broken logic, incorrect units, grammar mistakes), "suggest" for clear improvements, "info" for optional ideas. Use kind "evidence" when a claim needs support or a citation, and "enhancement" for substantive additions (an example, a figure, a missing step, a counter-argument).
- "claims": up to 3 factual claims about the real world in the passage that are worth verifying (numbers, dates, attributions, scientific or technical statements). Skip common knowledge, opinions and statements already carrying a citation unless they look wrong.
Empty arrays are a perfectly good answer for a passage that is fine. Don't suggest a change only because another wording is possible.`,
    changed
      ? `You have reviewed this passage before. ${changed.length ? `Only these sentences are new or changed since then:\n<changed>\n${changed.join("\n")}\n</changed>\nKeep to them. In the rest of the passage` : "No sentence in it is new. In it"}, report only outright errors, with severity "important".`
      : "",
    accepted.length ? `The author has already made these changes at your suggestion. That wording is settled: don't change it back or rework it.\n${accepted.map((a) => `- "${a.was}" became "${a.now}"`).join("\n")}` : "",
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

export function alignmentPrompt(markdown: string): string {
  const doc = markdown.length > 120_000 ? `${markdown.slice(0, 120_000)}\n\n[…document truncated…]` : markdown;
  const { owner, owners, bigger } = levelTerms();
  return `Here is training material as Markdown:\n<document>\n${doc}\n</document>

Check its constructive alignment, as an instructional designer would.
1. List the learning outcomes, ${owner} by ${owner}: ${owners} own the outcomes. Use the ones the document states, verbatim, whether it calls them outcomes or objectives. For ${withArticle(owner)} that states none, infer the 1 to 4 outcomes its content actually serves and mark them stated=false. Outcomes stated for ${withArticle(bigger)} belong with the ${owner} that teaches them.${owner === "lesson" ? "" : ` In the field "lesson", give the heading of the ${owner}.`}
2. For each outcome, find where it is taught, where the learner practises it, where a formative assessment checks it (during learning, for feedback) and where a summative assessment judges it (at the end, for a result; it is often in the assessment of the ${bigger}, not of the ${owner}). Headings may be marked {.formative} or {.summative}; otherwise judge by how the assessment is used. Give each location as a short verbatim quote from that spot (copied exactly, so it can be found by searching), or an empty string if there is none. Don't stretch: a passing mention is not teaching, and reading is not practice.
3. Judge whether each outcome is measurable; if not, give a measurable rewording. In "gap", also say if the type of assessment doesn't suit the outcome.
4. List orphans: exercises, assessments or substantial sections that serve no outcome.
5. Give up to 6 concrete, prioritised suggestions to close the gaps.`;
}

export type Placement = "replace" | "insert";

const OUTLINE_GUIDE: Record<string, string> = {
  scientific: "For a paper or report, follow the conventions of the field (typically introduction, methods, results, discussion, limitations, conclusion), adapted to the work.",
  engineering: "For a specification or design document, cover scope and context, requirements, design and alternatives considered, interfaces, verification, risks and open questions, as the document needs.",
  technical: "For technical documentation, decide whether each part is a tutorial, a how-to guide, a reference or an explanation, and don't mix them; put prerequisites before procedures.",
  creative: "For creative work, outline by movement or scene, noting what changes in each, and keep it loose: it's a map, not a cage.",
  general: "Organise so each section has one job and leads naturally to the next.",
};

/** How to lay out curriculum material, given what the document as a whole is. */
export function curriculumGuide(level: Level): string {
  const { all, owner, bigger, above, below: under } = levelTerms();
  const below = levelsBelow(level).map(levelWord);
  const me = levelWord(level);
  const depth = below.length ? `Its parts are, from the top: ${below.map((l, i) => `${plural(l)} at heading level ${Math.min(6, i + 1)}`).join(", ")}. Keep the document title in metadata. Begin each immediate child at heading level 1.` : `It is a single ${me}, so it needs no lower levels.`;
  const none = [...above, ...under];
  return `The document is ${withArticle(me)}, in the hierarchy ${all.map(levelWord).join(" > ")}. ${depth} Other sections (outcomes, prerequisites, a lab, a summary, an assessment) sit one heading level below the part they belong to, or at level 1 if they belong to the whole ${me}. Give each section's "kind". Use "lab", "exercise" or "practice" for hands-on activities, "formative" or "summative" for assessments. Leave numbering to the editor.
Only ${plural(owner)} have learning outcomes (never call them objectives): each ${owner} starts with them, and ${withArticle(none.length > 1 ? `${none.slice(0, -1).join(", ")} or ${none[none.length - 1]}` : none[0])} has no outcomes section of its own. ${withArticle(owner).replace(/^a/, "A")} moves from its outcomes through its ${under.length ? plural(under[0]) : "content"} and a worked example to practice and a formative assessment. ${withArticle(bigger).replace(/^a/, "A")} ends with a summative assessment of its ${plural(owner)}' outcomes. Choose types of assessment that suit the outcomes: a quiz is only one of them. Name parts by their subject alone: a title never begins with its level or a number ("Unit 2:"), which the app shows beside it.${level === topLevel() && below.length > 2 ? ` For a whole ${me}, plan ${plural(below[0])} and their ${plural(below[1])}, and leave the levels below for later unless asked.` : ""}`;
}

export function outlinePrompt(action: string, markdown: string, description: string, target: string, mode: string, proposal = "", instruction = "", level: Level = docLevel()): string {
  const doc = markdown.length > 120_000 ? `${markdown.slice(0, 120_000)}\n\n[…document truncated…]` : markdown;
  const guide = mode === "curriculum" ? curriculumGuide(level) : (OUTLINE_GUIDE[mode] ?? OUTLINE_GUIDE.general);
  const has = doc.trim() ? `The document so far:\n<document>\n${doc}\n</document>` : "The document is empty.";
  const about = description.trim() ? `What the author is making, in their words:\n<description>\n${description}\n</description>` : "";
  switch (action) {
    case "revise":
      return [
        has,
        about,
        `You proposed this outline (the author may have edited it since):\n<proposal>\n${proposal}\n</proposal>`,
        `The author asks: ${instruction}`,
        `Return the complete revised outline: every section that should remain, in order, with its level and one-sentence intent, changed as the author asks. Keep everything they didn't ask to change as it is, including their wording. Use "note" to say briefly what you changed. ${guide}`,
      ]
        .filter(Boolean)
        .join("\n\n");
    case "expand":
      return [has, about, `Break the section headed "${target}" into subsections, one level below it. Return only the new subsections (not the section itself), in order, each with a one-sentence intent. Build on what the section already says and on its intent note; don't duplicate sections that already exist elsewhere. ${guide}`].filter(Boolean).join("\n\n");
    case "missing":
      return [has, about, `Which sections does this document lack, given its purpose, audience and kind of writing? Suggest only additions that matter (at most 6), each placed after an existing heading (give that heading's exact text). Empty additions are a fine answer for a well-structured document. ${guide}`].filter(Boolean).join("\n\n");
    case "restructure":
      return [has, about, `Would a different order of the existing sections serve the reader better? Propose moves of whole sections (a heading and everything under it), giving headings by their exact text. Keep moves to a minimum, and propose none if the order is already good. ${guide}`].filter(Boolean).join("\n\n");
    default:
      return [has, about, `Propose an outline for this document: headings starting at level ${mode === "curriculum" ? 1 : 2} with the document title kept in metadata. Give each heading a one-sentence intent. Aim for a structure the author can start writing into, usually 4 to 10 top-level sections with subsections only where they help. If the document already has content, propose the full outline that would incorporate it. ${guide}`].filter(Boolean).join("\n\n");
  }
}

export function transformSystem(ctx: DocContext, placement: Placement = "replace", hasSource = true): string {
  const common = `Reply with only the new text, as Markdown, with no preamble, no quotes around it and no explanation. Keep any $math$ and [@citations] intact unless asked to change them.`;
  if (placement === "insert" && hasSource)
    return `${persona(ctx)}\n\nYou are writing new material for the document, based on the source material the author selected. ${common} Your output is inserted into the document as new blocks next to the source, which stays where it is: never reproduce, quote back or rewrite the source material itself; write only what is new.`;
  if (placement === "insert")
    return `${persona(ctx)}\n\nYou are writing new material at the cursor. ${common} It must follow on from the text before it without repeating it.`;
  return `${persona(ctx)}\n\nYou are editing text in place. ${common} Use inline Markdown if the original is a sentence or fragment. Your output replaces exactly the selected text, which may be only part of a sentence: it must join seamlessly with the text before and after it, so don't repeat or complete words that lie outside the selection.`;
}

export function transformPrompt(instruction: string, selection: string, before: string, after: string, placement: Placement = "replace"): string {
  const label = placement === "insert" ? "Source material (work from it; do not reproduce it)" : "Selected text";
  return [
    before ? `Text before (context, do not repeat):\n<before>\n${before}\n</before>` : "",
    selection ? `${label}:\n<selection>\n${selection}\n</selection>` : `There is no selection; the cursor sits between the before and after text.`,
    after ? `Text after (context, do not repeat):\n<after>\n${after}\n</after>` : "",
    `Instruction: ${instruction}`,
    placement === "replace" && /^(#{1,6} |<!--|```|\||!\[)/m.test(selection) ? "The selected text has headings, hidden notes, figures, code or tables. Unless the instruction is about them, or asks you to combine, split or reorganize the text, keep every one, exactly as written (with its {…} attributes) and in the same order, and change only the prose between them. When you combine sections, write one heading for the result, and keep each figure, table and piece of code once. Stop where the selected text stops." : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

const outlineOpsGuide = (curriculum: boolean) => `The document's outline is its headings; a hidden \`<!-- intent: … -->\` comment under a heading says what that section is for. When the author asks you to change the structure (add, move, rename, split or remove sections, or change what a section is for), explain briefly and then put the changes in a fenced block marked \`\`\`outline containing a JSON array of operations, which the author can apply with one click each:
- {"op":"add","title":"…","level":${curriculum ? 1 : 2},"intent":"…","after":"<exact existing heading, or empty for the end>"}
- {"op":"move","section":"<exact heading>","before":"<exact heading at the same level, or empty for the end of its parent>"}
- {"op":"rename","section":"<exact heading>","title":"<new heading>"}
- {"op":"note","section":"<exact heading>","intent":"<what the section is for>"}
- {"op":"split","section":"<exact heading>","into":[{"title":"…","intent":"…"}]}  (adds subsections one level below)
- {"op":"delete","section":"<exact heading>"}  (removes the section and all its text: only when asked)
In curriculum material, "add" and each item of "into" also take "kind": ${kindWords().slice(0, -2).map((k) => `"${k}"`).join(", ")} or "summative" (an assessment), or "none".
Refer to headings by their exact text, without # marks or {…} attributes. Apply operations in order. Only propose outline operations when the author wants structural changes; for discussion, just answer.`;

export function chatSystem(ctx: DocContext, markdown: string, evidence: string, desk=false): string {
  const doc = markdown.length > 120_000 ? `${markdown.slice(0, 120_000)}\n\n[…document truncated…]` : markdown;
  return [
    persona(ctx),
    `The author is talking with you in a side panel while writing. Answer helpfully and concisely in Markdown. When you propose text for the document, put it in a block that opens with \`\`\`\`insert and closes with \`\`\`\` (four backticks each) so the author can preview it. Everything meant for the document goes inside that block, including code and diagrams, which keep their own three-backtick fences (\`\`\`mermaid, for example). To rewrite text that is already in the document, give each paragraph you change in full, in its new wording and in the document's order, and leave out what stays as it is; the author is shown which paragraphs it replaces. Use a separate block for each part of the document. When you rely on web sources, cite them inline as Markdown links.`,
    desk ? `You are working in the author's writing desk. The supplied text may be only the chosen passage. Use the outline to orient yourself and avoid claims about text you have not read. Choose a perspective that helps with the request, such as a colleague in the field, critical reader, instructional designer, researcher, creative collaborator or copy editor. Respond directly. Challenge assumptions when you can point to the relevant words. For a manuscript review, prioritize up to three concrete observations. Use a Markdown heading "### Suggestion 1" (then 2, 3) and five labelled lines for each. Use the following labels exactly and put a blank line between fields.
Where: the exact heading immediately above the passage, without numbering or attributes (omit this field for text before the first heading)
Quote: one distinctive, verbatim sentence from a single prose paragraph under that heading, in plain text without Markdown formatting, ellipses or added quotation marks
What: the specific problem
Why: its effect on the reader
Suggested action: one concrete instruction to the author
Keep the quote short enough to revise independently. Do not invent a quote for a general observation. Omit Quote if you cannot locate the words. For planning, explain structural changes in plain language. No edits have been applied. Proposed text is always reviewed by the author before use. Never invent a source or imply that you searched when no search results were provided.` :
    outlineOpsGuide(ctx.mode === "curriculum"),
    ctx.mode === "curriculum" ? curriculumGuide(docLevel(ctx.level)) : "",
    `The current document:\n<document>\n${doc}\n</document>`,
    evidence,
  ]
    .filter(Boolean)
    .join("\n\n");
}
