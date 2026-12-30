import { useEffect, useMemo, useState } from "react";
import { planSchema, type Plan } from "../../shared/production";
import type { Studio } from "./Production";
import { partition, revised } from "../lib/production";
import { call } from "../lib/api";
import { editorRef, toast, documentSignal } from "../lib/app";
import { readFrontMatter } from "../lib/frontmatter";
import { sync, currentMarkdown, openDocument } from "../lib/saving";
import { DiffView } from "./DiffView";
type Undo = { rev: string; files: string[] };
export function ProjectEdits({ s, instruction }: { s: Studio; instruction: string }) {
  const [undo, setUndo] = useState<Undo | null>(null);
  const [plan, load] = useState<Plan>();
  const [selected, pick] = useState<number[]>([]);
  const url = "/api/batch/" + s.id;
  useEffect(() => {
    const ctl = new AbortController();
    void call<Undo | null>("GET", url, undefined, ctl.signal)
      .then(setUndo)
      .catch(() => {});
    return () => ctl.abort();
  }, [url]);
  const files = useMemo(
    () => [{ id: s.id, markdown: s.text }, ...s.desk.members].map((d) => ({ ...d, book: partition(d.markdown) })),
    [s.id, s.text, s.desk.members],
  );
  const sections = files.flatMap((d) => d.book.parts.map((p) => ({ id: d.id, part: p })));
  function show(p: Plan) {
    const indexes = new Set(p.edits.map((e) => e.index));
    if (indexes.size !== p.edits.length || [...indexes].some((i) => !sections[i])) throw Error("Invalid project edit targets.");
    load(p);
    pick([]);
  }
  async function generate() {
    const source = JSON.stringify(sections.map(({ id, part }, index) => ({ id, index, path: part.path, text: part.text })));
    const answer = await call(
      "POST",
      "/api/compose",
      {
        backend: s.backend,
        operation: "plan",
        instruction:
          "Revise across the supplied files. For each affected global index, return complete replacement Markdown for that section alone. Preserve headings, IDs, citations and formatting. " +
          instruction,
        source,
      },
      documentSignal(),
    );
    show(planSchema.parse(answer));
  }
  const proposed = files.flatMap((d) => {
    const edits = (plan?.edits ?? [])
      .filter((e) => selected.includes(e.index) && sections[e.index].id === d.id)
      .map((e) => ({ ...e, index: sections[e.index].part.index }));
    if (!edits.length) return [];
    return [
      {
        id: d.id,
        before: d.markdown,
        after: revised(
          d.book,
          { summary: "", edits },
          edits.map((e) => e.index),
        ),
      },
    ];
  });
  async function submit(revert: boolean) {
    if (sync.id !== s.id || currentMarkdown() !== s.text || !(await sync.flush()) || currentMarkdown() !== s.text)
      throw Error("Save first and reopen Trace.");
    if (!revert && proposed.some((e) => readFrontMatter(e.after).source.error || !readFrontMatter(e.after).body.trim()))
      throw Error("Invalid or empty chapter.");
    if (
      !window.confirm(
        (revert ? "Reverse the last project batch" : "Apply the selected project changes") +
          "? Previous versions will be in History.",
      )
    )
      return;
    const result = await call<{ changed: string[] }>(
      "POST",
      url,
      revert ? { undo: undo?.rev } : { edits: proposed },
      documentSignal(),
    );
    s.close();
    if (result.changed.includes(s.id) && sync.id === s.id && editorRef.current && currentMarkdown() === s.text)
      await openDocument(editorRef.current, s.id);
    toast("Updated " + result.changed.join(", "));
  }
  const shared = sections.flatMap(({ part, id }, index) => {
    const key = part.text.match(/<!--\s*reuse:\s*([\w-]+)\s*-->/)?.[1];
    return key ? [{ key, index, id, part }] : [];
  });
  return (
    <details>
      <summary>Project revisions · {files.length} manuscripts</summary>
      <p>
        Include all project chapters in one request. Choose individual changes below. Undo is available from the originating
        manuscript.
      </p>
      <button className="btn" disabled={!instruction.trim()} onClick={() => s.run(generate)}>
        Plan across files
      </button>
      {undo && (
        <button className="btn" onClick={() => s.run(() => submit(true))}>
          Reverse last batch · {undo.files.join(", ")}
        </button>
      )}
      <p>
        Mark reusable sections with a standalone <code>{"<!-- reuse: parallel-example -->"}</code> below each heading. Matching
        markers link copies.
      </p>
      {shared.map((a) => {
        const others = shared.filter((b) => b.key === a.key && a.index !== b.index);
        return (
          <article key={a.index}>
            {a.key} · {a.id} / {a.part.title} → {others.map((b) => b.id + " / " + b.part.title).join(", ") || "No other copies"}
            <button
              className="btn"
              disabled={!others.length || !a.part.depth || others.some((b) => !b.part.depth)}
              onClick={() =>
                show({
                  summary: "Refresh copies of " + a.key,
                  edits: others.map((b) => ({
                    index: b.index,
                    reason: "Update from " + a.id,
                    replacement: b.part.text.split("\n")[0] + "\n" + a.part.text.split("\n").slice(1).join("\n"),
                  })),
                })
              }
            >
              Use as source
            </button>
          </article>
        );
      })}
      {plan && (
        <>
          <p>{plan.summary}</p>
          {plan.edits.map((e) => (
            <article key={e.index}>
              <label>
                <input
                  type="checkbox"
                  checked={selected.includes(e.index)}
                  onChange={(ev) => pick(ev.target.checked ? [...selected, e.index] : selected.filter((i) => i !== e.index))}
                />
                {sections[e.index].id} / {sections[e.index].part.path} · {e.reason}
              </label>
              <DiffView before={sections[e.index].part.text} after={e.replacement} />
            </article>
          ))}
          {proposed.map((e) => (
            <details key={e.id}>
              <summary>Combined changes · {e.id}</summary>
              <DiffView before={e.before} after={e.after} />
            </details>
          ))}
          <button className="btn" disabled={!proposed.length} onClick={() => s.run(() => submit(false))}>
            Apply to {proposed.length} files
          </button>
        </>
      )}
    </details>
  );
}
