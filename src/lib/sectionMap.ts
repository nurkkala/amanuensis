import type { Course, Step } from "./course";

export type Neighbor = { step: Step; term?: string };

/** What a section builds on and what builds on it, from the terms each defines and uses. Falls back to reading order. */
export function neighbors(
  { steps, definitions }: Course,
  here: Step,
  most = 2,
) {
  const at = steps.indexOf(here);
  const before = new Map<Step, string>(),
    after = new Map<Step, string>();
  for (const term of [...here.requires, ...here.mentions]) {
    const def = definitions
      .get(term)
      ?.find((d) => d !== here && steps.indexOf(d) < at);
    if (def && !before.has(def)) before.set(def, term);
  }
  for (const step of steps.slice(at + 1))
    for (const term of [...step.requires, ...step.mentions])
      if (here.defines.has(term) && !after.has(step)) after.set(step, term);
  const list = (found: Map<Step, string>, next?: Step): Neighbor[] =>
    found.size
      ? [...found].slice(0, most).map(([step, term]) => ({ step, term }))
      : next
        ? [{ step: next }]
        : [];
  const readable = (s: Step) => s.title && s.heading >= 0;
  return {
    before: list(before, steps.slice(0, at).findLast(readable)),
    after: list(after, steps.slice(at + 1).find(readable)),
    more: Math.max(0, before.size - most) + Math.max(0, after.size - most),
  };
}
