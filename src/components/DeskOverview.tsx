import { trace } from "./openTrace";
import type { Editor } from "@tiptap/core";
import { useEffect, useMemo, useState } from "react";
import type { Desk } from "../../shared/workshop";
import { course } from "../lib/course";
import { jumpToSection, outcomesOf, type SectionInfo } from "../lib/outline";
import { currentMarkdown, sync } from "../lib/saving";
import { deskFor } from "../lib/workspace";
import { ConceptMap, type Arc } from "./ConceptMap";
import { openDialog } from "./common";
import "../styles/atlas.css";

export default function DeskOverview({
  editor,
  id,
  headings,
  lesson,
  lessons,
}: {
  editor: Editor;
  id: string;
  headings: SectionInfo[];
  lesson?: SectionInfo;
  lessons: { from: number; to: number; title: string }[];
}) {
  const { doc } = editor.state;
  const [data, set] = useState<Desk>();
  const [failed, fail] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    const reload = () => refresh((n) => n + 1);
    window.addEventListener("am-trace-update", reload);
    return () => window.removeEventListener("am-trace-update", reload);
  }, []);
  useEffect(() => {
    let live = true;
    deskFor(id, true)
      .then((d) => {
        if (live) {
          set(d);
          fail(false);
        }
      })
      .catch(() => {
        if (live) fail(true);
      });
    return () => {
      live = false;
    };
  }, [id, revision]);
  const markdown = useMemo(() => (doc && sync.id === id ? currentMarkdown() : ""), [id, doc]);
  const model = useMemo(
    () => data && course([{ id, markdown, order: data.order, links: data.links }]),
    [data, id, markdown],
  );
  return (
    <>
      <h2>Course overview</h2>
      <button className="btn btn-small" onClick={() => trace("Outcomes", lesson ? headings.indexOf(lesson) : undefined)}>
        Check alignment
      </button>
      {!lessons.length && <p>Mark lesson headings to see their learning outcomes here.</p>}
      {failed && <p>I couldn't load the saved links for this course.</p>}
      {lessons.map((l) => {
        const h = headings.find((h) => h.pos === l.from)!;
        const step = model?.steps.find((s) => s.heading === headings.indexOf(h));
        return (
          <details key={l.from} open={h === lesson}>
            <summary>{l.title}</summary>
            {outcomesOf(doc, h).map((o) => {
              const links =
                model?.currentLinks.filter(
                  (link) => link.owner === id && link.lesson === step?.lesson && link.outcome === o,
                ) ?? [];
              return (
                <div key={o}>
                  <p>{o}</p>
                  {!!links.length && (
                    <button
                      className="btn btn-small"
                      onClick={() =>
                        void openDialog({
                          title: "Learning outcome",
                          wide: true,
                          body: (close) => {
                            const arcs: Arc[] = links.flatMap((link) => {
                              const source = model?.steps.find(
                                (s) => s.chapter.id === link.source && s.section === link.section && s.stamp === link.stamp,
                              );
                              const target = source && headings[source.heading];
                              return source && target
                                ? [
                                    {
                                      title: source.title,
                                      detail: source.section,
                                      label: link.stage,
                                      incoming: true,
                                      open: () => {
                                        close(null);
                                        jumpToSection(target.pos);
                                      },
                                    },
                                  ]
                                : [];
                            });
                            return (
                              <div className="modal-body">
                                <p>{o}</p>
                                <ConceptMap term="Learning outcome" arcs={arcs} compact={false} />
                                <small>Confirmed links in this document. Select a section to read it.</small>
                              </div>
                            );
                          },
                        })
                      }
                    >
                      Show linked passages ↗
                    </button>
                  )}
                </div>
              );
            })}
            {headings
              .filter((child) => child.pos >= l.from && child.pos < l.to)
              .map((child) => (
                <button key={child.pos} className="passage-link" onClick={() => jumpToSection(child.pos)}>
                  {child === h ? "Open lesson" : child.title}
                </button>
              ))}
          </details>
        );
      })}
    </>
  );
}
