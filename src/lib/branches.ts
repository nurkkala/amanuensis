import { diffSeq } from "./diff";
const lines = (s: string) => s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
type Edit = { start: number; end: number; value: string[]; local: boolean };
function changes(base: string[], other: string, local: boolean) {
  const next = lines(other),
    out: Edit[] = [];
  let at = 0,
    active: Edit | undefined;
  for (const step of diffSeq(base, next)) {
    if (step.op === "same") {
      at++;
      active = undefined;
      continue;
    }
    if (!active) {
      active = { start: at, end: at, value: [], local };
      out.push(active);
    }
    if (step.op === "del") active.end = ++at;
    else active.value.push(next[step.b!]);
  }
  return out;
}
// Group overlapping edits in base coordinates so a conflicting replacement
// always shows the entire affected local passage, including insertions.
export function compare(baseText: string, local: string, proposed: string) {
  const base = lines(baseText);
  const edits = [...changes(base, local, true), ...changes(base, proposed, false)].sort((a, b) => a.start - b.start);
  const parts: { before: string; after: string; conflict: boolean; section: string }[] = [];
  let cursor = 0,
    section = "Opening",
    scanned = 0;
  const fixed = (before: string) => parts.push({ before, after: before, conflict: false, section });
  for (let i = 0; i < edits.length;) {
    const start = edits[i].start;
    fixed(base.slice(cursor, start).join(""));
    let end = start;
    const group: Edit[] = [];
    while (i < edits.length && (edits[i].start === start || edits[i].start < end)) {
      end = Math.max(end, edits[i].end);
      group.push(edits[i++]);
    }
    while (scanned <= start) {
      const line = base[scanned++];
      if (/^#+\s/.test(line ?? "")) section = line.trim() + " · line " + scanned;
    }
    const side = (local: boolean) => {
      let at = start,
        text = "";
      for (const e of group)
        if (e.local === local) {
          text += base.slice(at, e.start).join("") + e.value.join("");
          at = e.end;
        }
      return text + base.slice(at, end).join("");
    };
    const before = side(true);
    if (group.every((e) => e.local)) fixed(before);
    else parts.push({ before, after: side(false), conflict: group.some((e) => e.local), section });
    cursor = end;
  }
  fixed(base.slice(cursor).join(""));
  return parts;
}
