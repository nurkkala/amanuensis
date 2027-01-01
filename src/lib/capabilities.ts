import type { TraceTab } from "../components/Workshop";

export const categories = [
  "Write",
  "Improve",
  "Understand",
  "Teach",
  "Assess",
  "Verify",
  "Organize",
  "Publish",
] as const;
type Category = (typeof categories)[number];
export type DeskAction =
  | "revise"
  | "review"
  | "draft"
  | "writing"
  | "readiness"
  | "alignment"
  | "dependencies"
  | "findings"
  | "combine"
  | "graph"
  | "overview"
  | "coverage"
  | "path"
  | "impact"
  | "private"
  | "evidence";
export type CapabilityId =
  | TraceTab
  | DeskAction
  | "scenes"
  | "checks"
  | "outline"
  | "sources"
  | "research"
  | "margin"
  | "All"
  | "Argument"
  | "Sources"
  | "Preflight"
  | "export";
type Options = {
  course?: boolean;
  tour?: string;
  words?: string;
  examples?: RegExp | RegExp[];
  access?: "Model on request" | "External approval" | "Local";
  target?: string;
};
function tool(
  category: Category,
  name: string,
  question: string,
  description: string,
  guide: string,
  options: Options = {},
) {
  return { category, name, question, description, guide, access: "Local", ...options } as const;
}
const model = "Model on request";
const teach = "test-a-lesson-before-teaching-it";
const author = "authoring-and-teaching-tools";
const connections = "explore-connections";

