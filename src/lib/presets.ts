import type { WritingMode } from "../../shared/schemas";
export interface Preset {
  id: string;
  label: string;
  instruction: string;
  needsSelection: boolean;
  /** Only offered for these kinds of writing. */
  modes?: WritingMode[];
  /** With no selection, work on the section around the cursor (or the whole document). */
  section?: boolean;
  /** Where the result goes: under the section heading, or after the material. */
  place?: "section-start" | "after";
}

export const PRESETS: Preset[] = [
  {
    id: "improve",
    label: "Improve",
    instruction: "Improve this text: clearer, tighter and more precise, keeping the meaning and the author's voice.",
    needsSelection: true,
  },
  {
    id: "simplify",
    label: "Simplify",
    instruction: "Rewrite this so a newcomer to the field can follow it, without losing accuracy.",
    needsSelection: true,
  },
  {
    id: "formalize",
    label: "Formalize",
    instruction: "Rewrite this in a more formal, rigorous register suitable for publication.",
    needsSelection: true,
  },
  { id: "concise", label: "Shorten", instruction: "Make this substantially more concise without losing information.", needsSelection: true },
  {
    id: "expand",
    label: "Expand",
    instruction: "Expand this with more detail, reasoning and a concrete example where useful.",
    needsSelection: true,
  },
  {
    id: "example",
    label: "Add example",
    instruction: "Write a short, concrete, accurate example that illustrates this point, to follow it.",
    needsSelection: true,
    place: "after",
  },
  {
    id: "math",
    label: "To LaTeX",
    instruction: "Express this as mathematical notation in LaTeX ($…$ inline or $$…$$ display), with a sentence of prose if needed.",
    needsSelection: true,
  },
  {
    id: "table",
    label: "To table",
    instruction: "Restructure this information as a Markdown table, with a one-line lead-in sentence if needed.",
    needsSelection: true,
  },
  {
    id: "outcomes",
    label: "Learning outcomes",
    modes: ["curriculum"],
    needsSelection: false,
    section: true,
    place: "section-start",
    instruction: "",
  }, // see curriculum.ts
  { id: "assessment", label: "Assessment…", modes: ["curriculum"], needsSelection: false, section: true, place: "after", instruction: "" },
  {
    id: "lab",
    label: "Make it a lab",
    modes: ["curriculum"],
    needsSelection: false,
    section: true,
    place: "after",
    instruction:
      'Turn this material into a hands-on lab exercise the learner can do right after reading it. Use this structure, with headings one level below the section\'s heading: a descriptive title without a lab number; a one-line goal; estimated time; "Before you begin" (prerequisites, tools with versions, starting state); numbered steps in the imperative, one action each, showing the expected output or result after key steps (code blocks for commands and output); "Check your work" (how the learner knows they succeeded); and "Troubleshooting" (the two or three most likely mistakes and their fixes). Everything must be doable exactly as written; don\'t invent tools or commands that don\'t exist.',
  },
  {
    id: "continue",
    label: "Continue writing",
    instruction:
      "Continue the document from the cursor with the next paragraph, matching its voice, register and argument. Write only what comes next.",
    needsSelection: false,
  },
];

/** Presets that apply to the current document's kind of writing. */
export function presetsFor(mode: WritingMode, filter: (p: Preset) => boolean = () => true) {
  return PRESETS.filter((p) => (!p.modes || p.modes.includes(mode)) && filter(p));
}
