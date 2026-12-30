import { useState } from "react";
import { reviewers } from "../../shared/workshop";
import type { DocReview } from "../../shared/schemas";
import { app, documentSignal, docContext } from "../lib/app";
import { uid } from "../lib/store";
import { call } from "../lib/api";

export function ReviewPanel({ text, run }: { text: string; run: (fn: () => Promise<void>) => void }) {
  const [jobs, set] = useState<Record<string, string>>({ Skeptic: "" });
  const [reports, update] = useState<{ role: string; review: DocReview }[]>([]);
  const backends = app.get().settings?.backends ?? [];
  async function read() {
    const signal = documentSignal(),
      context = docContext();
    update([]);
    const errors: string[] = [];
    for (const [role, backend] of Object.entries(jobs)) {
      signal.throwIfAborted();
      try {
        const review = await call<DocReview>("POST", "/api/docreview", { context, markdown: text, backend, reviewer: role }, signal);
        signal.throwIfAborted();
        update((old) => [...old, { role, review }]);
        app.set((s) => ({
          research: [
            {
              id: uid(),
              title: role + " · " + (backends.find((b) => b.id === backend)?.label ?? "Writer"),
              kind: "docreview",
              passage: "",
              anchor: null,
              status: "done",
              review,
            },
            ...s.research,
          ],
        }));
      } catch (e) {
        errors.push(role + " — " + String(e));
      }
    }
    if (errors.length) throw Error(errors.join(" / "));
  }
  const issues = new Map<string, { section: string; issue: string; answers: Map<string, string[]> }>();
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  for (const { role, review } of reports)
    for (const i of review.issues) {
      const key = norm(i.section) + "|" + norm(i.issue);
      const group = issues.get(key) ?? { ...i, answers: new Map<string, string[]>() };
      group.answers.set(i.suggestion, [...(group.answers.get(i.suggestion) ?? []), role + " · " + i.priority]);
      issues.set(key, group);
    }
  return (
    <>
      <h3>Independent readings</h3>
      <p>Each selected reviewer receives the whole manuscript. Reports are kept in Research. Demo gives sample responses.</p>
      {Object.entries(reviewers).map(([role, description]) => (
        <div key={role} className="wkrow" title={description}>
          <label>
            <input
              type="checkbox"
              checked={role in jobs}
              onChange={(e) => {
                const copy = { ...jobs };
                if (e.target.checked) copy[role] = "";
                else delete copy[role];
                set(copy);
              }}
            />{" "}
            {role}
          </label>
          {role in jobs && (
            <select aria-label={role + " backend"} value={jobs[role]} onChange={(e) => set({ ...jobs, [role]: e.target.value })}>
              <option value="">Writer default</option>
              {backends.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          )}
        </div>
      ))}
      <button className="btn btn-primary" disabled={!Object.keys(jobs).length} onClick={() => run(read)}>
        Run selected reviews
      </button>
      {reports.map((r) => (
        <p key={r.role}>
          <strong>{r.role}</strong> {r.review.overall}
        </p>
      ))}
      {Array.from(issues, ([key, i]) => (
        <article key={key}>
          <strong>
            {i.section} · {i.issue}
          </strong>
          {i.answers.size > 1 && <em> · Different recommendations</em>}
          {Array.from(i.answers, ([answer, roles]) => (
            <p key={answer}>
              {roles.join(", ")} — {answer}
            </p>
          ))}
        </article>
      ))}
    </>
  );
}
