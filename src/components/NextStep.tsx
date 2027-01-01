import { useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import { backendIdFor, type Role } from "../../shared/schemas";
import { localCandidate } from "../../shared/privacy";
import { counted } from "../../shared/counts";
import { annoState } from "../editor/annotations";
import { applySuggestion, dismiss, watcher } from "../lib/amanuensis";
import { app, backendLabel } from "../lib/app";
import { reviewBlocked, reviewProgress } from "../lib/editorial";
import {
  laterKey,
  nextPlace,
  nextStep,
  problem,
  sectionsChecked,
} from "../lib/nextStep";
import { access, reviewAccess } from "../lib/privacy";
import { jumpToSection } from "../lib/outline";
import { createStore, useStore } from "../lib/store";
import "../styles/next-step.css";

// Prototype: ?sidebar=new and ?sidebar=old choose the layout, and the browser remembers it.
const flag = "am-sidebar";
const asked = new URLSearchParams(window.location.search).get("sidebar");
if (asked === "new" || asked === "old") localStorage.setItem(flag, asked);
export const sidebarLayout = createStore({
  next: localStorage.getItem(flag) === "new",
});
export function switchSidebar() {
  const next = !sidebarLayout.get().next;
  localStorage.setItem(flag, next ? "new" : "old");
  sidebarLayout.set({ next });
}

const quietFor = 4000;
function useTyping(editor: Editor) {
  const [typing, set] = useState(false);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const dom = editor.view.dom;
    const press = (e: KeyboardEvent) => {
      if (
        e.metaKey ||
        e.ctrlKey ||
        (e.key.length > 1 && !["Enter", "Backspace", "Delete"].includes(e.key))
      )
        return;
      set(true);
      clearTimeout(timer);
      timer = setTimeout(() => set(false), quietFor);
    };
    dom.addEventListener("keydown", press);
    return () => {
      clearTimeout(timer);
      dom.removeEventListener("keydown", press);
    };
  }, [editor]);
  return typing;
}

/** Where a request goes, in a few words. */
function runs(role: Role) {
  const s = app.get().settings;
  const b = s?.backends.find((x) => x.id === backendIdFor(s.roles, role));
  if (!b) return "No AI chosen";
  if (b.kind === "demo") return "Demo replies, no AI";
  return localCandidate(b)
    ? "AI on this computer"
    : "Sends this text to " + backendLabel(role);
}