// The keys are also routing destinations. Every Trace tab must have a description.
// A tool without a dedicated long tour gets its own short walkthrough.
export const tools: Record<CapabilityId, ReturnType<typeof tool>> = {
  writing: tool(
    "Improve",
    "Readability",
    "Is this easy to read?",
    "Find long sentences locally. Read the originals before deciding whether to preview a clearer version.",
    "ask-about-a-passage",
    {
      target: ".investigation",
      words: "writing clarity length",
      examples: [
        /^how (?:readable|clear|easy to (?:read|follow)) is (?:this|my)(?: paragraph| passage| section| selection| lesson| unit| manuscript| document)?$/,
        /^(?:will|can) (?:my |a )?readers? (?:understand|follow) this(?: paragraph| passage| section)?$/,
        /^how (?:can|could) i make this(?: paragraph| selection| section| lesson| unit| manuscript)? easier to read$/,
        /^is this (?:paragraph |passage |section )?(?:clear|readable|easy to follow)$/,
      ],
    },
  ),
  readiness: tool(
    "Teach",
    "Lab readiness",
    "Are my students ready for this lab?",
    "Check earlier definitions, practice, concept load and confirmed outcome links. Inferred prerequisites are marked separately.",
    "ask-about-a-passage",
    {
      tour: "readiness",
      course: true,
      words: "prepared prerequisites exercise",
      examples: [
        /^do (?:my |the )?(?:students|learners|they) have (?:enough|the (?:necessary|required)) (?:background|practice|preparation|prior knowledge) (?:for|to (?:tackle|do|complete|attempt)) (?:this|the) (?:lab|exercise|task)$/,
        /^have (?:my |the )?(?:students|learners|they) practi[cs]ed (?:what (?:this|the) (?:lab|exercise|task) requires|enough for this (?:lab|exercise))$/,
        /^(?:can|could) (?:my |the )?(?:students|learners|they) (?:handle|tackle|complete) this (?:lab|exercise)$/,
        /^(?:check )?(?:lab|exercise) readiness$/,
        /^what (?:do|should) (?:students|learners) (?:need to )?know before this (?:lab|exercise)$/,
      ],
    },
  ),
  alignment: tool(
    "Assess",
    "Learning alignment",
    "Am I teaching and assessing each outcome?",
    "Check each learning outcome for confirmed teaching, practice and assessment links. Inspect gaps in the original passages.",
    "ask-about-a-passage",
    {
      target: ".investigation",
      course: true,
      words: "alignment outcomes",
      examples: [
        /^(?:is (?:every|each|this) (?:learning )?outcome|are (?:all |all my |the )?(?:learning )?outcomes) (?:taught and (?:assessed|tested)|covered|assessed|aligned)$/,
        /^(?:do|did|have) i (?:teach and assess|taught and assessed|cover|covered|assess|assessed) (?:all|each|every) (?:the |my )?(?:learning )?outcomes?$/,
        /^are (?:my |the |these )?(?:learning )?outcomes (?:covered|aligned|assessed)$/,
        /^what (?:learning )?outcomes (?:are missing|lack practice)$/,
      ],
    },
  ),
  dependencies: tool(
    "Understand",
    "Passage impact",
    "What would change if I removed this section?",
    "Follow the current definitions and confirmed links to other passages, even before making a checkpoint.",
    "ask-about-a-passage",
    {
      target: ".investigation",
      words: "impact dependencies affected",
      examples: [
        /^what (?:else )?(?:would|will|do|might) i (?:need|have) to (?:change|update|revise) if i (?:rewrite|rewrote|change|changed|remove|removed|delete|deleted|revise|revised) this(?: section| passage| lesson| topic| unit)?$/,
        /^which (?:other )?(?:sections|lessons|passages) (?:rely|depend) on this(?: section| passage| lesson| topic| unit)?$/,
        /^what (?:else )?(?:would|might) (?:break|change|be affected) if i (?:removed|changed|rewrote|deleted|revised) this(?: section| passage| lesson| topic| unit)?$/,
        /^what depends on this(?: section| passage| lesson| topic| unit)?$/,
        /^what (?:else )?(?:would|will|could) (?:break|change|be affected) if i (?:change|remove|revise) this(?: section| passage| lesson| topic| unit)?$/,
      ],
    },
  ),
  findings: tool(
    "Improve",
    "Review findings",
    "Which suggestions still need a decision?",
    "Collect manuscript reviews, saved checks and editorial notes. Revisit previous decisions or request a fresh review.",
    "ask-about-a-passage",
    { target: ".review-findings", access: model, words: "review queue reviewer perspective project" },
  ),
  revise: tool(
    "Write",
    "Revise a passage",
    "Could this be clearer?",
    "Prepare a request for the current passage. Compare the proposed wording before applying any change.",
    "working-on-a-rewrite",
    { access: model, tour: "revision", words: "rewrite improve simplify paragraph selection" },
  ),
  draft: tool(
    "Write",
    "Draft at the cursor",
    "How can I get started?",
    "Use the request box to describe the paragraph you need. You can edit the proposed addition before inserting it.",
    "ask-draft-or-revise",
    { target: ".desk-input", access: model, words: "new text continue introduction" },
  ),
  combine: tool(
    "Write",
    "Combine passages",
    "Can I combine these paragraphs?",
    "Choose the passages to merge. The preview shows what will replace the first passage and which others will be removed.",
    "combine-paragraphs-or-lessons",
    { target: "[aria-label='Passages to combine']", access: model, words: "merge paragraphs sections lessons" },
  ),
  private: tool(
    "Write",
    "Plan a private unit",
    "How can I plan from private outcomes?",
    "Keep the outcomes in the local planner. Review each public heading and the exact proposed request before allowing external research.",
    "private-curriculum-planning-and-cloud-approval",
    {
      target: "[placeholder='Private unit name']",
      course: true,
      access: "External approval",
      words: "local cloud proprietary",
    },
  ),
  Memory: tool(
    "Write",
    "Editorial preferences",
    "How do I save a teaching or writing convention?",
    "Review the edits behind a proposed rule. Choose its scope before saving it for future writing requests.",
    "learning-from-your-choices",
    { tour: "memory", access: model, words: "style rules preferences" },
  ),
  Revisions: tool(
    "Write",
    "Coordinated revisions",
    "Can I change several sections together?",
    "Describe the change once. Review the proposed edits one by one and include only those that belong in the manuscript.",
    author,
    { tour: "plan", access: model, words: "propose changes across sections project" },
  ),
  review: tool(
    "Improve",
    "Review manuscript",
    "What’s missing from this manuscript?",
    "Check the whole manuscript scope before sending. Work through the reply one suggestion at a time.",
    "work-through-a-manuscript-review",
    { target: ".desk-input", access: model, words: "overall feedback suggestions" },
  ),
  checks: tool(
    "Improve",
    "Check the manuscript",
    "Where am I repeating myself?",
    "Read the findings alongside the text. Check whether each repetition or inconsistency is deliberate.",
    "checking-the-whole-document",
    { target: ".checks .row", access: model, words: "style consistency repeats" },
  ),
  margin: tool(
    "Improve",
    "Editorial notes",
    "Which suggestions are still open?",
    "Read saved comments in context before deciding whether to change the passage.",
    "while-you-write",
    { target: ".watch-head", access: model, words: "annotations claims fact check" },
  ),
  Contradictions: tool(
    "Improve",
    "Compare conflicting claims",
    "Do these statements disagree?",
    "Compare both quotations. The automatic check spots opposed wording or numbers. A model can look for differences in meaning.",
    "checking-the-whole-document",
    { tour: "conflicts", access: model, words: "contradictions inconsistent meanings" },
  ),
  Profiles: tool(
    "Improve",
    "Reader profiles",
    "Will a new reader follow this?",
    "Describe the reader’s prior knowledge and choose a task. Check the simulated response against the passage.",
    author,
    { target: "[aria-label='Learner task']", access: model, words: "manage reviewer profiles audience beginner" },
  ),
  Reviewers: tool(
    "Improve",
    "Compare reviewers",
    "Where do my reviewers disagree?",
    "Choose perspectives and compare their recommendations. Check what each reviewer actually cites before making an edit.",
    "compare-reviewers",
    { target: ".workshop .wkrow", access: model, words: "expert panel" },
  ),
  Debate: tool(
    "Improve",
    "Editorial roundtable",
    "What would a skeptic challenge?",
    "Choose two perspectives and a passage. Each reviewer reads and responds before the moderator summarizes their disagreements.",
    author,
    { tour: "panel", access: model, words: "debate panel" },
  ),
  graph: tool(
    "Understand",
    "Explore connections",
    "Where did I introduce this idea?",
    "Choose a term and follow Defines or Uses to the passage that explains or depends on it.",
    connections,
    { tour: "concepts", words: "key definition dependency graph" },
  ),
  path: tool(
    "Understand",
    "Learning pathway",
    "Have I explained the prerequisites?",
    "Follow the arrows from earlier material to the current section. Check for a definition that arrives too late.",
    connections,
    {
      target: "[aria-label='Destination']",
      words: "prerequisites graph sequence",
      examples:
        /^(?:what (?:should|do) (?:students|readers|learners) (?:already |need to )?know(?: first| before this)?|have i (?:covered|explained|taught) (?:all )?(?:the )?prerequisites)$/,
    },
  ),
  impact: tool(
    "Understand",
    "Change impact",
    "What changed since my checkpoint?",
    "Trace connections to later material and open a passage to decide whether it needs another look.",
    connections,
    { target: "[aria-label='Changed section']", words: "dependencies graph checkpoint" },
  ),
  Atlas: tool(
    "Understand",
    "Terms across documents",
    "Where else does this term occur?",
    "Search across chapters, then compare the passages that define or use the same term.",
    author,
    { target: "[aria-label='Find concept']", words: "atlas dependency definitions graph impact glossary" },
  ),
  Reading: tool(
    "Understand",
    "Follow the reading order",
    "Which ideas come too late?",
    "Read the links in sequence. Follow a dependency to find where an idea is introduced.",
    "read-across-chapters",
    { target: ".workshop h3 + p", words: "prerequisites order" },
  ),
  Learner: tool(
    "Understand",
    "Reader walkthrough",
    "What might a reader struggle with?",
    "Start at a passage and work back to the knowledge it assumes. Check each missing prerequisite against the text.",
    "walk-through-a-course",
    { target: "[aria-label='Stop after section']", words: "walk through learner reader" },
  ),
  Replay: tool(
    "Understand",
    "Replay passage history",
    "How did this passage change?",
    "Follow a heading or phrase through saved drafts. Moving between versions here leaves the manuscript alone.",
    "replay-a-passage",
    { tour: "history", words: "time travel versions" },
  ),
  scenes: tool(
    "Understand",
    "Behind the scenes",
    "What did the model receive?",
    "Choose an exchange to inspect its prompt, response and timing. Real exchanges can contain private text.",
    "activity",
    { words: "inspect activity tokens costs models llm", tour: "revision" },
  ),
  "Concept load": tool(
    "Teach",
    "Concept load",
    "Am I introducing too much at once?",
    "Select the tile for this passage. If several terms are still waiting for practice, consider adding a short exercise before introducing the next idea.",
    teach,
    {
      course: true,
      tour: "load",
      words: "visualize cognitive load heatmap practice concepts dense overwhelmed difficulty",
      examples:
        /^(?:am i (?:throwing too much at (?:students|learners|them)|introducing too (?:much|many (?:new )?(?:ideas|concepts|terms))|overloading (?:students|learners))|is (?:this|the)(?: (?:lesson|section|topic|unit|passage))? too (?:dense|much|overwhelming)|how many (?:new )?(?:ideas|concepts|terms) (?:have i introduced|am i introducing)|where (?:might|could|will) (?:a student|students|learners) (?:get|feel|be|become) overwhelmed)(?: here| at once| in this (?:lesson|section|topic|unit))?$/,
    },
  ),
  "Try a lab": tool(
    "Teach",
    "Try a lab",
    "Can a beginner start this lab?",
    "Inspect the reading available to a beginner. Try a simulation only after checking for private material or unmarked answers.",
    teach,
    {
      course: true,
      tour: "lab",
      access: model,
      words: "simulate student attempting exercise beginner",
      examples:
        /^(?:could|can|would) (?:a )?(?:beginner|novice|student)(?: be able to)? (?:start|finish|complete|do|attempt|follow) (?:this|the)(?: (?:lab|exercise))?$/,
    },
  ),
  Debug: tool(
    "Teach",
    "Curriculum debugger",
    "Where might a lesson fall short?",
    "Investigate one warning about order, workload or missing evidence. A repair starts as an editable request.",
    teach,
    {
      course: true,
      tour: "debug",
      access: model,
      words: "investigate inconsistencies circular prerequisites orphaned concepts",
    },
  ),
  overview: tool(
    "Teach",
    "Learning outcomes",
    "Are students practicing what I teach?",
    "Choose a lesson and trace each outcome to its teaching, practice and assessments. Missing links may still need confirmation.",
    "learning-outcomes",
    {
      course: true,
      tour: "outcomes",
      words: "course overview practice gaps",
      examples:
        /^(?:are (?:my )?students practi[cs]ing what i(?:'m| am)? teach(?:ing)?|where (?:can|do) students practi[cs]e (?:this|these skills))$/,
    },
  ),
  Materials: tool(
    "Teach",
    "Teaching materials",
    "Can I make a handout from this lesson?",
    "Choose a lesson and resource type. Check the generated material and keep any answer key separate from the student copy.",
    author,
    {
      target: "[aria-label='Material type']",
      course: true,
      access: model,
      words: "create lab rubric slides question bank exercise handout",
    },
  ),
  "Assessment quality": tool(
    "Assess",
    "Assessment quality",
    "Does this assessment measure the intended outcome?",
    "Compare what students must do with what the outcome promises. A shared verb alone cannot establish alignment.",
    teach,
    {
      course: true,
      tour: "assessment",
      access: model,
      words: "reasoning alignment",
      examples:
        /^(?:am i assessing (?:what i (?:promised|taught|intended)|the intended (?:learning )?outcomes?)|does this (?:test|quiz|assessment) (?:match|assess|measure) (?:the |my )?(?:intended )?(?:learning )?outcomes?)$/,
    },
  ),
  coverage: tool(
    "Assess",
    "Assessment coverage",
    "Which outcomes have no assessment?",
    "Select an outcome to inspect formative and summative links. Confirm the pairing against what the learner submits.",
    "map-learning-outcomes",
    { target: "[aria-label='Assessment']", course: true, words: "unassessed learning outcomes graph" },
  ),
  Outcomes: tool(
    "Assess",
    "Learning outcome alignment",
    "Which outcome does this activity practice?",
    "Compare activities with the lesson’s outcomes. Check proposed links before confirming the evidence.",
    "map-learning-outcomes",
    {
      target: ".outcomes .wkrow",
      course: true,
      access: model,
      words: "check alignment matrix practice",
      examples:
        /^which (?:learning )?outcome does this(?: lab| exercise| activity)? (?:practi[cs]e|support|assess)$/,
    },
  ),
  evidence: tool(
    "Verify",
    "Evidence here",
    "What supports this claim?",
    "Read the citations and saved checks for this passage. Open a source to check the claim against its wording.",
    "evidence-map",
    {
      target: ".desk-log h2",
      words: "references local support",
      examples:
        /^(?:what (?:evidence|sources|citations) (?:support|back up) this(?: claim| paragraph| statement| passage)?|is this(?: claim| statement| passage)? (?:well )?(?:supported|sourced|cited)|do i have (?:a source|evidence|a citation) for this(?: claim| paragraph| statement)?)$/,
    },
  ),
  All: tool(
    "Verify",
    "Explore evidence",
    "Which claims need support?",
    "Filter the manuscript by text or source. Open an item to verify the evidence for the claim.",
    "evidence-map",
    { target: ".evidence-tools input", words: "map references" },
  ),
  Argument: tool(
    "Verify",
    "Follow the argument",
    "Do my conclusions follow from the evidence?",
    "Follow the argument from a claim to its supporting passages. Read both before accepting the connection.",
    "evidence-map",
    { target: ".evidence-tools input" },
  ),
  Sources: tool(
    "Verify",
    "Passages by source",
    "Which passages cite the same source?",
    "Filter by a source and review the passages that rely on it before changing a reference.",
    "evidence-map",
    { target: ".evidence-tools input" },
  ),
  sources: tool(
    "Verify",
    "Sources and references",
    "Where can I find my sources?",
    "Search the local library. Review the original before quoting an excerpt.",
    "your-library",
    { target: ".tab-body", access: model, words: "find references citations papers" },
  ),
  research: tool(
    "Verify",
    "Research and saved reports",
    "What research have I already done?",
    "Check earlier reports before starting another search. External lookups require permission.",
    "research",
    { target: ".tab-body input", access: "External approval", words: "web saved" },
  ),
  Changes: tool(
    "Verify",
    "Changes since a checkpoint",
    "What else needs updating after a number changes?",
    "Compare the saved text with the checkpoint. Check repeated values and units before selecting any replacements.",
    "trace-changes-across-chapters",
    { tour: "impact", words: "follow changes evidence propagation table cells conclusions" },
  ),
  Variables: tool(
    "Verify",
    "Trace calculations",
    "Do these numbers agree?",
    "Choose an input and follow the calculations that depend on it. Check the units before changing a value.",
    "use-measurements-in-prose-and-figures",
    { target: "[aria-label='Variable definitions']", words: "formulas variables" },
  ),
  Experiments: tool(
    "Verify",
    "Run experiments",
    "What changes if I vary this input?",
    "Select an input and output, then try a different value. Check the live examples and answer key before adopting it.",
    author,
    { tour: "math", words: "code lab live calculations computational documents" },
  ),
  outline: tool(
    "Organize",
    "Organize the outline",
    "How is this manuscript structured?",
    "Inspect the heading hierarchy before moving a section. Its subsections move with it.",
    "outlining",
    { target: ".outline-head", access: model, words: "move reorder headings structure" },
  ),
  Canvas: tool(
    "Organize",
    "Try a different order",
    "Would these sections work better in another order?",
    "Move a section in the working copy and check its dependencies. Review the preview before applying any change.",
    author,
    {
      tour: "order",
      words: "arrange sections visually cards what-if planning lessons sequence",
      examples:
        /^(?:are (?:these|the|my) (?:lessons|sections|topics) in the right order|would (?:these|the) (?:lessons|sections|topics) work better in (?:a different|another) order)$/,
    },
  ),
  Branches: tool(
    "Organize",
    "Compare drafts",
    "Which version should I keep?",
    "Choose a saved draft to compare with the current manuscript. Read each change before merging.",
    "compare-two-drafts",
    { target: "[aria-label='Open branch']", words: "branches versions" },
  ),
  Project: tool(
    "Organize",
    "Companion chapters",
    "Which documents belong together?",
    "Group related documents into a project and set the reading order for cross-chapter analysis.",
    "read-across-chapters",
    { target: "[placeholder='Project name']", words: "organize companion chapters project" },
  ),
  Notes: tool(
    "Organize",
    "Recover conflicting notes",
    "How do I recover notes from another tab?",
    "Review competing copies of notes before deciding which ones to restore.",
    "recover-another-tabs-notes",
    { target: ".workshop h3", words: "conflict" },
  ),
  Preflight: tool(
    "Publish",
    "Check before publishing",
    "Is this ready to publish?",
    "Review unresolved references, missing evidence and structural issues before creating the final file.",
    "things-to-check",
    {
      target: ".evidence .modal-body",
      words: "preflight publication checks",
      examples: /^is (?:this|my (?:course|manuscript)) ready for (?:students|publication|readers)$/,
    },
  ),
  Editions: tool(
    "Publish",
    "Manage editions",
    "What will students see?",
    "Compare audience versions and check that the student copy excludes private answers.",
    author,
    { target: "[aria-label='Edition']", course: true, words: "export instructor student" },
  ),
  export: tool(
    "Publish",
    "Export manuscript",
    "How can I share a finished copy?",
    "Choose a format and check the output options. Nothing is downloaded until you request an export.",
    "exporting",
    { target: ".export-formats", words: "word pdf publish" },
  ),
};
export const ids = Object.keys(tools) as CapabilityId[];
export const available = (id: CapabilityId, curriculum: boolean) => curriculum || !tools[id].course;
export const tourFor = (id: CapabilityId) => tools[id].tour ?? "quick-" + id;

const normalized = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/’/g, "'")
    .replace(/[?.!]+$/, "")
    .replace(/\s+/g, " ");
const questions = new Map(ids.map((id) => [normalized(tools[id].question), id]));
// An explicit task can open the picker anywhere in a course. Resolve "this"
// and "it" only when the current passage belongs to a lab or exercise.
const readiness =
  /^(?:are|is) (?:(?:my |the |a |our |these )?(?:students?|learners?|class)|they) (?:ready|prepared)(?: for (?:this|that|it|(?:this|the) (?<task>lab|exercise|task)))?$/;
export function questionFor(text: string, curriculum: boolean, inTask = false) {
  const q = normalized(text).replace(/^(?:(?:could|can|would) you (?:please )?(?:tell me |check )?|please )/, "");
  if (!q || q.length > 180) return;
  const ready = curriculum && readiness.exec(q);
  if (ready && (inTask || ready.groups?.task)) return "readiness";
  const requested = q.match(/^(?:please )?(?:open|show)(?: me)? (?:the )?(.+)$/)?.[1];
  const id =
    questions.get(q) ??
    (requested && ids.find((k) => normalized(tools[k].name) === requested)) ??
    ids.find((k) => {
      const patterns = tools[k].examples;
      return Array.isArray(patterns) ? patterns.some((pattern) => pattern.test(q)) : patterns?.test(q);
    });
  return id && available(id, curriculum) ? id : undefined;
}
export function searchTools(query: string, curriculum: boolean) {
  const q = normalized(query);
  const exact =
    questionFor(q, curriculum) ??
    ids.find((k) => normalized(tools[k].name) === q) ??
    ids.find((k) => normalized(k) === q && k !== "Sources");
  const words = normalized(query).split(" ");
  return ids
    .filter((id) => {
      const item = tools[id];
      const terms = normalized([id, item.name, item.question, item.words, item.category].join(" "));
      return available(id, curriculum) && (id === exact || words.every((w) => terms.includes(w)));
    })
    .sort((a, b) => Number(b === exact) - Number(a === exact));
}
