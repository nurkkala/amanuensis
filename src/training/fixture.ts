import { editorRef } from "../lib/app";
import { traceStore } from "../lib/trace";
import { bookmark } from "../lib/continuity";
import { course } from "../lib/course";
import sample from "../../examples/relational-design/course.md?raw";
import { chapterFromMarkdown, extract, linkFor } from "../lib/coverage";
import { DocStyleSchema } from "../../shared/checks";
import type { Settings } from "../../shared/schemas";
import type { Desk } from "../../shared/workshop";
import type { Pending } from "../../shared/privacy";

const id = "training-gallery";
const doc = "/api/docs/" + id;
const tour = window.frameElement?.getAttribute("data-am-training");
let created = "";
let markdown =
  tour === "first"
    ? ""
    : tour === "conflicts"
      ? sample
          .replace("The courier is at the door.", "An artist can have two identifiers. The courier is at the door.")
          .replace("Plan on seven", "An artist cannot have two identifiers. Plan on seven")
      : tour === "impact"
        ? sample.replace(
            "Plan on seven",
            "| Task | Minutes |\n| --- | --- |\n| Project | 120 |\n\nAllow 105 minutes for the project.\n\nPlan on seven",
          )
        : sample;
if (tour === "return") {
  const { steps } = course([{ id, markdown, order: 0, links: [] }]);
  const mark = bookmark(
    steps,
    steps.find((s) => s.title.includes("Resolve the packing slip")),
  );
  localStorage.setItem("am-spot-" + id, JSON.stringify({ ...mark, at: Date.now() - 7200000 }));
}
if (tour === "first") {
  window.addEventListener("am-practice-type", (e) => {
    const editor = editorRef.current!;
    const char = (e as CustomEvent<string>).detail;
    if (char === "\n") editor.commands.enter();
    else if (char === " " && editor.state.selection.$from.parent.textContent === "-")
      editor
        .chain()
        .deleteRange({ from: editor.state.selection.from - 1, to: editor.state.selection.from })
        .toggleBulletList()
        .run();
    else editor.view.dispatch(editor.state.tr.insertText(char));
  });
}
const accepted =
  tour === "memory"
    ? ["For this unit, the ", "In this lesson the "].map((before) => ({
        before,
        was: "objective",
        now: "learning outcome",
        after: " is to",
      }))
    : [];
const earlier = markdown
  .replace("The courier is at the door.", "A print needs shipping.")
  .replace("| Project | 120 |", "| Project | 105 |");
const { outcomes, evidence } = extract(chapterFromMarkdown({ id, markdown, order: 0 }));
const links = outcomes.flatMap((o) =>
  evidence.flatMap((e) =>
    o.lessonId && e.lessonId === o.lessonId && e.stage && !e.sectionId?.endsWith("-guide")
      ? [linkFor(o, e, e.stage)]
      : [],
  ),
);
const desk: Desk = {
  links,
  coverageRev: null,
  branches: [],
  conflicts: [],
  project: "",
  order: 0,
  style: DocStyleSchema.parse({}),
  members: [],
};
const settings: Settings = {
  backends: [
    {
      id: "practice",
      kind: "ollama",
      model: "Practice model",
      label: "Simulated local",
      baseUrl: "http://localhost:11434",
      apiKey: "",
      command: "",
    },
    { id: "demo", kind: "demo", model: "Training", label: "Simulated reply", baseUrl: "", apiKey: "", command: "" },
  ],
  roles: { writer: "demo", researcher: "demo", watcher: "demo" },
  watch: { mode: "off", delayMs: 5000, autoFactCheck: false },
  search: { provider: "none", apiKey: "", baseUrl: "" },
};
if (tour === "revision" || tour === "readiness") settings.roles.writer = "practice";
let pending: Pending | null = null;
window.addEventListener("am-training-warning", () => {
  pending = {
    id: "practice",
    destination: "Training example · no external connection",
    headings: { lesson: "Two artists, one name", topic: "Candidate keys" },
    content: "Research candidate keys for the lesson Two artists, one name. Suggest sources for the author to verify.",
    web: true,
  };
});

