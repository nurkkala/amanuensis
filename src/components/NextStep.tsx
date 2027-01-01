import { useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import { backendIdFor, type Role } from "../../shared/schemas";
import { localCandidate } from "../../shared/privacy";
import { counted } from "../../shared/counts";
import { annoState, type Annotation } from "../editor/annotations";
import { watcher } from "../lib/amanuensis";
import { app, backendLabel } from "../lib/app";
import { tools, type CapabilityId } from "../lib/capabilities";
import { reviewBlocked, reviewProgress } from "../lib/editorial";
import { laterKey, nextPlace, nextStep } from "../lib/nextStep";
import { access, reviewAccess } from "../lib/privacy";
import { jumpToSection } from "../lib/outline";
import { createStore, useStore } from "../lib/store";
import type { Range } from "../lib/workspace";
import { commands } from "./DeskCommands";
import { PassageNotes } from "./PassageNotes";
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
  location,
  scope,
  ranges,
  selected,
  notes,
  concern,
  choices,
  curious,
  prepare,
  runTool,
}: {
  editor: Editor;
  headings: { title: string; pos: number }[];
  heading: number;
  title: string;
  location?: { label: string; tone?: string | number; pos: number };
  scope: string;
  ranges: Range[];
  selected: boolean;
  notes: Annotation[];
  concern?: { text: string; go: () => void };
  choices: CapabilityId[];
  /** True but optional observations, kept out of the way under More. */
  curious: { text: string; label: string; go: () => void }[];
  prepare: (text: string, scope?: string) => void;
  runTool: (id: CapabilityId) => void;
}) {
  const { doc } = editor.state;
  const annos = annoState(editor).annos;
  const typing = useTyping(editor);
  const progress = useStore(reviewProgress, (s) => s);
  useStore(app, (s) => s.settings);
  useStore(access, (s) => s.trust);
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const [menu, open] = useState<"check" | "more">();
  useEffect(() => open(undefined), [title]);
  const reading =
    !!progress.manual &&
    (progress.phase === "reading" || progress.phase === "waiting");
  const passage = selected ? "selection" : title;

  const first = ranges[0]?.from;
  const last = ranges.at(-1)?.to;
  // The queue hashes every paragraph, so wait until the author pauses.
  const { read, unread, place } = useMemo(() => {
    if (typing) return { read: 0, unread: 0, place: undefined };
    const within = (r: Range) =>
      ranges.some((x) => r.from < x.to && r.to > x.from);
    const all = watcher.queue.unreviewed();
    const total = watcher.queue.reviewable().filter(within).length;
    const unread = all.filter(within).length;
    const open = annos.filter((a) => !a.withdrawn);
    return {
      read: total - unread,
      unread,
      place: nextPlace(headings, doc.content.size, heading, open, all, later),
    };
    // Progress changes what counts as reviewed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    typing,
    doc,
    annos,
    headings,
    heading,
    later,
    scope,
    progress.done,
    progress.phase,
    first,
    last,
  ]);

  const step = nextStep({
    typing,
    empty: editor.isEmpty,
    reading,
    selected,
    concern: !!concern,
    notes: notes.length,
    paragraphs: read + unread,
    unreviewed: unread,
    later,
    passage,
    elsewhere: place,
  });
  const skip = () =>
    setLater((s) => {
      const keys = [...s, laterKey(step.kind, passage)];
      // Setting aside a suggested place sets aside whatever was waiting there.
      if (step.kind === "elsewhere")
        keys.push(
          laterKey("notes", step.place.title),
          laterKey("review", step.place.title),
        );
      return new Set(keys);
    });
  const here = scope === "Document" ? "manuscript" : scope.toLowerCase();
  const the =
    (scope === "Selection" ? "the " : scope === "Document" ? "the " : "this ") +
    here;
  const review = () => watcher.queue.now(scope, ranges);
  const blocked = reviewBlocked();
  const reviewEffect =
    (blocked ? "" : runs("watcher") + " · ") + "adds notes, changes nothing";
  const revise = () =>
    prepare(
      "Revise this passage for clarity. Preserve my voice and meaning.",
      scope,
    );

  let why = "",
    action: [string, () => void] | undefined,
    effect = "";
  switch (step.kind) {
    case "writing":
      why = "You’re writing. Suggestions can wait.";
      break;
    case "start":
      why = "This document is empty. Say what it’s about to get an outline.";
      action = [
        "Draft an outline…",
        () => prepare("Draft an outline for a document about ", "Document"),
      ];
      effect = runs("writer") + " · you see it before anything is added";
      break;
    case "reading":
      why = `Reading ${the}, paragraph ${Math.min(progress.done + 1, progress.total)} of ${progress.total}.`;
      effect = "You can keep working. Editing the text stops the review.";
      break;
    case "selection":
      why = "You selected some text.";
      action = ["Revise the selection…", revise];
      effect = runs("writer") + " · you compare the wording before it changes";
      break;
    case "concern":
      why = concern!.text;
      action = ["Read the other passage", concern!.go];
      effect = "No AI · changes nothing";
      break;
    case "notes":
      why = `${counted(step.count, "note")} on ${the} ${step.count === 1 ? "needs" : "need"} your decision.`;
      break;
    case "review":
      why = step.partly
        ? `Part of ${the} is new or changed since its last review.`
        : `${the[0].toUpperCase() + the.slice(1)} hasn’t been reviewed.`;
      // Say when the first click only asks for permission.
      if (blocked) {
        action = [
          blocked.startsWith("Confirm")
            ? "Allow the local model…"
            : "Choose a local model…",
          reviewAccess,
        ];
        effect = "Needed before the first review. Nothing is read yet.";
      } else {
        action = ["Review " + the, review];
        effect = reviewEffect;
      }
      break;
    case "elsewhere":
      why =
        (unread ? "" : "Nothing needs you here. ") +
        (step.place.notes
          ? `“${step.place.title}” has ${counted(step.place.notes, "note")}.`
          : `“${step.place.title}” hasn’t been reviewed.`);
      action = ["Go to that section", () => jumpToSection(step.place.pos)];
      effect = "Moves the cursor · changes nothing";
      break;
    case "clear":
      why = unread
        ? "You’ve set this aside. Keep writing."
        : "Nothing needs you here. Keep writing.";
  }

  const questions = choices.filter(
    (k) => !["revise", "review", "draft", "outline"].includes(k),
  );
  const item = (key: string, label: string, note: string, go: () => void) => (
    <button
      key={key}
      onClick={() => {
        open(undefined);
        go();
      }}
    >
      {label}
      <small>{note}</small>
    </button>
  );
  const state =
    !read && !unread
      ? ""
      : !unread
        ? "Read by AI"
        : read
          ? "Partly read by AI"
          : "Not read by AI yet";
  const openNotes = annos.filter((a) => !a.withdrawn).length;
  return (
    <div className="next-step" data-step={step.kind}>
      <section className="next-card" aria-label="Next step">
        <small className="next-label">
          {action || step.kind === "notes" ? "Next" : "Now"}
          {location && (
            <button
              type="button"
              className="heading-cite"
              data-section-tone={location.tone}
              aria-label={"Go to " + location.label + " — " + title}
              onClick={() => jumpToSection(location.pos)}
            >
              <span>{location.label}</span>
            </button>
          )}
        </small>
        <h2>{title}</h2>
        <p role="status">{why && why[0].toUpperCase() + why.slice(1)}</p>
        {action && (
          <button className="btn btn-primary next-action" onClick={action[1]}>
            {action[0]}
          </button>
        )}
        {effect && <small className="next-effect">{effect}</small>}
        {step.kind === "notes" && <PassageNotes notes={notes} scope={scope} />}
        {(action || step.kind === "notes") && (
          <button className="desk-back next-later" onClick={skip}>
            Not now
          </button>
        )}
      </section>
      {step.kind !== "writing" && (
        <>
          <div className="next-others" role="group" aria-label="Other actions">
            <span>Or</span>
            {!editor.isEmpty && step.kind !== "selection" && (
              <button onClick={revise}>Revise…</button>
            )}
            {!editor.isEmpty && (
              <button
                aria-expanded={menu === "check"}
                onClick={() => open(menu === "check" ? undefined : "check")}
              >
                Check {menu === "check" ? "▴" : "▾"}
              </button>
            )}
            <button
              aria-expanded={menu === "more"}
              onClick={() => open(menu === "more" ? undefined : "more")}
            >
              More {menu === "more" ? "▴" : "▾"}
            </button>
          </div>
          {menu && (
            <div className="next-menu">
              {menu === "check" && (
                <>
                  {step.kind !== "review" &&
                    item(
                      "review",
                      "Review " + the + (unread ? "" : " again"),
                      reviewEffect,
                      review,
                    )}
                  {questions.map((k) =>
                    item(
                      k,
                      tools[k].question,
                      "Opens " + tools[k].name + " · changes nothing",
                      () => runTool(k),
                    ),
                  )}
                </>
              )}
              {menu === "more" && (
                <>
                  {curious.map((c) => item(c.label, c.label, c.text, c.go))}
                  {item(
                    "draft",
                    "Draft at the cursor…",
                    runs("writer") + " · you see it before it’s added",
                    () => prepare("Draft a paragraph introducing "),
                  )}
                  {item(
                    "outline",
                    "Organize the outline",
                    "Opens the outline · moves only what you drag",
                    () => runTool("outline"),
                  )}
                  {item(
                    "browse",
                    "Browse all tools",
                    "⌘⇧P",
                    () => void commands(),
                  )}
                </>
              )}
            </div>
          )}
          <div className="next-foot">
            {state && <span>{state}</span>}
            <button
              className="desk-back"
              onClick={() =>
                app.set({ tab: "margin", focus: false, preview: false })
              }
            >
              {openNotes ? "All notes (" + openNotes + ")" : "Notes"} ›
            </button>
          </div>
        </>
      )}
    </div>
  );
}
