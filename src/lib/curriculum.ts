// Drafting outcomes and assessments for the part of the curriculum the cursor is in.
import { assessmentInstruction, docLevel, isLevel, levelWord, markAssessment, outcomesInstruction, outcomesLevel, plural, withArticle, type AssessmentPurpose, type AssessmentType } from "../../shared/curriculum";
import { presetHandlers, propose, sectionAt } from "./amanuensis";
import { app, editorRef, toast } from "./app";
import { lessonAt, outcomesOf, partAt, sections, type SectionInfo } from "./outline";

function ed() {
  const e = editorRef.current;
  if (!e) throw new Error("The editor isn't ready.");
  return e;
}

/** A selection spanning a section or, without one, the whole document. */
function rangeOf(s: { pos: number; end: number } | null) {
  const size = ed().state.doc.content.size;
  return s ? { from: s.pos + 1, to: Math.max(s.pos + 2, s.end - 1) } : { from: 1, to: Math.max(1, size - 1) };
}

/** Lessons own the outcomes, so they're written for the lesson the cursor is in. */
export function draftOutcomes() {
  const editor = ed();
  const { doc, selection } = editor.state;
  const lesson = lessonAt(doc, selection.from);
  const owner = outcomesLevel();
  const word = levelWord(owner);
  const hasLessons = sections(doc).some((s) => s.kind === owner);
  if (!lesson && hasLessons) return toast(`Outcomes belong to ${plural(word)}. Put the cursor in ${withArticle(word)} and try again.`);
  let range: { from: number; to: number };
  let insertAt: number;
  if (lesson) {
    range = rangeOf(lesson);
    // Under the lesson's own "Learning outcomes" heading if it has one, or its title.
    const under = sections(doc).find((x) => x.pos > lesson.pos && x.pos < lesson.end && !x.kind && !x.assessment && /\b(outcomes|objectives)\b/i.test(x.title)) ?? lesson;
    const last = under.notePos ?? under.pos;
    insertAt = last + (doc.nodeAt(last)?.nodeSize ?? 0);
  } else if (docLevel(app.get().meta.level) === owner) {
    range = rangeOf(null); // the whole document is the lesson
    insertAt = 0;
  } else {
    const s = sectionAt(editor, selection.from); // no lessons marked yet: the section will do
    range = { from: Math.max(1, s.from + 1), to: Math.max(1, s.to - 1) };
    insertAt = s.headingEnd ?? 0;
  }
  if (range.to - range.from < 2) return toast("There's nothing here to work from yet.");
  return propose(outcomesInstruction(word), "Learning outcomes", { replace: false, range, insertAt });
}

export interface AssessmentSpec {
  purpose: AssessmentPurpose;
  type: AssessmentType | null;
  /** The author's own kind of assessment, when it isn't one of the listed types. */
  other: string;
  notes: string;
  /** The part it's for: a section's position, or -1 for the whole document. */
  part: number;
}

/** The parts an assessment could be for: those around the cursor, innermost first, then the document. */
export function assessableParts(): { pos: number; name: string; outcomes: string[]; section: SectionInfo | null }[] {
  const { doc, selection } = ed().state;
  const around = sections(doc).filter((s) => s.kind && s.pos <= selection.from && s.end >= selection.from).reverse();
  return [
    ...around.map((s) => ({ pos: s.pos, name: s.title, outcomes: outcomesOf(doc, s), section: s })),
    { pos: -1, name: `The whole ${levelWord(partAt(doc, -1).level)}`, outcomes: outcomesOf(doc, null), section: null },
  ];
}

export function draftAssessment(spec: AssessmentSpec) {
  const { doc } = ed().state;
  const section = spec.part < 0 ? null : (sections(doc).find((s) => s.pos === spec.part) ?? null);
  const level = section?.kind && isLevel(section.kind) ? section.kind : partAt(doc, -1).level;
  const name = spec.type?.label ?? (spec.other.trim() || "Assessment");
  const tops = sections(doc).map((s) => s.level);
  const depth = section ? section.level + 1 : Math.min(2, ...tops);
  const range = rangeOf(section);
  if (range.to - range.from < 2) return toast("There's nothing here to assess yet.");
  return propose(assessmentInstruction({ purpose: spec.purpose, type: spec.type, other: spec.other, level, outcomes: outcomesOf(doc, section), notes: spec.notes }), `${spec.purpose === "formative" ? "Formative" : "Summative"}: ${name}`, {
    replace: false,
    range,
    insertAt: section ? section.end : doc.content.size,
    finish: (text) => markAssessment(text, spec.purpose, name, depth),
  });
}

presetHandlers.outcomes = draftOutcomes;
