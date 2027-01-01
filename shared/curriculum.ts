import { counted } from "./counts";
// The shape of curriculum material: its levels, its outcomes and its assessments.

/**
 * A level's id: what marks a heading ({.unit}) and stays the same when the level is renamed, so that
 * documents written before keep their parts.
 */
export type Level = string;
export interface Hierarchy {
  /** From the whole program down to its smallest part. */
  levels: { id: Level; name: string }[];
  /** The level whose parts state the learning outcomes. The ones above only roll them up. */
  outcomes: Level;
}

export const DEFAULT_HIERARCHY: Hierarchy = {
  levels: [
    { id: "curriculum", name: "Curriculum" },
    { id: "course", name: "Course" },
    { id: "unit", name: "Unit" },
    { id: "lesson", name: "Lesson" },
    { id: "topic", name: "Topic" },
  ],
  outcomes: "lesson",
};
export const MAX_LEVELS = 8;

let now = DEFAULT_HIERARCHY;
let titleLevel: RegExp | null = null;
/** Use the levels chosen in Settings, here and in everything that asks about levels. */
export function setHierarchy(h?: Hierarchy) {
  now = h && !hierarchyProblem(h) ? h : DEFAULT_HIERARCHY;
  titleLevel = null;
}
export const hierarchy = () => now;

// Words that already mean something as a heading's class or as a kind of section.
const TAKEN = ["assessment", "formative", "summative", "none", "unnumbered", "unlisted"];
const fold = (s: string) => s.trim().toLowerCase();

/** What's wrong with a hierarchy, in words for the author, or null. */
export function hierarchyProblem(h: Hierarchy): string | null {
  const { levels } = h;
  if (levels.length < 2) return "Keep at least two levels.";
  if (levels.length > MAX_LEVELS) return `Use at most ${counted(MAX_LEVELS, "level")}.`;
  for (const { id, name } of levels) {
    if (!name.trim()) return "Every level needs a name.";
    if (!/^\p{L}[\p{L}\p{N} -]{0,29}$/u.test(name)) return `“${name}” can't be a level's name: use letters, digits, spaces and dashes, up to 30.`;
    if (TAKEN.includes(fold(name))) return `“${name}” already means something else here. Choose another name.`;
    if (levels.filter((l) => fold(l.name) === fold(name)).length > 1) return `Two levels are called “${name}”.`;
    if (!/^[a-z][a-z0-9-]{0,39}$/.test(id) || TAKEN.includes(id) || levels.filter((l) => l.id === id).length > 1) return `“${name}” can't be used as a level.`;
  }
  return levels.slice(1).some((l) => l.id === h.outcomes) ? null : "Choose which level the learning outcomes belong to.";
}

/** An id for a new level, from its name. */
export function newLevelId(name: string, used: string[]): string {
  const plain = fold(name).normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^[^a-z]+|-+$/g, "").slice(0, 32) || "level";
  let id = plain;
  for (let n = 2; used.includes(id) || TAKEN.includes(id); n++) id = `${plain}-${n}`;
  return id;
}

/** Levels just added get their lasting ids from the names they were given. */
export function withLastingIds(h: Hierarchy): Hierarchy {
  const done: Hierarchy = { levels: h.levels.map((l) => ({ ...l, name: l.name.trim() })), outcomes: h.outcomes };
  done.levels.forEach((l, i) => {
    if (!/^level(-\d+)?$/.test(l.id)) return;
    const id = newLevelId(l.name, done.levels.filter((_, k) => k !== i).map((x) => x.id));
    if (done.outcomes === l.id) done.outcomes = id;
    l.id = id;
  });
  return done;
}

export const levels = (): Level[] => now.levels.map((l) => l.id);
export const levelName = (id: Level): string => now.levels.find((l) => l.id === id)?.name ?? id;
/** A level's name inside a sentence: "unit". */
export const levelWord = (id: Level): string => {
  const name = levelName(id);
  return /^\p{Lu}{2,}$/u.test(name) ? name : name.toLowerCase();
};
export const plural = (word: string): string =>
  /(^| )curriculum$/i.test(word) ? word.replace(/um$/i, "a") : /[^aeiou]y$/i.test(word) ? `${word.slice(0, -1)}ies` : /(s|x|z|ch|sh)$/i.test(word) ? `${word}es` : `${word}s`;
export const withArticle = (word: string): string => `${(/^[aeiou]/i.test(word) && !/^(uni([^m]|$)|use|eu|one)/i.test(word)) || /^(hour|honou?r)/i.test(word) ? "an" : "a"} ${word}`;

export const isLevel = (v: unknown): v is Level => now.levels.some((l) => l.id === v);
export const topLevel = (): Level => now.levels[0].id;
/** The level that states learning outcomes. */
export const outcomesLevel = (): Level => now.outcomes;
/** The levels a part of something at `level` can have. */
export const levelsBelow = (level: Level): Level[] => levels().slice(levels().indexOf(level) + 1);
/** What a curriculum document is when its author hasn't said, or says something that's no longer a level. */
export const docLevel = (chosen?: string): Level => (isLevel(chosen) ? chosen : isLevel("course") ? "course" : now.levels[1].id);
/** The parts bigger than those with outcomes, smallest first: they end with a summative assessment. */
export function levelsAboveOutcomes(): Level[] {
  const all = levels();
  const between = all.slice(1, all.indexOf(now.outcomes)).reverse();
  return between.length ? between : [all[0]];
}

