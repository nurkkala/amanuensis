import { useMemo, useState } from "react";
import { capital, counted } from "../../shared/counts";
import { diffDocs, type DiffBlock } from "../lib/diff";

/** Unchanged paragraphs shown on either side of a change. */
const AROUND = 1;

/** What changed from `before` to `after`: removals struck through, additions highlighted. */
export function DiffView({ before, after, empty = "No differences." }: { before: string; after: string; empty?: string }) {
  const blocks = useMemo(() => diffDocs(before, after), [before, after]);
  const [all, setAll] = useState(false);
  if (!blocks.some((b) => b.op !== "same")) return <p className="muted diff-none">{empty}</p>;

  const near = blocks.map((_, i) => all || blocks.slice(Math.max(0, i - AROUND), i + AROUND + 1).some((b) => b.op !== "same"));
  const rows: (DiffBlock | number)[] = [];
  blocks.forEach((b, i) => {
    if (near[i]) rows.push(b);
    else if (typeof rows.at(-1) === "number") (rows[rows.length - 1] as number)++;
    else rows.push(1);
  });
  return (
    <div className="diff-view">
      {rows.map((r, i) =>
        typeof r === "number" ? (
          <button key={i} className="diff-gap" onClick={() => setAll(true)}>
            {capital(counted(r, "unchanged paragraph"))}
          </button>
        ) : r.op === "change" ? (
          <p key={i} className="diff-change">
            {r.runs.map((x, j) => (x.op === "add" ? <ins key={j}>{x.text}</ins> : x.op === "del" ? <del key={j}>{x.text}</del> : <span key={j}>{x.text}</span>))}
          </p>
        ) : (
          <p key={i} className={`diff-${r.op}`}>
            {r.op === "add" ? <ins>{r.text}</ins> : r.op === "del" ? <del>{r.text}</del> : r.text}
          </p>
        ),
      )}
    </div>
  );
}
