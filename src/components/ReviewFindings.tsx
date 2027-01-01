import { leavingPassage } from "../lib/navigation";
import { useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import { useDesk } from "./useDesk";
import { annoState } from "../editor/annotations";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { currentMarkdown, sync } from "../lib/saving";
import { manuscript, deskFor } from "../lib/workspace";
import { course } from "../lib/course";
import { coverage, chapterFromMarkdown } from "../lib/coverage";
import { checkStore } from "../lib/checkup";
import { evidenceMap } from "../lib/evidenceMap";
import { reviewQueue } from "../lib/reviewQueue";
import { ReviewQueue, useDecisions } from "./ReviewQueue";
import { Cited } from "./Cited";
import "../styles/workspace.css";

import { requestReview, projectText } from "../lib/workspace";
import { reviewers } from "../../shared/workshop";
import { backendLabel, toast } from "../lib/app";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
export default function ReviewFindings({
  id,
  editor,
  prepare,
}: {
  id: string;
  editor: Editor;
  prepare: (text: string, scope: string) => void;
}) {
  const meta = useStore(app, (s) => s.meta);
  const reports = useStore(app, (s) => s.research);
  const checks = useStore(checkStore, (s) => s.findings);
  const doc = editor.state.doc;
  const desk = useDesk(id);
  const [scope, select] = useState("Document");
  const [reviewer, choose] = useState("");
  const [states, update] = useDecisions(id);
  const [error, fail] = useState("");
  const data = useMemo(() => {
    if (!desk || sync.id !== id || !doc) return;
    const docs = [{ id, markdown: currentMarkdown(), links: desk.links, order: desk.order }, ...desk.members];
    const model = course(docs);
    return { model, map: coverage(docs.map(chapterFromMarkdown), model.links) };
  }, [desk, id, doc]);
  const model = useMemo(() => manuscript(doc), [doc]);
  const annos = annoState(editor).annos;
  const passages = useMemo(
    () => evidenceMap(doc, meta.references, reports, annos),
    [doc, meta.references, reports, annos],
  );
  const queue = useMemo(
    () => reviewQueue(id, model.headings, checks, annos, reports, data?.map, data?.model, passages),
    [id, model, checks, annos, reports, data, passages],
  );
  const latest = reports.find((r) => r.kind === "docreview");
  function jump(pos: number) {
    if (pos > editor.state.doc.content.size) return;
    leavingPassage();
    editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
  }
  function assist(prompt: string, revise: boolean, pos?: number) {
    if (pos !== undefined) jump(pos);
    const paragraph = pos !== undefined && model.paragraphs.some((p) => p.from <= pos && p.to > pos);
    prepare(
      (revise && pos !== undefined ? "Revise this passage. " : "") + prompt,
      pos === undefined ? "Document" : paragraph ? "Paragraph" : "Section",
    );
  }
  async function review() {
    if (needsConfirmation(app.get().settings, "writer", undefined, access.get().trust)) return reviewAccess();
    try {
      const files = scope === "Project" ? await deskFor(id, true) : undefined;
      if (sync.id !== id) return;
      if (files && !files.members.length) return toast("There are no other chapters in this project.");
      const markdown = currentMarkdown();
      await requestReview(files ? projectText(markdown, files) : markdown, scope, "", reviewer, "");
    } catch (err) {
      fail(String(err));
    }
  }
  return (
    <section className="review-findings">
      <h2>Review findings</h2>
      {desk === null && <p role="alert">Project and learning outcome links unavailable.</p>}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Request a review</summary>
        <select className="input" aria-label="Review scope" value={scope} onChange={(e) => select(e.target.value)}>
          <option value="Document">This manuscript</option>
          {!!desk?.members.length && <option value="Project">Project · all chapters</option>}
        </select>
        <select
          className="input"
          aria-label="Reviewer perspective"
          value={reviewer}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">General reader</option>
          {Object.keys(reviewers).map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
        <small>
          {backendLabel("writer")} ·{" "}
          {scope === "Project" ? "All chapter texts in project order" : "Full manuscript"}
        </small>
        <button className="btn btn-small" disabled={latest?.status === "running"} onClick={() => void review()}>
          Get suggestions
        </button>
      </details>
      {latest && (
        <article>
          <small>{latest.title}</small>
          {latest.review ? <Cited text={latest.review.overall} markdown /> : latest.error || "Reading…"}
        </article>
      )}
      <ReviewQueue {...{ id, rows: queue, states, update, jump, assist, target: "" }} />
    </section>
  );
}
