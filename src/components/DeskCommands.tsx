import { useState } from "react";
import { app, editorRef, type Tab } from "../lib/app";
import { sections } from "../lib/outline";
import { openDialog } from "./common";
import { evidence, trace, publish } from "./openTrace";
import type { TraceTab } from "./Workshop";

type Command = { name: string; words?: string; run: () => void };

export function commands() {
  const editor = editorRef.current;
  if (!editor) return;
  const { from } = editor.state.selection;
  const heading = sections(editor.state.doc).findLastIndex((h) => h.pos <= from && h.end > from);
  const course = app.get().meta.mode === "curriculum";
  const panel = (tab: Tab) => () => app.set({ tab });
  const task = (name: string, tab: TraceTab, words = ""): Command => ({
    name,
    words: tab + " " + words,
    run: () => trace(tab, heading),
  });
  const path = (name: string, kind: "path" | "impact" | "coverage", words: string): Command => ({
    name,
    words,
    run: () => {
      app.set({ tab: "write" });
      window.dispatchEvent(new CustomEvent("am-path", { detail: kind }));
    },
  });
  const actions: Command[] = [
    {
      name: "Organize the outline",
      run: panel("outline"),
      words: "move reorder headings structure",
    },
    {
      name: "Find sources and references",
      run: panel("sources"),
      words: "library citations papers",
    },
    {
      name: "Read editorial notes",
      run: panel("margin"),
      words: "annotations claims fact check",
    },
    {
      name: "Check the manuscript",
      run: panel("checks"),
      words: "repeats style consistency",
    },
    {
      name: "Research and saved reports",
      run: panel("research"),
      words: "web",
    },
    ...(course
      ? [
          {
            name: "Plan a private unit",
            words: "local outcomes cloud research",
            run: () => window.dispatchEvent(new Event("am-private")),
          },
          task("Visualize cognitive load","Concept load","heatmap practice concepts"),
          task("Simulate a student attempting a lab","Try a lab","adversarial learner exercise"),
          task("Check assessment quality","Assessment quality","reasoning alignment"),
          path("Assessment coverage", "coverage", "unassessed learning outcomes graph"),
          task("Check learning outcome alignment", "Outcomes", "assessments"),
          task("Create teaching materials", "Materials", "lab rubric slides question bank exercise handout"),
        ]
      : []),
    path("Learning pathway", "path", "prerequisites graph sequence"),
    path("Change impact", "impact", "dependencies graph checkpoint"),
    task("Explore terms across documents", "Atlas", "dependency definitions graph impact"),
    task("Replay passage history","Replay","time travel concept version lesson"),
    task("Compare conflicting claims","Contradictions","inconsistent meanings"),
    task("Compare drafts", "Branches", "versions"),
    task("Follow changes since a checkpoint", "Changes", "dependencies evidence propagation table cells conclusions"),
    task("Follow the reading order", "Reading", "prerequisites"),
    task(course ? "Walk through as a learner" : "Walk through as a reader", "Learner"),
    task("Propose changes across sections", "Revisions", "rewrite project"),
    task("Save editorial preferences", "Memory", "style"),
    task("Arrange sections visually", "Canvas", "cards what-if planning lessons sequence"),
    task("Trace calculations", "Variables", "formulas"),
    task("Run experiments", "Experiments", "code lab live calculations computational documents"),
    task("Investigate inconsistencies", "Debug", "curriculum debugger circular prerequisites orphaned concepts"),
    task("Manage reviewer profiles", "Profiles"),
    task("Compare reviewers", "Reviewers", "panel"),
    task("Debate a passage", "Debate","editorial roundtable"),
    { name: "Guided tours", words: "training walkthrough demos help", run: () => window.dispatchEvent(new Event("am-tours")) },
    task("Manage editions", "Editions"),
    task("Organize companion chapters", "Project"),
    task("Recover conflicting notes", "Notes"),
    {
      name: "Explore evidence",
      run: () => evidence("All", from),
      words: "map graph references",
    },
    { name: "Follow the argument", run: () => evidence("Argument", from) },
    { name: "Find passages by source", run: () => evidence("Sources", from) },
    {
      name: "Check before publishing",
      run: () => evidence("Preflight"),
      words: "export preflight",
    },
    { name: "Export manuscript", run: publish, words: "word pdf" },
    {
      name: "Inspect activity",
      run: panel("scenes"),
      words: "tokens costs models llm behind the scenes",
    },
  ];
  return openDialog({
    title: "Find a task",
    body: (close) => <Finder actions={actions} close={() => close(null)} />,
  });
}

function Finder({ actions, close }: { actions: Command[]; close: () => void }) {
  const [query, set] = useState("");
  const [all, expand] = useState(false);
  const matches = actions.filter((action) =>
    query
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((w) => (action.name + " " + (action.words ?? "")).toLowerCase().includes(w)),
  );
  const results = all || query.trim() ? matches : matches.slice(0, 6);
  const select = (action: Command) => {
    close();
    action.run();
  };
  return (
    <div className="modal-body desk-finder">
      <input
        autoFocus
        className="input"
        type="search"
        placeholder="Search for a task…"
        aria-label="Search for a task"
        value={query}
        onChange={(e) => set(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) select(results[0]);
        }}
      />
      {results.map((action) => (
        <button className="passage-link" key={action.name} onClick={() => select(action)}>
          {action.name}
        </button>
      ))}
      {!results.length && <p>No matching task. Try a shorter phrase.</p>}
      {matches.length > results.length && (
        <button className="btn btn-small" onClick={() => expand(true)}>
          Show all tasks
        </button>
      )}
    </div>
  );
}