/** The letters that stand for each level: the first of its name, or as many as tell it from the others. */
export function levelLetters(): Map<string, string> {
  const names = now.levels.slice(1).map((l) => [l.id, l.name]);
  const short = (name: string, n: number) => name.slice(0, n).toLowerCase();
  return new Map(
    names.map(([id, name]) => {
      let n = 1;
      while (n < name.length && names.some(([other, x]) => other !== id && short(x, n) === short(name, n))) n++;
      return [id, name[0].toUpperCase() + name.slice(1, n).toLowerCase()];
    }),
  );
}

/** The levels that headings stand for in a curriculum document, from the top; null for other kinds of writing. */
export const partLevels = (meta: { mode: string; level?: string }): Level[] | null => (meta.mode === "curriculum" ? levelsBelow(docLevel(meta.level)) : null);

export const describePart = (label: string) =>
  label
    .replace(/\bForm (?=\d+(?:\.\d+)*$)/, "Formative assessment ")
    .replace(/\bSum (?=\d+(?:\.\d+)*$)/, "Summative assessment ");
export const activities = ["lab", "exercise", "practice"] as const;
export function activityOf(classes: string[], title = "") {
  const purpose = assessmentOf(classes);
  if (purpose) return purpose === "unspecified" ? "Assessment" : purpose === "formative" ? "Form" : "Sum";
  const kind = activities.find((k) => classes.includes(k) && !isLevel(k));
  if (kind === "lab" || (kind === "practice" && /^lab\b/i.test(title))) return "Lab";
  if (kind === "exercise") return "Exercise";
  if (kind === "practice") return "Practice";
  return null;
}

export interface PartNumber {
  /** The activity name only. Its independent counter is the last component of path. */
  activity?: string;
  /** Its number within each part it's in, and in the last one: [1, 2] for the second lesson of the first unit. */
  path: number[];
  /** What it is, by how deep it's nested; null below the last level. */
  level: Level | null;
}

/** Each parent owns its structural counter and separate counters for activities. */
export function numberParts(
  heads: { level: number; unnumbered: boolean; classes?: string[]; title?: string }[],
  parts: Level[],
): (PartNumber | null)[] {
  const frame = (level: number, path: number[], inside = false) => ({
    level,
    path,
    count: 0,
    activities: new Map<string, number>(),
    inside,
  });
  const open = [frame(0, [])];
  return heads.map((h) => {
    while (open.length > 1 && open.at(-1)!.level >= h.level) open.pop();
    const above = open.at(-1)!;
    const activity = activityOf(h.classes ?? [], h.title);
    if (activity) {
      const next = (above.activities.get(activity) ?? 0) + 1;
      above.activities.set(activity, next);
      const path = [...above.path, next];
      open.push(frame(h.level, path, true));
      return h.unnumbered ? null : { path, level: null, activity };
    }
    if (h.unnumbered || above.inside) return null;
    const path = [...above.path, ++above.count];
    open.push(frame(h.level, path));
    return { path, level: parts[path.length - 1] ?? null };
  });
}

/** The public label uses the complete path, including the activity's own counter. */
export function partLabel(n: PartNumber | null): string {
  if (!n) return "";
  const kind = n.activity ?? (n.level ? levelName(n.level) : "");
  return kind ? kind + " " + n.path.join(".") : "";
}

export function partPrefix(n: PartNumber | null, title = ""): string {
  if (!n || (!n.activity && withoutPrefix(title))) return "";
  const label = partLabel(n);
  if (title.startsWith(label + ": ")) return "";
  return label ? label + ": " : "";
}

/** What an AI may call a section: the levels by name, the kinds of assessment, or none of them. */
export const kindWords = (): string[] => [...levels().slice(1).map(levelWord), ...activities.filter(k=>!isLevel(k)), "formative", "summative", "none"];
export const kindWord = (kind: string): string => (isLevel(kind) ? levelWord(kind) : kind);
/** The id behind an AI's word for a section. */
export const kindFromWord = (word: string): string => now.levels.find((l) => fold(l.name) === fold(word))?.id ?? word;

/** What a word at the start of a title means: a level's name, its id (what it was called before), or "module" for a unit. */
function levelSaid(word: string): Level | null {
  const w = fold(word);
  const id = now.levels.find((l) => fold(l.name) === w)?.id ?? (isLevel(w) ? w : w === "module" && isLevel("unit") ? "unit" : null);
  return id === topLevel() ? null : id;
}
/** The words a title can start with to say its level. */
export const titleWords = (): string[] => [...now.levels.flatMap((l) => [l.name, l.id]), "module"].sort((a, b) => b.length - a.length);
const titleWord = (title: string): string | null => {
  titleLevel ??= new RegExp(`^(${titleWords().join("|")})\\s+(?:\\d+(?:\\.\\d+)*|[ivx]+|[a-z])(?![\\p{L}\\p{N}_])(?=\\s*(?:[:.\\-–—]|$))`, "iu");
  return titleLevel.exec(title.trim())?.[1] ?? null;
};