export function respond(path: string, init?: RequestInit) {
  const json = Response.json.bind(Response);
  if (path === "/api/library/" + id || path === "/api/backends/status") return json([]);
  if (path === "/api/style" || path === "/api/style/" + id) return json(desk.style);
  if (path === doc && init?.method === "PUT") {
    markdown = JSON.parse(String(init.body)).markdown;
    return json({ ok: true, rev: "example", savedAt: Date.now() });
  }
  if (path === doc + "/state" && init?.method === "PUT") return json({ conflict: false, rev: "example" });
  if (path === "/api/settings") return json(settings);
  if (path === "/api/review" && tour === "editorial-notes") {
    const {passage}=JSON.parse(String(init?.body));
    return json({ suggestions: passage.includes("The courier") ? [{
      kind:"clarity", severity:"suggest", quote:"The courier", replacement:"The gallery’s courier",
      explanation:"Identifying the gallery here can help readers picture who is waiting.",
    }] : [], claims: passage.includes("Two prints match.") ? [{
      quote: "Two prints match.", claim: "Two prints match.", checkworthiness: "high",
    }] : [] });
  }
  if (path === "/api/docs" && tour === "first") {
    if (init?.method === "POST") {
      const { title, mode, level } = JSON.parse(String(init.body));
      created = title;
      markdown = ["---", "title: " + title, "mode: " + mode, "curriculum-level: " + level, "---", ""].join("\n");
      return json({ id });
    }
    return json(created ? [{ id, title: created, mode: "curriculum", updated: 0, words: 0 }] : []);
  }
  if (path === "/api/docs")
    return json([{ id, title: "Relational Database Design", mode: "curriculum", updated: 0, words: 6912 }]);
  if (path === doc) return json({ markdown, rev: "example", writers: {} });
  if (path === doc + "/rev") return json({ rev: "example" });
  if (path === doc + "/state") return json({ rev: "example", state: { accepted } });
  if (path === doc + "/history")
    return json([{ id: "old", kind: "named", name: "First draft", words: 6100, at: Date.now() - 86400000 }]);
  if (path === doc + "/history/old") return json({ markdown: earlier });
  if (path === "/api/records/" + id) return json({ Document: { rev: null, items: [] } });
  if (path === "/api/workshop/" + id)
    return json({
      ...desk,
      savedText: markdown,
      checkpoint: { at: Date.now() - 86400000, chapters: [{ id, markdown: earlier, links, order: 0 }] },
    });
  if (path === "/api/export/" + id)
    return json({
      options: { numbered: true, format: "markdown" },
      engines: [],
      templates: [],
      styles: [],
      document: { curriculum: true, remoteImageHosts: [] },
    });
  if (path === "/api/studio/figures/" + id) return json({ figures: [] });
  if (path === "/api/privacy/pending") return json(pending);
  if (path === "/api/privacy/decision" && JSON.parse(String(init?.body)).allow === false) {
    pending = null;
    return json({});
  }
  if (path === "/api/compose") {
    const { operation, instruction, source } = JSON.parse(String(init?.body));
    if (operation === "debate") {
      if (instruction.startsWith("Moderate"))
        return json({
          markdown:
            "Both reviewers would keep the shipping decision. The educator wants a prediction. The skeptic wants learners to state what evidence they still need.",
        });
      const skeptic =
        instruction.startsWith("Respond as Skeptic") ||
        instruction.startsWith("Act as Skeptic") ||
        instruction.includes("Skeptic. ");
      return json({
        markdown: skeptic
          ? "The packing slip is ambiguous. Ask what evidence would justify releasing either print."
          : "Keep the courier in the opening. Ask learners to predict the consequence of choosing by title alone.",
      });
    }
    if (operation === "plan") {
      const parts = JSON.parse(source);
      const edits = [
        [
          "The courier is at the door.",
          "The courier is waiting. Which print will you release?",
          "Ask for a decision up front.",
        ],
        [
          "Plan on seven",
          "First, predict what happens if the wrong print leaves. Plan on seven",
          "Carry the question into the orientation.",
        ],
      ].map(([from, to, reason]) => {
        const part = parts.find((p: { text: string }) => p.text.includes(from));
        return { index: part.index, reason, replacement: part.text.replace(from, to) };
      });
      return json({ summary: "Connect the opening question to the orientation.", edits });
    }
    return json({
      markdown:
        "Simulated attempt · I can identify the two prints, but I need to check which information on the slip distinguishes them. I would ask for the work number before shipping.",
    });
  }
  if (path === "/api/chat" && tour === "quick-review") {
    const text =
      "### Suggestion 1\n\nWhere: Two prints called Low Tide\n\nQuote: The courier is at the door.\n\nWhat: The reader has no decision to make yet.\n\nWhy: A decision gives the reader a reason to look for a unique identifier.\n\nSuggested action: Ask which print to send.\n\n### Suggestion 2\n\nWhere: Field kit\n\nWhat: The materials are scattered.\n\nWhy: Learners may miss a tool.\n\nSuggested action: List the materials needed before the first lab.";
    return new Response("data: " + JSON.stringify({ type: "text", text }) + '\n\ndata: {"type":"done"}\n\n', {
      headers: { "content-type": "text/event-stream" },
    });
  }
  if (path === "/api/transform") {
    const { selection, instruction } = JSON.parse(String(init?.body));
    const reply = selection.replace(
      "The courier is at the door.",
      "The courier is waiting. Which print will you send?",
    );
    traceStore.set({
      connected: true,
      selectedId: "example",
      entries: [
        {
          id: "example",
          activityId: "example",
          activity: "Training · revise section",
          step: "transform",
          kind: "model",
          mode: "stream",
          backendKind: "demo",
          backendLabel: "Simulated reply",
          startedAt: Date.now() - 600,
          endedAt: Date.now(),
          status: "done",
          prompt: instruction + "\n" + selection,
          raw: reply,
          output: reply,
          notes: [],
        },
      ],
    });
    return new Response("data: " + JSON.stringify({ type: "text", text: reply }) + '\n\ndata: {"type":"done"}\n\n', {
      headers: { "content-type": "text/event-stream" },
    });
  }
  return json({ error: "Unavailable during a guided tour." }, { status: 404 });
}