export function NextStep({
  editor,
  headings,
  heading,
  title,
  selected,
  concern,
  prepare,
}: {
  editor: Editor;
  headings: { title: string; pos: number }[];
  heading: number;
  title: string;
  selected: boolean;
  concern?: { text: string; go: () => void };
  prepare: (text: string, scope?: string) => void;
}) {
  const { doc } = editor.state;
  const annos = annoState(editor).annos;
  const typing = useTyping(editor);
  const progress = useStore(reviewProgress, (s) => s);
  useStore(app, (s) => s.settings);
  useStore(access, (s) => s.trust);
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const reading =
    !!progress.manual &&
    (progress.phase === "reading" || progress.phase === "waiting");
  const passage = selected ? "selection" : title;

  // A section here is its own text, up to the next heading of any level.
  const from = headings[heading]?.pos ?? 0;
  const to = headings[heading + 1]?.pos ?? doc.content.size;
  const open = annos.filter((a) => !a.withdrawn && a.suggestion);
  // Interrupt for mistakes only. Smaller ideas stay underlined in the text.
  const live = annos.filter((a) => !a.withdrawn);
  const mistakes = open.filter((a) => problem(a, live));
  const mistake = mistakes.find((a) => a.from < to && a.to > from);
  const ideas = open.filter(
    (a) => a.from < to && a.to > from && a !== mistake,
  ).length;

  // The queue hashes every paragraph, so wait until the author pauses.
  const { paragraphs, unread, place, checked } = useMemo(() => {
    if (typing)
      return { paragraphs: 0, unread: 0, place: undefined, checked: undefined };
    const here = (r: { from: number; to: number }) =>
      r.from < to && r.to > from;
    const left = watcher.queue.unreviewed();
    const all = watcher.queue.reviewable();
    return {
      paragraphs: all.filter(here).length,
      unread: left.filter(here).length,
      place: nextPlace(
        headings,
        doc.content.size,
        heading,
        mistakes,
        left,
        later,
      ),
      checked: sectionsChecked(headings, doc.content.size, all, left, mistakes),
    };
    // Progress changes what counts as checked, and annos decide the mistakes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    typing,
    doc,
    annos,
    headings,
    heading,
    later,
    progress.done,
    progress.phase,
    from,
    to,
  ]);

  const step = nextStep({
    typing,
    empty: editor.isEmpty,
    reading,
    selected,
    concern: !!concern,
    notes: mistake ? 1 : 0,
    paragraphs,
    unreviewed: unread,
    later,
    passage,
    elsewhere: place,
  });
  const blocked = reviewBlocked();
  const allow = () => reviewAccess();
  const check = (pos: number, end: number) =>
    watcher.queue.now("Section", [{ from: pos, to: end }]);
  const next = (pos: number) => {
    jumpToSection(pos);
    const i = headings.findIndex((h) => h.pos === pos);
    if (!headings[i] || (step.kind === "elsewhere" && step.place.notes)) return;
    check(pos, headings[i + 1]?.pos ?? doc.content.size);
  };
  const needsModel =
    blocked &&
    (step.kind === "review" ||
      (step.kind === "elsewhere" && !step.place.notes));

  let why = "",
    action: [string, () => void] | undefined,
    note = "";
  switch (step.kind) {
    case "writing":
      why = "Keep writing.";
      break;
    case "start":
      why = "What is this document about?";
      action = [
        "Start with an outline",
        () => prepare("Draft an outline for a document about ", "Document"),
      ];
      note = "You’ll see it before it’s added.";
      break;
    case "reading":
      why = "Checking this section…";
      note = "You can keep reading. Editing stops the check.";
      break;
    case "selection":
      why = "Reword the text you selected?";
      action = [
        "Suggest new wording",
        () =>
          prepare(
            "Revise this passage for clarity. Preserve my voice and meaning.",
            "Selection",
          ),
      ];
      note = "You’ll compare it before anything changes.";
      break;
    case "concern":
      why = concern!.text;
      action = ["Show me the other passage", concern!.go];
      break;
    case "notes":
      why =
        mistake && problem(mistake, live) === "doubt"
          ? "Is this right?"
          : "This looks like a mistake.";
      break;
    case "review":
      why = step.partly
        ? "You’ve changed this section since it was checked."
        : "This section hasn’t been checked.";
      action = ["Check this section", () => check(from, to)];
      note = runs("watcher") + ". Your text won’t change.";
      break;
    case "elsewhere":
      why =
        unread || !paragraphs ? "" : "The AI has nothing else to raise here.";
      if (why && ideas)
        why += ` ${counted(ideas, "smaller idea")[0].toUpperCase() + counted(ideas, "smaller idea").slice(1)} ${ideas === 1 ? "is" : "are"} underlined in the text.`;
      action = [
        step.place.notes ? "Go to the next problem" : "Check the next section",
        () => next(step.place.pos),
      ];
      note = "“" + step.place.title + "”";
      break;
    case "clear":
      why = unread
        ? "You’ve skipped this section."
        : "Every section has been checked.";
  }
  if (needsModel) {
    action = ["Turn on checking", allow];
    note = blocked.startsWith("Confirm")
      ? "You’ll be asked to allow the AI on this computer."
      : "You’ll be asked to choose an AI on this computer.";
  }
  const skip = () =>
    setLater((s) => {
      const keys = [...s, laterKey(step.kind, passage)];
      if (step.kind === "elsewhere")
        keys.push(
          laterKey("notes", step.place.title),
          laterKey("review", step.place.title),
        );
      return new Set(keys);
    });
  const s = step.kind === "notes" ? mistake?.suggestion : undefined;
  return (
    <section className="next-step" data-step={step.kind} aria-label="Next step">
      {checked && checked.total > 1 && (
        <label className="next-progress">
          {checked.done} of {checked.total} sections checked
          <progress max={checked.total} value={checked.done} />
        </label>
      )}
      <h2>{title}</h2>
      {why && <p role="status">{why}</p>}
      {s && mistake && (
        <div className="next-mistake">
          <p>
            {s.replacement ? (
              <>
                <del>{s.quote}</del> <ins>{s.replacement}</ins>
              </>
            ) : (
              <>“{s.quote}”</>
            )}
          </p>
          <p>{s.explanation}</p>
          <div className="row">
            {s.replacement && (
              <button
                className="btn btn-primary"
                onClick={() => applySuggestion(mistake)}
              >
                Fix it
              </button>
            )}
            <button className="btn" onClick={() => dismiss(mistake)}>
              {s.replacement ? "Leave it" : "Done"}
            </button>
          </div>
        </div>
      )}
      {action && (
        <button className="btn btn-primary next-action" onClick={action[1]}>
          {action[0]}
        </button>
      )}
      {note && <small className="next-effect">{note}</small>}
      {action &&
        ["review", "concern", "elsewhere"].includes(step.kind) &&
        !needsModel && (
          <button className="desk-back next-later" onClick={skip}>
            Skip
          </button>
        )}
    </section>
  );
}
