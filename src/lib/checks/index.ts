import type { CheckFinding, StyleGuide } from "../../../shared/checks";
import { GROUP_LABEL } from "../../../shared/checks";
import type { WritingMode } from "../../../shared/schemas";
import type { DocModel } from "./model";
import { repeats } from "./repeats";
import * as R from "./rules";
import { styleChecks } from "./style";

export { aiSections, buildModel, locateQuote, type DocModel } from "./model";
export { readMechanics } from "./style";

/** Every instant check that suits this kind of writing. What the style guide settles isn't also reported as inconsistent. */
export function instantChecks(d: DocModel, mode: WritingMode, guide: StyleGuide): CheckFinding[] {
  const m = guide.mechanics;
  const copies = repeats(d.doc);
  const out = [...copies, ...styleChecks(d, guide), ...R.placeholders(d), ...R.repeated(d), ...R.references(d)];
  if (!m.spelling) out.push(...R.spellingVariety(d));
  out.push(...R.capitals(d));
  if (mode !== "creative") {
    out.push(
      ...R.hyphenation(d),
      ...R.headings(d, { case: !m.headings }),
      ...R.acronyms(d, mode, guide.glossary),
      ...R.units(d, mode, { spacing: !m.unitSpace, system: !m.units }),
      ...R.numbers(d, { percent: !m.percent }),
      ...R.longPassages(d),
    );
  }
  if (mode === "engineering") out.push(...R.requirements(d));
  return arrange(dedupe(out));
}

/** A variant the style guide already covers needn't be reported twice. */
function dedupe(list: CheckFinding[]): CheckFinding[] {
  const styled = new Set(list.filter((f) => f.group === "style").flatMap((f) => f.places.map((p) => p.from)));
  // Sections with one title are no surprise when one is a copy of the other.
  const copied = list.filter((f) => f.group === "repeats").map((f) => f.places);
  const known = (f: CheckFinding) => f.key.startsWith("heading-twice:") && copied.some((places) => f.places.every((p) => places.some((c) => p.from >= c.from && p.to <= c.to)));
  return list.filter((f) => !known(f)).filter((f) => f.group !== "spelling" || !f.places.some((p) => styled.has(p.from)));
}

const GROUPS = Object.keys(GROUP_LABEL);
const LEVELS = ["problem", "suggestion", "note"];

export function arrange(list: CheckFinding[]): CheckFinding[] {
  for (const f of list) f.places.sort((a, b) => a.from - b.from);
  return list.sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) || (a.places[0]?.from ?? 0) - (b.places[0]?.from ?? 0));
}