/** The title without "Unit 2:" in front, or null if it has none or says nothing else. */
export function withoutPrefix(title: string): string | null {
  const word = titleWord(title);
  if (!word || !levelSaid(word)) return null;
  const rest = title.trim().slice(word.length).replace(/^\s+[\p{L}\p{N}.]*[\p{L}\p{N}]\s*[:.\-–—]*\s*/u, "");
  return rest || null;
}

/** A heading's level: marked with a class such as {.unit}, or told by a title such as "Unit 2: Pods". */
export function levelOf(title: string, classes: string[]): Level | null {
  const marked = classes.find((c) => isLevel(c) && c !== topLevel());
  if (marked) return marked;
  if (assessmentOf(classes)) return null;
  const word = titleWord(title);
  return word ? levelSaid(word) : null;
}

/** The level's own name when a title calls it something else ("Module 2: Pods", where that's a unit), in the title's capitals. */
export function betterWord(title: string): { word: string; level: Level; name: string } | null {
  const word = titleWord(title);
  const level = word && levelSaid(word);
  if (!word || !level || fold(levelName(level)) === fold(word)) return null;
  const name = word === word.toUpperCase() && word.length > 1 ? levelName(level).toUpperCase() : word === word.toLowerCase() ? levelWord(level) : levelName(level);
  return { word, level, name };
}
export const retitled = (title: string): string => {
  const b = betterWord(title);
  return b ? title.replace(b.word, b.name) : title;
};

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
    how: `3 to 5 questions (up to 10 if summative) that test the outcomes, not trivia or wording: mostly multiple choice with four options (a–d) whose wrong answers are plausible and reflect real misconceptions, plus one short-answer or scenario question that asks the learner to apply the idea. End with the answers: a numbered list giving each correct answer and a one-sentence explanation of why it is right and the tempting distractor is wrong.`,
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
export function assessmentInstruction(o: { purpose: AssessmentPurpose; type: AssessmentType | null; other?: string; level: Level; depth?: number; outcomes: string[]; notes?: string }): string {
  const name = o.type?.label ?? (o.other?.trim() || "Assessment");
  const part = levelWord(o.level);
  const owner = outcomesLevel();
  const own = o.level === owner || levelsBelow(owner).includes(o.level);
  return [
    `Write a ${o.purpose} assessment for this ${part}: ${name.toLowerCase()}. Begin with one heading, ${o.depth ? "at heading level " + o.depth : "one level below the section's own"}, that names it (for example "${name}: …").`,
    o.outcomes.length ? `${own ? "It must assess these outcomes" : `These are the outcomes of the ${plural(levelWord(owner))} in this ${part}. Assess the ones that matter most, combining several where that's realistic`}, and nothing that isn't taught:\n${o.outcomes.map((x) => `- ${x}`).join("\n")}\nUnder the heading, say in one line which outcomes it assesses.` : `Work out from the material which outcomes it should assess, say so in one line under the heading, and assess nothing that isn't taught.`,
    o.type ? `Include: ${o.type.how}` : `Set it out as that kind of assessment usually is, with clear instructions for the learner.`,
    o.purpose === "formative"
      ? `It is formative: low stakes, not graded. Say what learners and the instructor should do with the result, and give feedback that helps with each likely difficulty.`
      : `It is summative: it judges whether learners have met the outcomes.${o.type && ["quiz", "exam"].includes(o.type.id) ? " Say what score counts as meeting them." : " Include a rubric as a table: a row for each outcome or criterion, and columns describing observable performance at three or four levels, with the level that counts as meeting it."}`,
    // Student editions leave out headings marked this way.
    `Put every answer, answer key, marking note and other text meant only for the instructor at the end, under one heading "Answers {.solution}" ${o.depth ? "at heading level " + Math.min(6, o.depth + 1) : "one level below the assessment's own"}. Leave the heading out if there is none.`,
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
  return `${text.slice(0, m.index)}${"#".repeat(Math.min(6, depth))} ${m[2]} ${mark}${text.slice(m.index + m[0].length)}`;
}

// ------------------------------------------------------------------ outcomes

// Lessons own the outcomes. A unit's or a course's are those of its lessons.
export function outcomesInstruction(part: string): string {
  return [
    `Write the learning outcomes for this ${part}: 2 to 5, each narrow enough to teach, practise and check within it. Give them as a bulleted list introduced by "By the end of this ${part}, you will be able to:"`,
    `Start each with an observable verb (configure, explain, compare, diagnose…), never "understand", "know" or "learn about". Write what learners can do afterwards, not what the ${part} covers. Include only what the material teaches or plans to teach; don't invent scope. Call them outcomes, not objectives.`,
  ].join("\n\n");
}
