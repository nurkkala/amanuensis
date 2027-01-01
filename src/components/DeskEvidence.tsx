import { leavingPassage } from "../lib/navigation";
import { usePassageRanges } from "./usePassageRanges";
import { Recheck } from "./Recheck";
import type { FollowUp } from "../lib/recheck";
import { evidenceAnswer } from "../lib/investigations";
import { AskReader } from "./Interpretation";
import type { Editor } from "@tiptap/core";
import { useMemo } from "react";
import { annoState } from "../editor/annotations";
import { app } from "../lib/app";
import { useStore } from "../lib/store";
import { evidenceMap } from "../lib/evidenceMap";
import { Graph } from "./EvidenceMap";
import { openDialog } from "./common";

export default function DeskEvidence({
  editor,
  from,
  to,
  follow,
}: {
  follow?: FollowUp;
  editor: Editor;
  from: number;
  to: number;
}) {
  const [range] = usePassageRanges(editor, [{ from, to }]);
  const refs = useStore(app, (s) => s.meta.references);
  const items = useStore(app, (s) => s.research);
  const theme = useStore(app, (s) => s.theme);
  const annos = annoState(editor).annos;
  const doc = editor.state.doc;
  const passages = useMemo(() => evidenceMap(doc, refs, items, annos), [doc, refs, items, annos]);
  const nearby = passages.filter((p) => p.pos >= range.from && p.pos < range.to);
  const answer = evidenceAnswer(nearby);
  const check = {
    capability: "evidence" as const,
    canAsk: !!nearby.length,
    focus: "Current passage",
    question: "What supports this passage?",
    answer: answer.answer,
    next: answer.next,
    facts: answer.facts,
  };
  return (
    <>
      <h2>Evidence here</h2>
      <Recheck
        check={check}
        version={passages}
        links
        follow={follow}
        next={nearby.length ? answer.next : "Add a source for the claim or check another passage."}
        gaps={
          !nearby.length
            ? ["No saved evidence in the checked passage."]
            : nearby.filter((p) => p.attention || !p.links.length).map((p) => p.title)
        }
        items={nearby.flatMap((p) =>
          p.links.length
            ? p.links.map((l) =>
                [p.kind, p.title, l.key, l.name, l.status, l.url, l.attention ? "Check source" : ""]
                  .filter(Boolean)
                  .join(" · "),
              )
            : [p.kind + " · " + p.title + " · No source"],
        )}
      />
      {!!nearby.length && (
        <p>
          {answer.answer} {answer.next}
        </p>
      )}
      {!nearby.length && (
        <p>No saved claims, citations or references in this passage. Try selecting another paragraph.</p>
      )}
      {nearby.map((p, i) => (
        <button
          className="passage-link"
          key={i}
          onClick={() =>
            void openDialog({
              title: "Evidence for this passage",
              wide: true,
              body: (close) => (
                <div className="evidence">
                  <Graph
                    theme={theme}
                    item={p}
                    jump={(pos) => {
                      close(null);
                      leavingPassage();
                      editor.chain().focus().setTextSelection(pos).scrollIntoView().run();
                    }}
                  />
                </div>
              ),
            })
          }
        >
          <b>
            {p.kind} · {p.links.length} {p.links.length === 1 ? "link" : "links"} ↗
          </b>
          {p.title}
        </button>
      ))}
      {!!nearby.length && <AskReader check={check} focus="Saved evidence for this passage" />}
    </>
  );
}
