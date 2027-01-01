import { lazy, Suspense, useState } from "react";
import { app, editorRef } from "../lib/app";
import { sections } from "../lib/outline";
import { categories, searchTools, tools, type CapabilityId, type DeskAction } from "../lib/capabilities";
import { discovery, enableTips, watch, readGuide } from "../lib/discovery";
import { useStore } from "../lib/store";
import { openDialog } from "./common";
import { evidence, trace, publish } from "./openTrace";
import "../styles/discovery.css";

const ToolMap = lazy(() => import("./FlowExplorer").then((m) => ({ default: m.FlowExplorer })));

export type ToolFocus = { heading?: number; term?: string };
export type DeskLaunch = { action: DeskAction; focus?: ToolFocus };
export function runTool(id: CapabilityId, brief?: string, focus?: ToolFocus) {
  const editor = editorRef.current;
  if (!editor || app.get().proposal) return;
  const { from } = editor.state.selection;
  switch (id) {
    case "sources":
    case "research":
    case "scenes":
    case "checks":
    case "outline":
    case "margin":
      return app.set({ tab: id, focus: false });
    case "All":
    case "Argument":
    case "Sources":
    case "Preflight":
      return evidence(id, from);
    case "export":
      return publish();
    case "private":
    case "review":
    case "revise":
    case "draft":
    case "combine":
    case "readiness":
    case "writing":
    case "dependencies":
    case "alignment":
    case "findings":
    case "graph":
    case "overview":
    case "path":
    case "impact":
    case "coverage":
    case "evidence":
      app.set({ tab: "write", focus: false });
      window.dispatchEvent(new CustomEvent<DeskLaunch>("am-desk-tool", { detail: { action: id, focus } }));
      return;
    default: {
      const heading = sections(editor.state.doc).findLastIndex((h) => h.pos <= from && h.end > from);
      trace(id, focus?.heading ?? heading, undefined, undefined, focus?.term, brief);
    }
  }
}
export function commands() {
  if (!editorRef.current || app.get().proposal) return;
  return openDialog({
    title: "Browse all tools",
    body: (close) => <Finder curriculum={app.get().meta.mode === "curriculum"} close={() => close(null)} />,
  });
}
type Category = (typeof categories)[number];
const hints: Record<Category, string> = {
  Write: "Draft, revise or combine passages",
  Improve: "Check the manuscript or ask a reader",
  Understand: "Follow ideas and dependencies",
  Teach: "Check pacing and practice",
  Assess: "Match assessments to outcomes",
  Verify: "Trace evidence and sources",
  Organize: "Arrange sections and compare drafts",
  Publish: "Check and export a finished copy",
};
function Finder({ curriculum, close }: { curriculum: boolean; close: () => void }) {
  const [map, showMap] = useState(false);
  const [query, filter] = useState("");
  const [group, select] = useState<Category>();
  const enabled = useStore(discovery, (s) => s.enabled);
  const search = query.trim();
  const toursOnly = /^(?:guided tours?|tours?|training|demos?|help|walkthrough)$/i.test(search);
  const matches = searchTools(query, curriculum);
  const results = search ? matches : matches.filter((k) => tools[k].category === group);
  if (map)
    return (
      <Suspense fallback={<p>Opening tool map…</p>}>
        <ToolMap
          context={{ title: "Browse all tools", curriculum, choices: [] }}
          close={close}
          directory={{ initial: results[0], back: () => showMap(false) }}
        />
      </Suspense>
    );
  function open(id: CapabilityId) {
    close();
    runTool(id);
  }
  return (
    <div className="modal-body desk-finder">
      <input
        autoFocus
        className="input"
        type="search"
        placeholder="Search tools or ask a question…"
        aria-label="Search tools"
        value={query}
        onChange={(e) => filter(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            if (toursOnly) {
              close();
              watch();
            } else if (results[0]) open(results[0]);
          }
        }}
      />
      <button className="desk-back lf-open-map" onClick={() => showMap(true)}>
        View as map
      </button>
      {!search && !group ? (
        <div className="tool-categories">
          {categories
            .filter((c) => matches.some((k) => tools[k].category === c))
            .map((c) => (
              <button key={c} onClick={() => select(c)}>
                <strong>{c}</strong>
                <small>{hints[c]}</small>
              </button>
            ))}
        </div>
      ) : (
        <>
          <div className="tool-group">
            <button
              className="desk-back"
              onClick={() => {
                select(undefined);
                filter("");
              }}
            >
              ‹ All categories
            </button>
            <strong>{search ? "Search results" : group}</strong>
          </div>
          {results.map((id) => (
            <div className="tool-result" key={id}>
              <button data-tool={id} onClick={() => open(id)}>
                {tools[id].question}
                <small>
                  {tools[id].name} · {tools[id].access}
                </small>
              </button>
              <button
                aria-label={"Watch " + tools[id].name}
                title={"Watch " + tools[id].name}
                onClick={() => {
                  close();
                  watch(id);
                }}
              >
                Watch
              </button>
              <button
                aria-label={"Read about " + tools[id].name}
                title={"Read about " + tools[id].name}
                onClick={() => {
                  close();
                  readGuide(id);
                }}
              >
                Guide
              </button>
            </div>
          ))}
          {toursOnly && (
            <button
              className="passage-link"
              onClick={() => {
                close();
                watch();
              }}
            >
              Open guided tours
            </button>
          )}
          {!toursOnly && !results.length && <p>No matching tools. Try a shorter phrase or choose a category.</p>}
        </>
      )}
      <footer>
        <label>
          <input type="checkbox" checked={enabled} onChange={(e) => enableTips(e.target.checked)} /> Occasional
          tool tips
        </label>
        <button
          className="desk-back"
          onClick={() => {
            close();
            watch();
          }}
        >
          Guided tours
        </button>
      </footer>
    </div>
  );
}
