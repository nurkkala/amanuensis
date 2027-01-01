import { ReviewNow } from "./EditorialProgress";
import { PassageNotes } from "./PassageNotes";
import { NextStep, sidebarLayout, switchSidebar } from "./NextStep";
import { useWorkspaceNavigation } from "./useWorkspaceNavigation";
import { queryFlow } from "../lib/queryFlow";
import { Cited, CitationContext, useCitations } from "./Cited";
import { useChatScroll } from "./useChatScroll";
import { lazy, Suspense, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/core";
import { annoState } from "../editor/annotations";
import {
  acceptProposal,
  closeProposal,
  propose,
  selectionMarkdown,
  editProposal,
  showVersion,
} from "../lib/amanuensis";
import { app, backendLabel, toast, type ChatMessage, type Proposal } from "../lib/app";
import { buildAtlas } from "../lib/atlas";
import { chatParts } from "../lib/chatParts";
import { course, type Step } from "../lib/course";
import { useContinuity } from "./useContinuity";
import { conflicts, conventions } from "../lib/continuity";
import { coordinated, editorialRequest, localTask, findTerm, namedScope } from "../lib/deskIntent";
import { jumpToSection, outcomesOf, sections } from "../lib/outline";
import { currentMarkdown, sync } from "../lib/saving";
import { access, needsConfirmation, reviewAccess } from "../lib/privacy";
import { traceStore } from "../lib/trace";
import { hash, uid, useStore } from "../lib/store";
import { manuscript, contextAt, combineRanges, type Target } from "../lib/workspace";
import type { sendChat } from "./Assistant";
import { Ago } from "./Ago";
import { Icon, Markdown, Spinner } from "./common";
import { ChatSourceChip } from "./Library";
import { questionFor, tools, type DeskAction } from "../lib/capabilities";
import { locationFor, starters, watch, tried, skipTip, useTip } from "../lib/discovery";
import { workload } from "../lib/curriculumReview";
import { ToolIntro } from "./ToolIntro";
import { runTool, type DeskLaunch, type ToolFocus } from "./DeskCommands";

import { DiffView } from "./DiffView";
import { PassageButtons } from "./PassageChange";
import { RevisionChoices } from "./RevisionChoices";
import { ReviewSteps } from "./ReviewSteps";
import DeskCombine from "./DeskCombine";
import { trace } from "./openTrace";
import { reviewProgress } from "../lib/editorial";
import { stamp, savedPassage, localConcern, wordingChoices } from "../lib/deskContext";
import { ProposalWarnings } from "./ProposalParts";
import "../styles/desk.css";

import { followTopic, type FollowUp } from "../lib/recheck";
import type { InvestigationTarget } from "./Investigation";
const LiveFlow = lazy(() => import("./LiveFlow"));
const Investigation = lazy(() => import("./Investigation"));
const Findings = lazy(() => import("./ReviewFindings"));
const Paths = lazy(() => import("./DeskPaths"));
const Private = lazy(() => import("./PrivateUnit").then((m) => ({ default: m.PrivateUnit })));
const Evidence = lazy(() => import("./DeskEvidence"));
const Graph = lazy(() => import("./DeskGraph"));
type Props = {
  progress: React.ReactNode;
  editor: Editor;
  id: string;
  send: typeof sendChat;
  stop: () => void;
};
export type CompanionView =
  | { kind: "investigation"; target: InvestigationTarget; key: string; follow?: FollowUp }
  | { kind: "findings" }
  | { kind: "review"; replyId: string }
  | { kind: "combine"; unit: string; ask: string }
  | { kind: "path" | "coverage" | "impact" | "overview"; heading?: number }
  | { kind: "conversation" | "history" | "private" }
  | { kind: "evidence"; key: string; follow?: FollowUp }
  | { kind: "graph"; term: string; key: string; follow?: FollowUp };
const conversation = { kind: "conversation" } as const;

function Revision({ p }: { p: Proposal }) {
  const done = p.status === "done";
  const individual = done && p.original && p.replace && p.versions;
  return (
    <section className="desk-revision">
      <small>{p.label}</small>
      <h2>{p.replace ? "Proposed revision" : "Proposed addition"}</h2>
      {individual ? (
        <RevisionChoices key={[p.id, p.at, p.elsewhere?.status].join("-")} p={p} />
      ) : done ? (
        <>
          <DiffView before={p.original ?? ""} after={p.text} empty="No wording changed." />
          {p.versions && p.versions.length > 1 && (
            <div className="row">
              <button className="btn btn-small" disabled={!p.at} onClick={() => showVersion(p.at! - 1)}>
                Earlier
              </button>
              {(p.at ?? 0) + 1} of {p.versions.length}
              <button
                className="btn btn-small"
                disabled={p.at === p.versions.length - 1}
                onClick={() => showVersion(p.at! + 1)}
              >
                Later
              </button>
            </div>
          )}
          <ProposalWarnings p={p} />
          <details>
            <summary>Read the result</summary>
            <Markdown text={p.text} />
          </details>
          <details>
            <summary>Edit the proposal</summary>
            <textarea
              className="input"
              rows={8}
              aria-label="Edit proposed text"
              value={p.text}
              onChange={(e) => editProposal(e.target.value)}
            />
          </details>
          <small>{p.versions?.[p.at ?? 0]?.by}</small>
        </>
      ) : p.error ? (
        <p role="alert">{p.error}</p>
      ) : (
        <>
          <Spinner /> Preparing a preview…
        </>
      )}
      {!individual && (
        <div className="row">
          <button className="btn btn-small" onClick={closeProposal}>
            {done ? "Discard" : "Cancel"}
          </button>
          {done && (
            <button
              className="btn btn-primary btn-small"
              disabled={!p.text.trim() || p.original === p.text}
              onClick={() => acceptProposal(p.replace ? "replace" : "insert")}
            >
              {p.replace ? "Apply revision" : "Insert draft"}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

function Turn({ m }: { m: ChatMessage }) {
  if (m.applied)
    return (
      <p className="desk-answer">
        <small>{m.content}</small>
      </p>
    );
  if (m.role === "user") return <p className="desk-question">{m.content}</p>;
  return (
    <article className="desk-answer">
      {chatParts(m.content, m.streaming).map(({ kind, text }, i) => (
        <div key={i}>
          {kind === "outline" ? (
            <pre>{text}</pre>
          ) : kind === "text" ? (
            <Cited text={text} markdown />
          ) : (
            <Markdown text={text} />
          )}
          {kind === "insert" && !m.streaming && !m.error && (
            <PassageButtons text={text.trim()} streaming={false} previewOnly />
          )}
        </div>
      ))}
      {m.streaming && (
        <small>
          <Spinner /> {m.status || "Reading…"}
        </small>
      )}
      {m.error && <p role="alert">{m.error}</p>}
      {!!m.sources?.length && (
        <details>
          <summary>Sources</summary>
          {m.sources.map((source, i) => (
            <p key={i}>
              {/^https?:\/\//i.test(source.url) ? (
                <a href={source.url} target="_blank" rel="noreferrer">
                  {source.title || source.url}
                </a>
              ) : (
                source.title
              )}
              {source.quote && <q>{source.quote}</q>}
            </p>
          ))}
        </details>
      )}
      {m.by && <small>{m.by}</small>}
    </article>
  );
}

export default function Companion({ editor, id, send, stop, progress }: Props) {
  const meta = useStore(app, (s) => s.meta);
  const messages = useStore(app, (s) => s.chat);
  const running = useStore(traceStore, (s) => s.entries.some((entry) => entry.status === "running"));
  const p = useStore(app, (s) => s.proposal);
  const { doc } = editor.state;
  const model = useMemo(() => manuscript(doc), [doc]);
  const { current, path, ranges, heading, from, to } = contextAt(editor, model);
  const curriculum = meta.mode === "curriculum";
  const activity = path.findLast((h) => h.activity || h.assessment);
  const lab =
    activity &&
    locationFor(activity, "Section", curriculum) === "lab" &&
    (!ranges.Selection || ranges.Selection.every((r) => activity.pos <= r.from && r.to <= activity.end))
      ? activity
      : undefined;
  const [view, show] = useState<CompanionView>(conversation);
  const mergeItems = useMemo(() => {
    if (view.kind !== "combine") return [];
    if (view.unit === "lessons") return model.lessons;
    if (view.unit === "paragraphs") return model.paragraphs;
    return model.headings.map((h) => ({ from: h.pos, to: h.end, title: h.title }));
  }, [model, view]);
  const draft = useState("");
  const [refinement, refine] = useState("");
  useEffect(() => {
    if (!p) refine("");
  }, [p]);
  const [input, type] = view.kind === "review" && p ? ([refinement, refine] as const) : draft;
  const [web, includeWeb] = useState(false);
  const [choice, choose] = useState("");
  const [threadId, begin] = useState("");
  useWorkspaceNavigation(editor, id, view, show, threadId, begin);
  const [privateOpened, openPrivate] = useState(false);

  const [snapshot, update] = useState(() => (sync.id === id ? currentMarkdown() : ""));
  const area = useRef<HTMLTextAreaElement>(null);
  const busy = messages.some((m) => m.streaming);
  const nextLayout = useStore(sidebarLayout, (s) => s.next);
  const options = Object.keys(ranges);
  const [held, hold] = useState("");
  // Keep a selection or paragraph from turning into the whole manuscript
  // if the cursor moves while the author is composing a request.
  const preferred = nextLayout
    ? (["Selection", "Section"].find((k) => ranges[k]) ?? "Document")
    : options[0];

  const thread = threadId ? messages.filter((m) => m.thread === threadId) : [];
  const latest = thread.at(-1);
  const previous = thread.at(-2);
  const review = view.kind === "review" ? thread.find((m) => m.id === view.replyId) : undefined;
  const wholeReply = previous?.target?.scope === "Document";
  const plan = coordinated(input);
  const task = plan ? "Revisions" : localTask(input);
  const match = !p && !task ? questionFor(input, curriculum, !!lab) : undefined;
  const request = editorialRequest(input);
  const following = request.kind === "follow" && !task;
  const saved = useMemo(
    () =>
      following &&
      !wholeReply &&
      latest?.role === "assistant" &&
      !latest.error &&
      !latest.streaming &&
      !latest.applied
        ? savedPassage(doc, previous)
        : undefined,
    [following, wholeReply, latest, previous, doc],
  );
  const usePrevious = following && !choice && !namedScope(input);
  const inferred = (input && held) || preferred;
  const scope =
    choice ||
    namedScope(input) ||
    (usePrevious
      ? "Previous passage"
      : inferred === "Document" && request.kind === "revise"
        ? "Passage"
        : inferred);
  const blocks = usePrevious ? saved?.blocks : ranges[scope];
  const lastThread = messages.findLast((m) => m.thread && m.role === "user");
  const dismissed = useStore(app, (s) => s.dismissed);
  const tab = useStore(app, (s) => s.tab);
  useEffect(() => {
    if (tab === "chat") {
      show(conversation);
      begin("");
      app.set({ tab: "write" });
      area.current?.focus();
    }
  }, [tab]);
  const thinking = p?.status === "streaming" || busy;
  // Use the same ranges for the prompt, local review and visible notes. Only
  // offer edits fully inside a selected range, including disjoint selections.
  const focusSection =
    !blocks || scope === "Document"
      ? undefined
      : scope === "Lesson" || scope === "Unit" || scope === "Section"
        ? model.headings.find((h) => h.pos === blocks[0].from)
        : current;
  const focusHeading = focusSection ? model.headings.indexOf(focusSection) : -1;
  const lesson =
    focusSection && scope !== "Unit" && model.headings.find((h) => h.pos === ranges.Lesson?.[0].from);
  const outcomes = useMemo(
    () => (curriculum && lesson ? outcomesOf(doc, lesson) : []),
    [doc, lesson, curriculum],
  );
  const notes = annoState(editor).annos.filter(
    (a) => !a.withdrawn && blocks?.some((b) => a.from >= b.from && a.to <= b.to),
  );
  const selected = doc.textBetween(from, to, " ");
  useEffect(() => {
    const t = setTimeout(() => {
      if (sync.id === id) update(currentMarkdown());
    }, 300);
    return () => clearTimeout(t);
  }, [doc, id, meta]);
  const localCourse = useMemo(
    () => course([{ id, markdown: snapshot, order: 0, links: [] }]),
    [id, snapshot],
  );
  const { steps } = localCourse;
  const loads = useMemo(() => (curriculum ? workload(localCourse) : []), [localCourse, curriculum]);
  // Follow names from an opening example even when they have no formal definition.
  const index = useMemo(() => {
    const examples = steps[0]?.text.match(/\b[A-Z][a-z]+(?: [A-Z][a-z]+){1,3}\b/g) ?? [];
    const recurring = [...new Set(examples.map((name) => name.toLowerCase()))].filter((name) =>
      steps.slice(1).some((s) => s.text.toLowerCase().includes(name)),
    );
    return buildAtlas(steps, false, recurring);
  }, [steps]);
  const here = focusSection && steps.find((s) => s.heading === focusHeading);
  const resume = useContinuity(id, steps, heading);
  const choices = useStore(app, (s) => s.accepted);
  const recurring = useMemo(() => conventions(choices, messages)[0], [choices, messages]);
  const [returned, finishResume] = useState(false);
  const recent = !returned && resume && (resume.related || resume.last) && resume;
  const disagreements = useMemo(() => conflicts(steps), [steps]);
  const collision = disagreements.find((c) => c.step === here && c.earlier.step !== here);
  const localTerm =
    (scope === "Selection" && findTerm(selected, index.terms)) ||
    here?.defines.keys().next().value ||
    here?.mentions[0] ||
    index.terms.find((t) => index.hits.get(t)?.some((h) => h.step === here));
  const matches = localTerm ? index.hits.get(localTerm) : undefined;
  const elsewhere =
    matches?.find((h) => h.step !== here && h.relation === "Defines") ??
    matches?.find((h) => h.step !== here);
  const concern = collision
    ? {
        step: collision.earlier.step,
        text:
          "Compare “" +
          collision.quote +
          "” with “" +
          collision.earlier.quote +
          "” in “" +
          collision.earlier.step.title +
          "”.",
      }
    : localConcern(steps, here);
  const convention = recurring && !dismissed.includes("desk:" + hash(recurring.rule)) ? recurring : undefined;
  const reminder = !concern && recent && (recent.related || recent.last !== here) ? recent : undefined;
  const suggestion = !concern && !reminder && convention;
  const load = loads.find((row) => row.step === here);
  const dense =
    !concern &&
    !reminder &&
    !suggestion &&
    load &&
    here?.stage === "Teaching" &&
    (load.fresh.length >= 4 || (load.fresh.length >= 2 && load.pending.length >= 7));
  const thought =
    concern?.text ||
    (reminder &&
      (reminder.related
        ? "You revised “" +
          reminder.changed!.title +
          "”. Check whether “" +
          reminder.related.title +
          "” still fits."
        : "You left off in “" + reminder.last!.title + "”.")) ||
    (suggestion && suggestion.rule) ||
    (dense &&
      `I found ${load.fresh.length} new terms here, including “${load.fresh.slice(0, 2).join("” and “")}”. Where could students practice them?`) ||
    (elsewhere
      ? "“" +
        localTerm +
        "” " +
        (elsewhere.relation === "Defines" ? "is defined" : "also appears") +
        " in “" +
        elsewhere.step.title +
        "”."
      : outcomes[0] || focusSection?.intent);
  const thoughtId = "desk:" + hash(suggestion ? suggestion.rule : here?.key + ":" + thought);
  const where =
    lab && focusSection === current && scope !== "Document"
      ? "lab"
      : locationFor(focusSection, scope, curriculum);
  const observing = thought && !dismissed.includes(thoughtId);
  const tip = useTip(
    where,
    curriculum,
    !notes.length &&
      !observing &&
      !input &&
      !busy &&
      !thread.length &&
      !p &&
      view.kind === "conversation" &&
      tab === "write",
    doc,
    heading,
  );
  const choicesHere = starters(where, editor.isEmpty, observing && dense ? "Concept load" : undefined);
  const example = concern
    ? collision
      ? "Contradictions"
      : "path"
    : reminder
      ? undefined
      : suggestion
        ? "Memory"
        : dense
          ? "Concept load"
          : elsewhere
            ? "graph"
            : outcomes.length
              ? "overview"
              : undefined;
  useEffect(() => {
    const overview = () => show({ kind: "overview" });
    const evidence = () => show({ kind: "evidence", key: uid() });
    window.addEventListener("am-evidence", evidence);
    const ask = () => {
      show((current) =>
        current.kind === "graph" || current.kind === "evidence" || current.kind === "investigation"
          ? current
          : conversation,
      );
      choose("");
      hold("");
      area.current?.focus();
    };
    window.addEventListener("am-overview", overview);
    window.addEventListener("am-ask", ask);
    return () => {
      window.removeEventListener("am-evidence", evidence);
      window.removeEventListener("am-overview", overview);
      window.removeEventListener("am-ask", ask);
    };
  }, []);
  const scroll = useChatScroll(!p && view.kind === "conversation" && threadId ? threadId : undefined, latest);
  function visit(step: Step) {
    const h = sections(editor.state.doc)[step.heading];
    if (!h || h.title !== step.title) return toast("That section changed. Search for it again.");
    jumpToSection(h.pos);
  }
  function prepare(text: string, scope = "") {
    show(conversation);
    choose(scope);
    hold(preferred);
    type(text);
    area.current?.focus();
  }
  function graph(term = localTerm ?? "") {
    update(currentMarkdown());
    show({ kind: "graph", term, key: uid() });
  }
  function performDesk(action: DeskAction, fromQuestion = false, source?: ToolFocus) {
    if (!fromQuestion)
      queryFlow.set({
        current: {
          kind: "route",
          capability: action,
          shortcut: true,
          label: tools[action].name,
          question: tools[action].question,
        },
      });
    switch (action) {
      case "writing":
      case "readiness":
      case "dependencies":
      case "alignment": {
        const q = fromQuestion ? input.trim() : tools[action].question;
        const sourceHeading =
          source?.heading !== undefined && action !== "writing" ? model.headings[source.heading] : undefined;
        const focus =
          sourceHeading || action === "readiness"
            ? "Section"
            : (fromQuestion && namedScope(q)) ||
              choice ||
              (action === "writing"
                ? fromQuestion
                  ? inferred
                  : preferred
                : ranges.Section
                  ? "Section"
                  : "Document");
        if (!sourceHeading && action !== "readiness" && !ranges[focus]) {
          if (fromQuestion) type(q);
          return toast("Select the intended passage first.");
        }
        const index =
          action === "readiness" && lab
            ? model.headings.indexOf(lab)
            : focus === "Document"
              ? model.headings.length
                ? 0
                : -1
              : model.headings.findIndex((h) => h.pos === ranges[focus]?.[0]?.from);
        tried(action);
        return show({
          kind: "investigation",
          key: uid(),
          target: {
            mode: action,
            origin: fromQuestion ? "question" : "shortcut",
            question: q,
            scope: focus,
            blocks: sourceHeading
              ? [{ from: sourceHeading.pos, to: sourceHeading.end }]
              : (ranges[focus] ?? []),
            heading: sourceHeading ? model.headings.indexOf(sourceHeading) : index < 0 ? heading : index,
          },
        });
      }
      case "evidence":
        return show({ kind: "evidence", key: uid() });
      case "graph":
        return graph(source?.term);
      case "overview":
      case "path":
      case "coverage":
      case "impact":
        return show({ kind: action, heading: source?.heading });
      case "private":
        openPrivate(true);
        return show({ kind: "private" });
      case "combine":
        return show({ kind: "combine", unit: "paragraphs", ask: "Combine these paragraphs." });
      case "review":
      case "revise":
      case "draft":
        if (!fromQuestion && input.trim()) return toast("Finish or clear the current request first.");
        tried(action);
        includeWeb(false);
        if (action === "review")
          return prepare(
            "Read this manuscript as a critical reader. Suggest up to three improvements. For each, name the section, quote the exact passage, explain the problem and its effect on the reader, and recommend one change.",
            "Document",
          );
        if (action === "draft") return prepare("Draft a paragraph introducing ");
        return prepare(
          "Revise this passage for clarity. Preserve my voice and meaning.",
          choice || preferred,
        );
      default:
        return show({ kind: action });
    }
  }
  const handleTool = useEffectEvent((event: Event) => {
    const { action, focus } = (event as CustomEvent<DeskLaunch>).detail;
    performDesk(action, false, focus);
  });
  useEffect(() => {
    const launch = (event: Event) => handleTool(event);
    window.addEventListener("am-desk-tool", launch);
    return () => window.removeEventListener("am-desk-tool", launch);
  }, []);
  const intent = following ? "revise" : request.kind === "overview" && !curriculum ? "ask" : request.kind;
  const trust = useStore(access, (s) => s.trust);
  const settings = useStore(app, (s) => s.settings);
  const checking = view.kind === "investigation" || view.kind === "graph" || view.kind === "evidence";
  const topic =
    !p && checking
      ? followTopic(input, view.kind === "investigation" ? view.target.mode : view.kind)
      : undefined;
  const about = !p && view.kind === "graph" && input.trim().match(/^(?:what|how) about (.+?)[?.!]*$/i);
  const another =
    about && index.terms.find((t) => t === about[1].toLowerCase() || t + "s" === about[1].toLowerCase());
  const local =
    !!topic ||
    !!another ||
    !!match ||
    !!task ||
    ["graph", "overview", "evidence", "combine"].includes(intent);
  const validReply =
    latest?.role === "assistant" && !latest.streaming && !latest.error && !!latest.content && !latest.applied;
  const targetTitle = usePrevious
    ? saved?.title
    : scope === "Document"
      ? meta.title
      : model.headings.find((h) => h.pos === blocks?.[0]?.from)?.title || current?.title || meta.title;
  function applied(ask: string, label: string) {
    const next = threadId || uid();
    return (proposal: Proposal) => {
      const edits = proposal.replace ? wordingChoices(proposal.original ?? "", proposal.text) : [];
      const changes = proposal.versions?.slice(1, (proposal.at ?? 0) + 1).map((v) => v.ask) ?? [];
      app.set((s) => ({
        accepted: [...s.accepted, ...edits].slice(-300),
        chat: [
          ...s.chat,
          {
            id: uid(),
            thread: next,
            role: "user",
            content: [ask, ...changes].join("\n"),
          },
          {
            id: uid(),
            thread: next,
            role: "assistant",
            applied: true,
            at: Date.now(),
            content: (proposal.replace ? "Applied revision" : "Inserted draft") + " · " + label,
          },
        ],
      }));
      begin(next);
      editor.view.focus();
      toast("Applied. Undo with ⌘Z or Ctrl+Z.");
    };
  }
  function merge(items: Target[]) {
    if (view.kind !== "combine" || sync.id !== id || editor.state.doc !== doc || thinking) return;
    if (needsConfirmation(settings, "writer", undefined, trust)) return reviewAccess();
    const selected = combineRanges(items);
    if (!selected.length) return;
    if (selected.map((b) => selectionMarkdown(editor, b.from, b.to)).join("\n\n").length > 120000)
      return toast("Choose fewer passages.");
    const label = "Combine " + view.unit + " · " + items.map((i) => i.title.slice(0, 50)).join(" + ");
    const directive =
      view.unit === "paragraphs"
        ? "Return one paragraph."
        : "Return a single section with the heading level and attributes of the first. Preserve learning outcomes.";
    show(conversation);
    void propose(
      view.ask +
        "\nCombine only the selected " +
        view.unit +
        ". " +
        directive +
        " Keep distinct information once.",
      label,
      { replace: true, blocks: selected, onApplied: applied(view.ask, label) },
    );
  }
  const unconfirmed = (p || !local) && needsConfirmation(settings, "writer", p?.backend, trust);
  const tool = task === "preflight" ? "Preflight" : task || match;
  const destination =
    topic && checking
      ? view.kind === "investigation"
        ? view.target.mode
        : view.kind
      : another
        ? "graph"
        : (tool ??
          (intent === "graph" || intent === "overview" || intent === "combine" || intent === "evidence"
            ? intent
            : undefined));
  const route = p
    ? "Refine revision"
    : topic
      ? "Local follow-up"
      : another
        ? tools.graph.name
        : tool
          ? tools[tool].name
          : {
              graph: tools.graph.name,
              evidence: tools.evidence.name,
              overview: tools.overview.name,
              combine: tools.combine.name,
              follow: "Revision preview",
              revise: "Revision preview",
              draft: "Draft",
              ask: "Conversation",
            }[intent];
  function backToConversation() {
    queryFlow.set({ current: undefined });
    show(conversation);
  }
  function submit() {
    const text = input.trim();
    if (!text || thinking || sync.id !== id) return;
    if (unconfirmed) return reviewAccess();
    if (p) {
      if (p.status === "done") {
        p.refine?.(text);
        type("");
      }
      return;
    }
    if (local)
      queryFlow.set({ current: { kind: "route", capability: destination, label: route, question: text } });
    if (checking && (topic || another)) {
      includeWeb(false);
      type("");
      choose("");
      if (topic) show({ ...view, follow: { topic, question: text, key: uid() } });
      else if (another) graph(another);
      return;
    }
    if (intent !== "ask" || task || match) includeWeb(false);
    if (tool) {
      type("");
      choose("");
      if (
        match &&
        ["review", "revise", "draft", "writing", "readiness", "alignment", "dependencies"].includes(match)
      )
        performDesk(match as DeskAction, true);
      else runTool(tool, plan ? text : undefined);
      return;
    }
    if (request.kind === "combine") {
      type("");
      choose("");
      show({ kind: "combine", unit: request.unit, ask: text });
      return;
    }
    if (following && !validReply) return toast("Ask for a suggestion first, or describe the change.");

    if (intent === "graph") {
      const fresh = currentMarkdown();
      const terms =
        fresh === snapshot
          ? index.terms
          : buildAtlas(course([{ id, markdown: fresh, order: 0, links: [] }]).steps).terms;
      const term = findTerm(text, terms) ?? findTerm(selected, terms);
      graph(term ?? "");
      if (!term) toast("Choose a term from this manuscript to explore.");
      type("");
      return;
    }
    if (intent === "evidence") {
      show({ kind: "evidence", key: uid() });
      type("");
      return;
    }
    if (intent === "overview" && curriculum) {
      show({ kind: "overview" });
      type("");
      return;
    }
    if (!blocks?.length) return toast("Choose the passage again.");
    const markdown = blocks.map((b) => selectionMarkdown(editor, b.from, b.to)).join("\n\n");
    if (markdown.length > 120000) return toast("Choose a shorter passage for this request.");
    show(conversation);
    if (intent === "revise" || intent === "draft") {
      const replace = intent === "revise";
      if (replace && !markdown.trim()) return toast("Select some text to revise.");
      const targetScope = usePrevious ? saved!.scope : scope;
      const range =
        targetScope === "Selection" &&
        blocks.length === 1 &&
        (!usePrevious
          ? blocks[0].from === from && blocks[0].to === to
          : !!doc.resolve(blocks[0].from).parent.inlineContent);
      const label = targetScope + " · " + targetTitle;
      const instruction = validReply
        ? (following
            ? "Revise the supplied passage in line with the requested suggestion. Preserve unrelated content. " +
              text
            : text) +
          "\n\nPrevious editorial reply for context only, use it if relevant to this request:\n" +
          latest.content.slice(0, 6000)
        : text;
      void propose(instruction, label, {
        replace,
        onApplied: applied(text, label),
        ...(range ? { range: blocks[0] } : { blocks }),
        ...(!replace ? { insertAt: to } : {}),
      });
    } else {
      const prior = thread
        .filter((m, i) => !m.error && !m.streaming && !(m.role === "user" && thread[i + 1]?.error))
        .slice(-6);
      const next = threadId || uid();
      begin(next);
      void send(text, markdown, web, "", true, prior, next, {
        scope,
        title: targetTitle ?? meta.title,
        blocks: blocks.map(({ from, to }) => ({ from, to })),
        stamp: stamp(doc, blocks),
      });
    }
    type("");
    choose("");
    includeWeb(false);
  }
  const [live, setLive] = useState(() => localStorage.getItem("am-live-flow") === "on");
  const reviewing = useStore(reviewProgress, (s) => !!s.manual || s.phase === "error");
  const curious = [
    reminder && {
      text: reminder.related
        ? "You revised “" + reminder.changed!.title + "”. It may no longer fit."
        : "You were in “" + reminder.last!.title + "”.",
      label: reminder.related ? "Check “" + reminder.related.title + "”" : "Return to where you left off",
      go: () => {
        finishResume(true);
        visit((reminder.related ?? reminder.last)!);
      },
    },
    elsewhere && {
      text: "It also appears in “" + elsewhere.step.title + "”.",
      label: "Follow “" + localTerm + "”",
      go: () => graph(),
    },
    lastThread?.thread && {
      text: lastThread.content.slice(0, 65),
      label: "Resume the last conversation",
      go: () => begin(lastThread.thread!),
    },
  ].filter((c) => !!c);
  const title = focusSection?.title || meta.title || "Untitled";
  const citations = useCitations(id, doc, meta);
  const location = focusSection && citations.locations.find((h) => h.pos === focusSection.pos);
  return (
    <CitationContext.Provider value={citations}>
      <header className="companion-head">
        <Icon name="nib" size={19} /> Amanuensis
        <span className="grow" />
        <button
          className="icon-btn flow-toggle"
          aria-label="Live flow"
          title="Live flow · see how answers are built"
          aria-pressed={live}
          onClick={() => {
            setLive(!live);
            localStorage.setItem("am-live-flow", live ? "off" : "on");
          }}
        >
          <Icon name="flow" size={18} />
        </button>
        <button
          className={"icon-btn desk-activity" + (running ? " running" : "")}
          aria-label="Behind the scenes"
          title="Behind the scenes · model activity (⌘⌥B)"
          onClick={() => app.set({ tab: "scenes" })}
        >
          <Icon name="pulse" size={18} />
        </button>
        {messages.length > 0 && !p && (
          <button className="icon-btn" title="Conversation history" onClick={() => show({ kind: "history" })}>
            <Icon name="chat" size={18} />
          </button>
        )}
      </header>
      <div
        className="desk-input"
        hidden={
          ((view.kind === "private" || view.kind === "combine" || view.kind === "review") && !p) ||
          (!!p && p.status !== "streaming" && !p.refine)
        }
      >
        <div className="desk-compose">
          <textarea
            id="workspace-ask"
            aria-label="Ask Amanuensis"
            placeholder={p ? "Refine this proposal…" : "How can I help?"}
            ref={area}
            value={input}
            rows={2}
            onChange={(e) => {
              if (!input) hold(preferred);
              type(e.target.value);
              if (!e.target.value) {
                includeWeb(false);
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                submit();
              }
            }}
          />
          <div className="row">
            {!p && !local && (
              <select aria-label="Passage to include" value={scope} onChange={(e) => choose(e.target.value)}>
                {usePrevious && blocks && <option value={scope}>Previous passage</option>}
                {!blocks && (
                  <option value={scope} disabled>
                    {scope} unavailable
                  </option>
                )}
                {options.map((k) => (
                  <option key={k} value={k}>
                    {k === "Document"
                      ? "Whole manuscript"
                      : k === "Selection"
                        ? k
                        : "This " + k.toLowerCase()}
                  </option>
                ))}
              </select>
            )}
            {!p && !local && !nextLayout && <ReviewNow scope={scope} ranges={blocks} />}
            <span className="grow" />
            {thinking ? (
              <button className="btn btn-small" onClick={p ? closeProposal : stop}>
                Stop
              </button>
            ) : (
              <button
                className="desk-send"
                aria-label="Send request"
                onClick={submit}
                disabled={
                  !input.trim() ||
                  (p ? !p.refine || p.status === "error" : !local && (!blocks || (following && !validReply)))
                }
              >
                ↑
              </button>
            )}
          </div>
        </div>
        {!p && !local && (!blocks || input.trim()) && (
          <small className="scope-title">
            {following && !validReply
              ? "Ask for a suggestion first, or describe the change."
              : !blocks
                ? usePrevious
                  ? wholeReply
                    ? "Choose Work through suggestions or select a specific passage above."
                    : "Earlier passage unavailable or changed. Choose a target above."
                  : "Select the intended passage to continue."
                : usePrevious
                  ? saved?.scope + " · " + saved?.title
                  : scope === "Document"
                    ? meta.title
                    : scope === "Selection"
                      ? selected.slice(0, 72)
                      : model.headings.find((h) => h.pos === blocks[0].from)?.title || title}
          </small>
        )}
        {!p && !local && <ChatSourceChip />}
        {input.trim() && !thinking && unconfirmed && (
          <div className="desk-permission" role="status">
            <strong>Nothing sent.</strong> Confirm that you control {unconfirmed.model} in this tab before
            sending.
            <button type="button" className="btn btn-small" onClick={reviewAccess}>
              Review model access
            </button>
          </div>
        )}
        <div className="desk-prompt-meta">
          <small>
            {p
              ? "Refine the proposed wording"
              : topic || another
                ? "Follow up locally"
                : match
                  ? "Open locally · " + tools[match].name
                  : task
                    ? plan
                      ? "Prepare a coordinated revision plan locally"
                      : "Open locally · " + task
                    : intent === "combine"
                      ? "Choose passages locally"
                      : local
                        ? "Search this document locally"
                        : intent === "revise"
                          ? "Preview replacement"
                          : intent === "draft"
                            ? "Preview insertion at cursor"
                            : web
                              ? "Ask with web research"
                              : "Ask about the text"}{" "}
            {input.trim() && !local && !unconfirmed && !thinking ? "· Press Enter or ↑ to send" : "· ⌘K"}
          </small>
          <details>
            <summary>What’s included?</summary>
            <p>
              Review now asks the local Watcher to read the chosen passage with preceding text and document
              context. Questions include the chosen passage, relevant library excerpts and up to three
              previous exchanges in this conversation. Revisions and drafts include nearby text and up to
              6,000 characters from the last reply. Both include the document description and outline. Graphs
              and course navigation run locally.
            </p>
            {!p && !local && intent === "ask" && (
              <label>
                <input type="checkbox" checked={web} onChange={(e) => includeWeb(e.target.checked)} /> Request
                web research with this question
              </label>
            )}
            <p>Writer · {backendLabel("writer")}</p>
          </details>
        </div>
      </div>
      {(!nextLayout || (reviewing && (view.kind !== "conversation" || !!thread.length || !!p))) && progress}
      {live && (
        <Suspense fallback={<small>Opening live flow…</small>}>
          <LiveFlow
            title={title}
            choices={choicesHere}
            curriculum={curriculum}
            preview={
              input.trim()
                ? {
                    question: input.trim(),
                    scope,
                    capability: p ? undefined : destination,
                    route,
                    access: unconfirmed ? "Permission needed" : local && !p ? "Open tool" : "Model request",
                  }
                : undefined
            }
          />
        </Suspense>
      )}
      <div className="desk-log" {...scroll.log}>
        {privateOpened && (
          <div hidden={!!p || view.kind !== "private"}>
            <button className="desk-back" onClick={backToConversation}>
              ‹ Back to conversation
            </button>
            <Suspense fallback={<Spinner />}>
              <ToolIntro id="private" />
              <Private id={id} expanded />
            </Suspense>
          </div>
        )}
        {view.kind === "investigation" && (
          <div hidden={!!p}>
            <button className="desk-back" onClick={backToConversation}>
              ‹ Back to conversation
            </button>
            <Suspense fallback={<Spinner />}>
              <Investigation
                key={view.key}
                editor={editor}
                id={id}
                target={view.target}
                follow={view.follow}
                applied={applied}
              />
            </Suspense>
          </div>
        )}
        {review && (
          <div hidden={!!p}>
            <button className="desk-back" onClick={backToConversation}>
              ‹ Back to conversation
            </button>
            <ReviewSteps
              key={review.id}
              reply={review}
              send={send}
              stop={stop}
              editor={editor}
              headings={model.headings}
              ranges={ranges}
              applied={applied}
            />
          </div>
        )}
        {p ? (
          <Revision p={p} />
        ) : view.kind === "private" ||
          view.kind === "review" ||
          view.kind === "investigation" ? null : view.kind !== "conversation" ? (
          <>
            <button className="desk-back" onClick={backToConversation}>
              ‹ Back to conversation
            </button>
            {view.kind !== "history" && <ToolIntro id={view.kind} />}
            {view.kind === "findings" ? (
              <Suspense fallback={<Spinner />}>
                <Findings id={id} editor={editor} prepare={prepare} />
              </Suspense>
            ) : view.kind === "combine" ? (
              <>
                <select
                  aria-label="Passages to combine"
                  value={view.unit}
                  onChange={(e) =>
                    show({
                      kind: "combine",
                      unit: e.target.value,
                      ask: "Combine these " + e.target.value + ".",
                    })
                  }
                >
                  <option value="paragraphs">Paragraphs</option>
                  <option value="sections">Sections</option>
                  {curriculum && <option value="lessons">Lessons</option>}
                </select>
                <DeskCombine key={view.unit} unit={view.unit} items={mergeItems} submit={merge} />
              </>
            ) : view.kind === "overview" ||
              view.kind === "coverage" ||
              view.kind === "impact" ||
              view.kind === "path" ? (
              <Suspense fallback={<Spinner />}>
                <Paths
                  key={view.kind}
                  id={id}
                  kind={view.kind}
                  heading={view.heading ?? heading}
                  doc={doc}
                  visit={visit}
                />
              </Suspense>
            ) : view.kind === "history" ? (
              <>
                <h2>Conversation history</h2>
                <History
                  messages={messages}
                  resume={(id) => {
                    begin(id);
                    show(conversation);
                  }}
                />
              </>
            ) : view.kind === "evidence" ? (
              <Suspense fallback={<Spinner />}>
                <Evidence
                  key={view.key}
                  follow={view.follow}
                  editor={editor}
                  from={blocks?.[0]?.from ?? from}
                  to={blocks?.at(-1)?.to ?? to}
                />
              </Suspense>
            ) : (
              view.kind === "graph" && (
                <>
                  <h2>Connections</h2>
                  <Suspense fallback={<Spinner />}>
                    <Graph
                      key={view.key}
                      follow={view.follow}
                      initial={view.term}
                      onQuery={(term) => show({ ...view, term })}
                      index={index}
                      visit={visit}
                    />
                  </Suspense>
                </>
              )
            )}
          </>
        ) : thread.length > 0 ? (
          <>
            {thread.map((m, i) => (
              <div key={m.id}>
                <Turn m={m} />
                {!busy &&
                  m.role === "assistant" &&
                  !m.applied &&
                  !m.error &&
                  m.content &&
                  thread[i - 1]?.target?.scope === "Document" && (
                    <div className="desk-reply-actions">
                      <button
                        className="btn btn-small"
                        onClick={() => show({ kind: "review", replyId: m.id })}
                      >
                        Work through suggestions
                      </button>
                    </div>
                  )}
              </div>
            ))}
            {!busy && (
              <div className="desk-reply-actions">
                {validReply && previous?.target && !wholeReply && (
                  <button className="desk-back" onClick={() => prepare("Apply that suggestion.")}>
                    Preview a revision
                  </button>
                )}
                <button
                  className="desk-back"
                  onClick={() => {
                    queryFlow.set({ current: undefined });
                    begin("");
                    choose("");
                  }}
                >
                  New conversation
                </button>
              </div>
            )}
          </>
        ) : nextLayout ? (
          <>
            <NextStep
              editor={editor}
              headings={model.headings}
              heading={focusHeading}
              title={title}
              location={location}
              scope={blocks && ranges[scope] ? scope : preferred}
              ranges={blocks ?? ranges[preferred]}
              selected={scope === "Selection"}
              notes={notes}
              concern={concern && { text: concern.text, go: () => visit(concern.step) }}
              choices={choicesHere}
              curious={curious}
              prepare={prepare}
              runTool={(k) => runTool(k, undefined, focusHeading >= 0 ? { heading: focusHeading } : undefined)}
            />
            <button className="desk-back sidebar-switch" onClick={switchSidebar}>
              Prototype · switch to the old sidebar
            </button>
          </>
        ) : (
          <>
            {notes.length > 0 && <PassageNotes notes={notes} scope={scope} />}
            <small className="passage-location">
              {scope === "Document"
                ? "Whole manuscript"
                : scope === "Lesson"
                  ? "In this lesson"
                  : scope === "Unit"
                    ? "In this unit"
                    : "In this passage"}
              {location && (
                <button
                  type="button"
                  className="heading-cite"
                  data-section-tone={location.tone}
                  aria-label={"Go to " + location.label + " — " + title}
                  title={"Show “" + title + "” in Write"}
                  onClick={() => jumpToSection(location.pos)}
                >
                  <span>{location.label}</span>
                </button>
              )}
            </small>
            <h2>{title}</h2>
            {observing ? (
              <section className="desk-thought">
                <small>
                  {concern ? (
                    "Worth checking"
                  ) : reminder ? (
                    <>
                      Last visit · <Ago at={reminder.at} />
                    </>
                  ) : suggestion ? (
                    "A pattern in your edits"
                  ) : dense ? (
                    "Concept load"
                  ) : elsewhere ? (
                    "A connection"
                  ) : outcomes.length ? (
                    "Learning outcome"
                  ) : (
                    "Purpose"
                  )}
                </small>
                <p>
                  <Cited text={thought} />
                </p>
                <div className="row">
                  {concern ? (
                    <button onClick={() => visit(concern.step)}>Read the other passage →</button>
                  ) : reminder ? (
                    <button
                      onClick={() => {
                        finishResume(true);
                        visit((reminder.related ?? reminder.last)!);
                      }}
                    >
                      {reminder.related ? "Check passage" : "Return to passage"} →
                    </button>
                  ) : suggestion ? (
                    <button
                      onClick={() => {
                        trace("Memory", heading, undefined, undefined, undefined, suggestion.rule);
                        app.set({ dismissed: [...dismissed, thoughtId] });
                      }}
                    >
                      Review convention →
                    </button>
                  ) : dense ? (
                    <>
                      <button onClick={() => runTool("Concept load")}>Explore concept load →</button>
                    </>
                  ) : elsewhere ? (
                    <button onClick={() => graph()}>Follow this term →</button>
                  ) : (
                    outcomes.length > 0 && (
                      <button
                        onClick={() =>
                          prepare(
                            "Where does this lesson give students a chance to demonstrate the learning outcome? Cite specific passages.",
                            "Lesson",
                          )
                        }
                      >
                        Check this lesson
                      </button>
                    )
                  )}
                  {example && <button onClick={() => watch(example)}>Show me an example</button>}
                  <button
                    onClick={() =>
                      reminder
                        ? finishResume(true)
                        : app.set({
                            dismissed: [...dismissed, thoughtId].slice(-300),
                          })
                    }
                  >
                    Dismiss
                  </button>
                </div>
              </section>
            ) : tip ? (
              <section className="desk-thought">
                <small>Try {tools[tip].name}</small>
                <p>{tools[tip].question}</p>
                <div className="row">
                  <button onClick={() => runTool(tip)}>Open tool</button>
                  <button onClick={() => watch(tip)}>Show me an example</button>
                  <button onClick={() => skipTip(tip)}>Dismiss</button>
                </div>
              </section>
            ) : null}
            <div className="desk-starters" role="group" aria-label="Contextual suggestions">
              {choicesHere.map((key) => (
                <button
                  key={key}
                  data-starter={key}
                  title={tools[key].name}
                  onClick={() =>
                    runTool(key, undefined, focusHeading >= 0 ? { heading: focusHeading } : undefined)
                  }
                >
                  {key === "revise"
                    ? "Revise " + scope.toLowerCase()
                    : key === "review" || key === "draft" || key === "outline"
                      ? tools[key].name
                      : tools[key].question}
                </button>
              ))}
            </div>
            {lastThread?.thread && (
              <button
                className="desk-back desk-resume"
                onClick={() => {
                  begin(lastThread.thread!);
                  const target = savedPassage(doc, lastThread);
                  if (target && target.scope !== "Document")
                    editor
                      .chain()
                      .focus()
                      .setTextSelection(Math.min(doc.content.size, target.blocks[0].from + 1))
                      .scrollIntoView()
                      .run();
                }}
              >
                Resume · {lastThread.content.slice(0, 65)}
              </button>
            )}
            {localStorage.getItem("am-sidebar") && (
              <button className="desk-back sidebar-switch" onClick={switchSidebar}>
                Prototype · switch to the new sidebar
              </button>
            )}
          </>
        )}
      </div>
      {scroll.button}
    </CitationContext.Provider>
  );
}

function History({ messages, resume }: { messages: ChatMessage[]; resume: (id: string) => void }) {
  const groups = new Map<string, ChatMessage[]>();
  for (const message of messages) {
    const key = message.thread ?? "";
    const list = groups.get(key) ?? [];
    list.push(message);
    groups.set(key, list);
  }
  return [...groups].reverse().map(([id, turns]) => (
    <details key={id}>
      <summary>{id ? turns[0].content.slice(0, 100) : "Earlier messages"}</summary>
      {id && (
        <button className="btn btn-small" onClick={() => resume(id)}>
          Continue conversation
        </button>
      )}
      {turns.map((m) => (
        <Turn key={m.id} m={m} />
      ))}
    </details>
  ));
}
