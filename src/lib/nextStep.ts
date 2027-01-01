import type { Range } from "./workspace";

// What the sidebar recommends. Each fact comes from the manuscript or its saved
// review state; no model chooses the step.
export type NextStep =
  | { kind: "writing" }
  | { kind: "start" }
  | { kind: "reading" }
  | { kind: "notes"; count: number }
  | { kind: "selection" }
  | { kind: "concern" }
  | { kind: "review"; partly: boolean }
  | { kind: "elsewhere"; place: Place }
  | { kind: "clear" };

export type Place = { title: string; pos: number; notes: number };
type Heading = { title: string; pos: number };

export type Situation = {
  typing: boolean;
  empty: boolean;
  reading: boolean;
  selected: boolean;
  concern: boolean;
  /** Undecided notes in the passage. */
  notes: number;
  /** Paragraphs in the passage, and how many have not been reviewed as they stand. */
  paragraphs: number;
  unreviewed: number;
  /** Steps set aside with Not now, by key. */
  later: ReadonlySet<string>;
  /** Identifies the passage, for Not now. */
  passage: string;
  elsewhere?: Place;
};

export const laterKey = (kind: NextStep["kind"], passage: string) =>
  kind + ":" + passage;

export function nextStep(s: Situation): NextStep {
  const open = (kind: NextStep["kind"]) =>
    !s.later.has(laterKey(kind, s.passage));
  if (s.typing) return { kind: "writing" };
  if (s.empty) return open("start") ? { kind: "start" } : { kind: "clear" };
  if (s.reading) return { kind: "reading" };
  // Choosing a note selects its words, so a selection with a note in it is still about the note.
  if (s.selected && !s.notes && open("selection")) return { kind: "selection" };
  if (s.concern && !s.selected && open("concern")) return { kind: "concern" };
  if (s.notes && open("notes")) return { kind: "notes", count: s.notes };
  if (s.unreviewed && !s.selected && open("review"))
    return { kind: "review", partly: s.unreviewed < s.paragraphs };
  if (s.elsewhere) return { kind: "elsewhere", place: s.elsewhere };
  return { kind: "clear" };
}

const overlaps = (a: Range, from: number, to: number) =>
  a.from < to && a.to > from;

/** The next heading after `here` whose own text has notes or has not been reviewed, going back to the top at the end. */
export function nextPlace(
  headings: Heading[],
  size: number,
  here: number,
  notes: Range[],
  unreviewed: Range[],
  later: ReadonlySet<string>,
): Place | undefined {
  for (let n = 1; n < headings.length; n++) {
    const i = (Math.max(here, -1) + n + headings.length) % headings.length;
    if (i === here) continue;
    const { title, pos } = headings[i];
    const end = headings[i + 1]?.pos ?? size;
    const count = later.has(laterKey("notes", title))
      ? 0
      : notes.filter((r) => overlaps(r, pos, end)).length;
    if (
      count ||
      (!later.has(laterKey("review", title)) &&
        unreviewed.some((r) => overlaps(r, pos, end)))
    )
      return { title, pos, notes: count };
  }
  return undefined;
}
