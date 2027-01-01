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

export default function DeskEvidence({ editor, from, to }: { editor: Editor; from: number; to: number }) {
  const refs = useStore(app, (s) => s.meta.references);
  const items = useStore(app, (s) => s.research);
  const theme = useStore(app, (s) => s.theme);
  const annos = annoState(editor).annos;
  const doc = editor.state.doc;
  const passages = useMemo(() => evidenceMap(doc, refs, items, annos), [doc, refs, items, annos]);
  const nearby = passages.filter((p) => p.pos >= from && p.pos < to);
  const answer = evidenceAnswer(nearby);
  return (
    <>
      <h2>Evidence here</h2>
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
      {!!nearby.length && (
        <AskReader
          facts={answer.facts}
          question="What supports this passage?"
          focus="Saved evidence for this passage"
        />
      )}
    </>
  );
}
