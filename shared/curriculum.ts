// The shape of curriculum material: its levels, its outcomes and its assessments.

/** From the whole programme down to a single topic. */
export const LEVELS = ["curriculum", "course", "unit", "lesson", "topic"] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_NAME: Record<Level, string> = { curriculum: "Curriculum", course: "Course", unit: "Unit", lesson: "Lesson", topic: "Topic" };

export const isLevel = (v: unknown): v is Level => LEVELS.includes(v as Level);
/** The levels a part of something at `level` can have. */
export const levelsBelow = (level: Level): Level[] => LEVELS.slice(LEVELS.indexOf(level) + 1);
export const levelBelow = (level: Level): Level | null => levelsBelow(level)[0] ?? null;
/** What a curriculum document is when its author hasn't said. */
export const DEFAULT_LEVEL: Level = "course";

// People also write "Module 3"; it's the same thing as a unit.
const TITLE_LEVEL = /^(course|unit|module|lesson|topic)\s+(?:\d+(?:\.\d+)*|[ivx]+|[a-z])\b(?=\s*(?:[:.\-–—]|$))/i;

/** A heading's level: marked with a class such as {.unit}, or told by a title such as "Unit 2: Pods". */
export function levelOf(title: string, classes: string[]): Level | null {
  const marked = classes.find((c): c is Level => isLevel(c) && c !== "curriculum");
  if (marked) return marked;
  if (assessmentOf(classes)) return null;
  const said = TITLE_LEVEL.exec(title.trim())?.[1].toLowerCase();
  return said === "module" ? "unit" : ((said as Level | undefined) ?? null);
}

// ------------------------------------------------------------------ assessments

/** Formative: to guide learning while it happens. Summative: to judge what was learned, at the end. */
export const PURPOSES = ["formative", "summative"] as const;
export type AssessmentPurpose = (typeof PURPOSES)[number];

/** An assessment's purpose, from its heading's classes: {.assessment .formative}. */
export const assessmentOf = (classes: string[]): AssessmentPurpose | "unspecified" | null =>
  PURPOSES.find((p) => classes.includes(p)) ?? (classes.includes("assessment") ? "unspecified" : null);

export interface AssessmentType {
  id: string;
  label: string;
  /** What it's usually used for. Any type can serve either purpose. */
  usual: AssessmentPurpose | "either";
  hint: string;
  how: string;
}

export const ASSESSMENT_TYPES: AssessmentType[] = [
  {
    id: "quiz",
    label: "Quiz",
    usual: "either",
    hint: "Short questions with answers",
    how: `3 to 5 questions (up to 10 if summative) that test the outcomes, not trivia or wording: mostly multiple choice with four options (a–d) whose wrong answers are plausible and reflect real misconceptions, plus one short-answer or scenario question that asks the learner to apply the idea. End with an "Answers" list giving each correct answer and a one-sentence explanation of why it is right and the tempting distractor is wrong.`,
  },
  { id: "exam", label: "Exam", usual: "summative", hint: "A longer written test", how: `Instructions (time allowed, materials permitted, marks), then sections that mix question types and cover the outcomes in proportion to their importance, with the marks for each question. End with an answer key and marking notes.` },
  { id: "practical", label: "Practical", usual: "summative", hint: "Do the task, observed or checked", how: `A realistic hands-on task the learner completes without step-by-step help: the scenario, the starting state and tools with versions, what they must achieve, the time allowed, and how the result is checked (observable pass criteria).` },
  { id: "assignment", label: "Assignment", usual: "either", hint: "Work done alone and handed in", how: `The brief, what to hand in and in what form, the expected effort, and what good work looks like.` },
  { id: "project", label: "Project", usual: "summative", hint: "Larger work that combines outcomes", how: `A brief with an authentic scenario that needs several outcomes at once, deliverables, milestones with checkpoints for feedback, constraints, and what is left to the learner's choice.` },
  { id: "case-study", label: "Case study", usual: "either", hint: "Analyse a realistic situation", how: `A realistic case with enough detail (and some that's irrelevant) to reason from, followed by 3 to 5 questions that move from analysis to judgement, with notes on what strong answers include.` },
  { id: "presentation", label: "Presentation", usual: "either", hint: "Explain or demonstrate to others", how: `The topic and audience, the length, what must be explained or demonstrated, likely questions, and how listeners give feedback.` },
  { id: "portfolio", label: "Portfolio", usual: "summative", hint: "Evidence gathered over time", how: `What evidence to collect for each outcome, how much and in what form, and a reflection for each item on what it shows.` },
  { id: "discussion", label: "Discussion", usual: "formative", hint: "Prompts that reveal thinking", how: `3 to 4 open prompts that reveal how learners are thinking, with follow-up questions, what to listen for, and the misconceptions that may surface.` },
  { id: "peer-review", label: "Peer review", usual: "formative", hint: "Learners assess each other's work", how: `What is exchanged, a short checklist of specific things to look for, how to word useful feedback, and what the author does with it.` },
  { id: "self-check", label: "Self-assessment", usual: "formative", hint: "Learners judge their own progress", how: `"I can…" statements, one for each outcome, each with a quick way for learners to test themselves and where to go back to if they can't yet.` },
  { id: "exit-ticket", label: "Exit ticket", usual: "formative", hint: "One or two questions at the end", how: `One or two questions answerable in under three minutes that show whether the main outcome was met, and what to do next for each likely answer.` },
];

export const usualPurpose = (t: AssessmentType): AssessmentPurpose => (t.usual === "summative" ? "summative" : "formative");

/** The request for a drafted assessment. `outcomes` are those stated for the lessons it covers. */
export function assessmentInstruction(o: { purpose: AssessmentPurpose; type: AssessmentType | null; other?: string; level: Level; outcomes: string[]; notes?: string }): string {
  const name = o.type?.label ?? (o.other?.trim() || "Assessment");
  return [
    `Write a ${o.purpose} assessment for this ${o.level}: ${name.toLowerCase()}. Begin with one heading, one level below the section's own, that names it (for example "${name}: …").`,
    o.outcomes.length ? `${o.level === "lesson" || o.level === "topic" ? "It must assess these outcomes" : `These are the outcomes of the lessons in this ${o.level}. Assess the ones that matter most, combining several where that's realistic`}, and nothing that isn't taught:\n${o.outcomes.map((x) => `- ${x}`).join("\n")}\nUnder the heading, say in one line which outcomes it assesses.` : `Work out from the material which outcomes it should assess, say so in one line under the heading, and assess nothing that isn't taught.`,
    o.type ? `Include: ${o.type.how}` : `Set it out as that kind of assessment usually is, with clear instructions for the learner.`,
    o.purpose === "formative"
      ? `It is formative: low stakes, not graded. Say what learners and the instructor should do with the result, and give feedback that helps with each likely difficulty.`
      : `It is summative: it judges whether learners have met the outcomes.${o.type && ["quiz", "exam"].includes(o.type.id) ? " Say what score counts as meeting them." : " Include a rubric as a table: a row for each outcome or criterion, and columns describing observable performance at three or four levels, with the level that counts as meeting it."}`,
    o.notes?.trim() ? `The author also asks: ${o.notes.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Mark a drafted assessment's heading with its purpose, so it can be found again: ## Quiz {.assessment .formative} */
export function markAssessment(markdown: string, purpose: AssessmentPurpose, name: string, depth: number): string {
  const text = markdown.trim();
  const mark = `{.assessment .${purpose}}`;
  const m = /^(#{1,6})[ \t]+(.+?)(?:[ \t]*\{[^{}\n]*\})?[ \t]*$/m.exec(text);
  if (!m || text.slice(0, m.index).trim()) return `${"#".repeat(Math.min(6, depth))} ${name} ${mark}\n\n${text}`;
  return `${text.slice(0, m.index)}${m[1]} ${m[2]} ${mark}${text.slice(m.index + m[0].length)}`;
}

// ------------------------------------------------------------------ outcomes

// Lessons own the outcomes. A unit's or a course's are those of its lessons.
export function outcomesInstruction(part: string): string {
  return [
    `Write the learning outcomes for this ${part}: 2 to 5, each narrow enough to teach, practise and check within it. Give them as a bulleted list introduced by "By the end of this ${part}, you will be able to:"`,
    `Start each with an observable verb (configure, explain, compare, diagnose…), never "understand", "know" or "learn about". Write what learners can do afterwards, not what the ${part} covers. Include only what the material teaches or plans to teach; don't invent scope. Call them outcomes, not objectives.`,
  ].join("\n\n");
}
