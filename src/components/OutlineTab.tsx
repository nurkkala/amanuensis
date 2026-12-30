import { capital, counted, inWords, tally } from "../../shared/counts";
import { useEffect, useReducer, useRef, useState } from "react";
import { docLevel, levelName, levels, levelsBelow, partLevels, topLevel, withArticle, type Level } from "../../shared/curriculum";
import { type Author, type OutlineGaps, type PlannedSection, type Restructure } from "../../shared/schemas";
import { app, editorRef } from "../lib/app";
import {
  acceptAddition,
  canShift,
  acceptMove,
  acceptSections,
  closePlan,
  deleteSection,
  draftSection,
  expandSection,
  findGaps,
  deleteRuns,
  jumpToSection,
  moveRuns,
  moveSection,
  outlineStore,
  existingTitles,
  proposeOutline,
  renameSection,
  reviseProposal,
  sections,
  otherWords, applyLevelName,
  setIntent,
  setKind,
  shiftSections,
  suggestOrder,
  type SectionInfo,
} from "../lib/outline";
import { useStore } from "../lib/store";
import { AuthorLine } from "./cards";
import { confirmDialog, Icon, Spinner } from "./common";
import { dropPrefixes, fixNumbers, numberHeadings, prefixed, typedNumbers, wrongNumbers, type TypedNumber } from "../lib/numbering";
import { picked, pickedRuns, pickSection, sectionBlocks, tickBlocks } from "../editor/picks";
import { combineSections } from "../lib/amanuensis";
import { askAmanuensis } from "./EditorPane";

/** Re-render whenever the document or the cursor changes. */
function useEditorTick() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const editor = editorRef.current;
  useEffect(() => {
    if (!editor) return;
    editor.on("update", tick);
    editor.on("selectionUpdate", tick);
    editor.on("transaction", tick);
    return () => {
      editor.off("update", tick);
      editor.off("selectionUpdate", tick);
      editor.off("transaction", tick);
    };
  }, [editor]);
  return editor;
}

export function OutlineTab() {
  const editor = useEditorTick();
  const plan = useStore(outlineStore, (s) => s.plan);
  const purpose = useStore(app, (s) => s.meta.purpose);
  const mode = useStore(app, (s) => s.meta.mode);
  const whole = useStore(app, (s) => s.meta.level);
  const docId = useStore(app, (s) => s.docId);
  const [, redraw] = useReducer((x: number) => x + 1, 0);
  useStore(app, (s) => s.settings?.curriculum); // the levels may be renamed
  const [dragPos, setDragPos] = useState<number | null>(null);
  const [dropPos, setDropPos] = useState<number | "end" | null>(null);
  const [notes, setNotes] = useState(() => localStorage.getItem("am-outline-notes") !== "0");
  const lastTick = useRef<number | null>(null);
  if (!editor) return null;
  const all = sections(editor.state.doc);
  const cursor = editor.state.selection.from;
  const current = [...all].reverse().find((s) => s.pos <= cursor);
  const minLevel = Math.min(...all.map((s) => s.level), 6);
  const curriculum = mode === "curriculum";
  const parts = partLevels({ mode, level: whole });
  const numbers = numberHeadings(editor.state.doc, parts);
  const keepKey = `am-prefixes-${docId}`;
  const prefixes = curriculum && localStorage.getItem(keepKey) !== "1" ? prefixed(editor.state.doc) : [];
  const planned = all.filter((s) => s.words === 0).length;

  // Ticked: everything in the section is picked, in the text or here.
  const { picks } = picked(editor.state);
  const has = new Set(picks);
  const blocksOf = new Map(picks.length ? all.map((s) => [s.pos, sectionBlocks(editor.state.doc, s.pos)] as const) : []);
  const ticked = (s: SectionInfo) => !!blocksOf.get(s.pos)?.every((i) => has.has(i));
  const partly = (s: SectionInfo) => !!blocksOf.get(s.pos)?.some((i) => has.has(i));
  // Without the subsections of a section that is ticked itself.
  let end = -1;
  const chosen = all.filter((s) => s.pos >= end && ticked(s) && (end = s.end));
  const tick = (at: number, range: boolean) => {
    const on = !ticked(all[at]);
    const from = range && lastTick.current !== null ? Math.min(lastTick.current, all.length - 1) : at;
    lastTick.current = at;
    const next = new Set(picks);
    for (const s of all.slice(Math.min(from, at), Math.max(from, at) + 1)) for (const i of sectionBlocks(editor.state.doc, s.pos)) on ? next.add(i) : next.delete(i);
    // A section with only some of its parts still ticked isn't chosen itself: its heading and opening text go too.
    if (!on) for (const s of all) if (s.pos < all[at].pos && s.end > all[at].pos) for (const i of ownBlocks(editor.state.doc, s.pos)) next.delete(i);
    tickBlocks(editor, [...next]);
  };

  const drop = (target: number | "end") => {
    if (dragPos !== null && chosen.some((s) => dragPos >= s.pos && dragPos < s.end)) moveRuns(chosen.map((s) => ({ from: s.pos, to: s.end })), target);
    else if (dragPos !== null) moveSection(dragPos, target);
    setDragPos(null);
    setDropPos(null);
  };

  return (
    <div className="outline" onKeyDown={(e) => e.key === "Escape" && picks.length > 0 && (e.target as HTMLElement).tagName !== "TEXTAREA" && tickBlocks(editor, [])}>
      {all.length === 0 && !plan && <StartOutline initial={purpose} />}

      {all.length > 0 && (
        <div className="outline-head">
          <div className="muted small">
            {capital(counted(all.length, "section"))}
            {planned > 0 && ` · ${inWords(planned)} still to write`}
          </div>
          <div className="row">
            <button className="btn btn-small" onClick={() => void findGaps()} title="Sections this document lacks, given its purpose and kind">
              What's missing?
            </button>
            <button className="btn btn-small" onClick={() => void suggestOrder()} title="A better order for the sections">
              Suggest order
            </button>
            <button className="btn btn-small" onClick={() => void proposeOutline()} title="Propose a complete outline that incorporates what's here">
              Rethink
            </button>
          </div>
          <label className="outline-notes-toggle">
            <input
              type="checkbox"
              checked={notes}
              onChange={(e) => {
                setNotes(e.target.checked);
                localStorage.setItem("am-outline-notes", e.target.checked ? "1" : "0");
              }}
            />
            Show purpose statements
          </label>
        </div>
      )}

      {prefixes.length > 0 ? (
        <Prefixes found={prefixes} keep={() => (localStorage.setItem(keepKey, "1"), redraw())} />
      ) : (
        <>
          {curriculum && otherWords(all).map((o) => <OtherWord key={o.word} {...o} />)}
          <WrongNumbers wrong={wrongNumbers(typedNumbers(editor.state.doc, parts))} parts={parts} />
        </>
      )}

      {plan && <PlanCard />}

      {chosen.length > 0 && <ChosenBar chosen={chosen} all={all} />}

      {all.length > 0 && (
        <ol className="outline-tree" onDragOver={(e) => e.preventDefault()}>
          {all.map((s, i) => (
            <SectionRow
              key={s.pos}
              s={s}
              ticked={ticked(s) ? true : partly(s) ? "partly" : false}
              onTick={(range) => tick(i, range)}
              canOut={canShift(all, s.pos, -1)}
              canIn={canShift(all, s.pos, 1)}
              number={numbers.get(s.pos) ?? ""}
              notes={notes}
              curriculum={curriculum}
              indent={s.level - minLevel}
              current={current?.pos === s.pos}
              dragging={dragPos === s.pos}
              dropBefore={dropPos === s.pos}
              onDragStart={() => setDragPos(s.pos)}
              onDragOver={() => dragPos !== null && setDropPos(s.pos)}
              onDrop={() => drop(s.pos)}
              onDragEnd={() => (setDragPos(null), setDropPos(null))}
            />
          ))}
          <li
            className={`outline-endzone ${dropPos === "end" ? "drop" : ""}`}
            onDragOver={(e) => (e.preventDefault(), dragPos !== null && setDropPos("end"))}
            onDrop={() => drop("end")}
          >
            {dragPos !== null ? "Move to the end" : ""}
          </li>
        </ol>
      )}
      {all.length > 0 && <p className="muted small pad-x">Tick sections to work on several at once; ⇧-click ticks everything between. Drag sections to reorder them; their text moves with them. ‹ and › change their level.{notes && " Click a note to say what a section is for: it stays hidden from readers."}</p>}
    </div>
  );
}

/** The blocks of a section before its first subsection. */
function ownBlocks(doc: Parameters<typeof sectionBlocks>[0], pos: number): number[] {
  const blocks = sectionBlocks(doc, pos);
  const next = blocks.findIndex((i, n) => n > 0 && doc.child(i).type.name === "heading");
  return next < 0 ? blocks : blocks.slice(0, next);
}

/** What can be done with the ticked sections. */
function ChosenBar({ chosen, all }: { chosen: SectionInfo[]; all: SectionInfo[] }) {
  const editor = editorRef.current!;
  const n = chosen.length;
  const what = n === 1 ? `“${chosen[0].title}”` : counted(n, "section");
  return (
    <div className="outline-chosen" role="toolbar" aria-label="Selected sections">
      <span className="grow">{capital(inWords(n))} selected</span>
      {([-1, 1] as const).map((dir) => (
        <button key={dir} className="icon-btn subtle" title={dir < 0 ? "Out one level, with their subsections" : "In one level: make them part of the section before"} aria-label={dir < 0 ? "Out one level" : "In one level"} disabled={!chosen.some((s) => canShift(all, s.pos, dir))} onClick={() => shiftSections(chosen.map((s) => s.pos), dir)}>
          {dir < 0 ? "‹" : "›"}
        </button>
      ))}
      <button className="btn btn-small" onClick={() => void askAmanuensis(editor)} title="Say what to do with them, together">
        Ask…
      </button>
      {n > 1 && (
        <button className="btn btn-small" onClick={() => void combineSections(pickedRuns(editor.state))} title="Make one section of them. You see the result before anything changes.">
          Combine
        </button>
      )}
      <button
        className="btn btn-small"
        onClick={async () => {
          const runs = chosen.map((s) => ({ from: s.pos, to: s.end }));
          if (await confirmDialog("Delete sections", `Delete ${what} and everything in ${n === 1 ? "it" : "them"}? You can undo with ⌘Z.`, "Delete")) deleteRuns(runs, what);
        }}
      >
        Delete
      </button>
      <button className="icon-btn subtle" title="Clear the selection (Esc)" aria-label="Clear the selection" onClick={() => tickBlocks(editor, [])}>
        <Icon name="x" size={13} />
      </button>
    </div>
  );
}

/** Numbers typed into titles that don't match where the headings are, for instance after a section has moved. */
function WrongNumbers({ wrong, parts }: { wrong: TypedNumber[]; parts: Level[] | null }) {
  const key = `am-numbers-${useStore(app, (s) => s.docId)}`;
  const now = wrong.map((t) => `${t.word} ${t.typed}>${t.right}`).join("|");
  const [kept, setKept] = useState(() => localStorage.getItem(key));
  if (!wrong.length || kept === now) return null;
  const [first, ...rest] = wrong;
  return (
    <div className="card">
      <p className="card-text">
        {wrong.length === 1 ? "The number in one title doesn't" : `The numbers in ${counted(wrong.length, "title")} don't`} match the outline. “{`${first.word} ${first.typed}`.trim()}” should be {first.right}
        {rest.length > 0 && `, and ${inWords(rest.length)} more ${rest.length === 1 ? "is" : "are"} off`}.
      </p>
      <div className="card-actions">
        <button
          className="btn btn-small btn-primary"
          title="Also changes references in the text, such as “see Lesson 1.3”. Undo with ⌘Z."
          onClick={() => {
            const { state, view } = editorRef.current!;
            view.dispatch(fixNumbers(state.tr, parts));
          }}
        >
          Fix the numbers
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => (localStorage.setItem(key, now), setKept(now))}>
          Leave {wrong.length === 1 ? "it" : "them"}
        </button>
      </div>
    </div>
  );
}

/** Titles say "Unit 2:" where the label beside them says U2. */
function Prefixes({ found, keep }: { found: { prefix: string; title: string }[]; keep: () => void }) {
  const n = found.length;
  return (
    <div className="card">
      <p className="card-text">
        {capital(counted(n, "title"))} {n === 1 ? "begins" : "begin"} with a level and number, such as “{found[0].prefix.trim()}”. The labels beside the headings already show those.
      </p>
      <div className="card-actions">
        <button
          className="btn btn-small btn-primary"
          title={`“${found[0].prefix}${found[0].title}” becomes “${found[0].title}”. Undo with ⌘Z.`}
          onClick={() => {
            const { state, view } = editorRef.current!;
            view.dispatch(dropPrefixes(state.tr));
          }}
        >
          Remove {n === 1 ? "it" : "them"}
        </button>
        <button className="btn btn-small btn-ghost" onClick={keep}>
          Leave {n === 1 ? "it" : "them"}
        </button>
      </div>
    </div>
  );
}

/** The headings say "Module" where the levels say "Unit": offer to bring the two together. */
function OtherWord({ word, name, count }: { word: string; name: string; count: number }) {
  const key = `am-word-${useStore(app, (s) => s.docId)}-${word}-${name}`;
  const [kept, setKept] = useState(() => localStorage.getItem(key) === "1");
  if (kept) return null;
  return (
    <div className="card other-word">
      <p className="card-text">
        {capital(counted(count, "heading"))} {count === 1 ? "says" : "say"} “{word}”. Your levels call that {withArticle(name)}.
      </p>
      <div className="card-actions">
        <button className="btn btn-small btn-primary" onClick={() => applyLevelName(word)} title="Also changes references in the text, such as “see Module 2”. Undo with ⌘Z.">
          Change to {name}
        </button>
        <button className="btn btn-small" onClick={() => app.set({ settingsOpen: true })}>
          Edit levels…
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => (localStorage.setItem(key, "1"), setKept(true))}>
          Leave it
        </button>
      </div>
    </div>
  );
}

function StartOutline({ initial }: { initial: string }) {
  const [text, setText] = useState(initial);
  return (
    <div className="card outline-start">
      <div className="card-title">Start with an outline</div>
      <p className="muted small">Say what you're making: its goal, who it's for, its scope and rough length. Paste notes if you have them. Amanuensis proposes sections you can edit before they go into the document.</p>
      <textarea
        className="input"
        rows={5}
        value={text}
        placeholder="e.g. A half-day workshop that teaches junior developers Git branching and pull requests, with labs they can do on their own laptops."
        onChange={(e) => setText(e.target.value)}
      />
      <div className="card-actions">
        <button
          className="btn btn-primary btn-small"
          onClick={() => {
            if (text.trim() && !app.get().meta.purpose) app.set({ meta: { ...app.get().meta, purpose: text.trim() } });
            void proposeOutline(text);
          }}
        >
          <Icon name="sparkle" size={14} /> Propose an outline
        </button>
      </div>
    </div>
  );
}

function SectionRow(props: {
  s: SectionInfo;
  ticked: boolean | "partly";
  canOut: boolean;
  canIn: boolean;
  onTick: (range: boolean) => void;
  /** As beside its heading: "2.1", or "U2·Lesson 1". */
  number: string;
  /** Show what each section is for. */
  notes: boolean;
  curriculum: boolean;
  indent: number;
  current: boolean;
  dragging: boolean;
  dropBefore: boolean;
  onDragStart: () => void;
  onDragOver: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const { s } = props;
  const [renaming, setRenaming] = useState(false);
  const [noting, setNoting] = useState(false);
  return (
    <li
      className={`outline-row ${props.current ? "current" : ""} ${props.dragging ? "dragging" : ""} ${props.dropBefore ? "drop" : ""}`}
      style={{ paddingLeft: 6 + props.indent * 16 }}
      draggable={!renaming && !noting}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        props.onDragStart();
      }}
      onDragOver={(e) => (e.preventDefault(), props.onDragOver())}
      onDrop={(e) => (e.preventDefault(), props.onDrop())}
      onDragEnd={props.onDragEnd}
    >
      <div className="outline-line">
        <input
          type="checkbox"
          className="outline-tick"
          aria-label={`Select “${s.title}”`}
          title={"Select this section and everything in it\n⇧-click to select everything between"}
          checked={props.ticked === true}
          ref={(el) => void (el && (el.indeterminate = props.ticked === "partly"))}
          onChange={(e) => props.onTick((e.nativeEvent as MouseEvent).shiftKey)}
        />
        <button className="kind-chip" title="Select this whole section" onClick={() => (jumpToSection(s.pos), pickSection(editorRef.current!, s.pos, { shift: false, add: false }))}>
          {props.number}
        </button>
        {renaming ? (
          <input
            className="input input-small grow"
            autoFocus
            defaultValue={s.title}
            onBlur={(e) => (renameSection(s.pos, e.target.value), setRenaming(false))}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") setRenaming(false);
            }}
          />
        ) : (
          <button className={`outline-title lvl-${Math.min(s.level, 4)}`} onClick={() => jumpToSection(s.pos)} onDoubleClick={() => setRenaming(true)} title="Click to go there; double-click to rename">
            {s.title || "Untitled section"}
          </button>
        )}
        <span className={`outline-words ${s.words === 0 ? "planned" : ""}`}>{s.words === 0 ? "to write" : `${s.words} w`}</span>
        <span className="outline-actions">
          <button className="icon-btn subtle" title={"Out one level, with its subsections\nThe sections after it in the same part become part of it"} aria-label="Out one level" disabled={!props.canOut} onClick={() => shiftSections([s.pos], -1)}>
            ‹
          </button>
          <button className="icon-btn subtle" title="In one level: make it part of the section before it" aria-label="In one level" disabled={!props.canIn} onClick={() => shiftSections([s.pos], 1)}>
            ›
          </button>
          {props.curriculum && <KindPick s={s} />}
          <button className="icon-btn subtle" title="Draft this section from its note" onClick={() => void draftSection(s.pos)}>
            <Icon name="sparkle" size={13} />
          </button>
          <button className="icon-btn subtle" title="Break into subsections" onClick={() => void expandSection(s.pos)}>
            <Icon name="plus" size={13} />
          </button>
          <button
            className="icon-btn subtle"
            title="Delete this section and its text"
            onClick={async () => {
              if (s.words === 0 || (await confirmDialog("Delete section", `Delete “${s.title}” and everything in it (${tally(s.words, "word")}, plus any subsections)? You can undo with ⌘Z.`, "Delete"))) deleteSection(s.pos);
            }}
          >
            <Icon name="trash" size={13} />
          </button>
        </span>
      </div>
      {!props.notes ? null : noting ? (
        <textarea
          className="input input-small outline-note-edit"
          autoFocus
          rows={2}
          defaultValue={s.intent}
          placeholder="What must this section achieve for the reader?"
          onBlur={(e) => (setIntent(s.pos, e.target.value), setNoting(false))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), (e.target as HTMLTextAreaElement).blur());
            if (e.key === "Escape") setNoting(false);
          }}
        />
      ) : (
        <button className={`outline-intent ${s.intent ? "" : "empty"}`} onClick={() => setNoting(true)}>
          {s.intent || "Add a note on its purpose"}
        </button>
      )}
    </li>
  );
}

const OTHER_KINDS: Record<string, string> = { formative: "Formative assessment", summative: "Summative assessment", none: "Other section" };
const kindLabel = (k: string) => OTHER_KINDS[k] ?? levelName(k);
const sectionKinds = () => [...levels().slice(1), ...Object.keys(OTHER_KINDS)];

/** What a section of curriculum material is; choosing changes it. */
function KindPick({ s }: { s: SectionInfo }) {
  const whole = docLevel(useStore(app, (x) => x.meta.level));
  const value = s.kind ?? (s.assessment === "unspecified" ? "formative" : s.assessment) ?? "none";
  const options = levels().filter((l) => l !== topLevel() && (levelsBelow(whole).includes(l) || l === s.kind));
  return (
    <span className="icon-btn subtle kind-pick" title={`${kindLabel(value)}. Click to change what Amanuensis takes this section for, such as an assessment.`}>
      <Icon name="flask" size={13} />
      <select aria-label={`What “${s.title}” is`} value={value} onChange={(e) => setKind(s.pos, e.target.value)}>
        {[...options, "formative", "summative", "none"].map((k) => (
          <option key={k} value={k}>
            {kindLabel(k)}
          </option>
        ))}
      </select>
    </span>
  );
}

function PlanCard() {
  const plan = useStore(outlineStore, (s) => s.plan)!;
  const title =
    plan.action === "propose" ? "Proposed outline" : plan.action === "expand" ? `Subsections for “${plan.targetTitle}”` : plan.action === "missing" ? "What's missing" : "Suggested order";
  return (
    <div className="card plan-card">
      <div className="card-head">
        <span className="tag">{title}</span>
        <span className="grow" />
        <button className="icon-btn subtle" onClick={closePlan} aria-label="Close">
          <Icon name="x" size={14} />
        </button>
      </div>
      {plan.status === "running" && (
        <div className="working">
          <Spinner /> {plan.action === "propose" ? "Planning the structure…" : plan.action === "expand" ? "Planning subsections…" : "Reading the document…"}
        </div>
      )}
      {plan.status === "error" && <div className="error-box">{plan.error}</div>}
      {plan.status === "done" && (plan.action === "propose" || plan.action === "expand") && plan.data && (
        <SectionsEditor key={plan.id} note={plan.data.note} initial={plan.data.sections} revising={!!plan.revising} reviseError={plan.reviseError} requests={plan.requests ?? []} />
      )}
      {plan.status === "done" && plan.action === "missing" && plan.data && <Gaps data={plan.data} />}
      {plan.status === "done" && plan.action === "restructure" && plan.data && <Moves data={plan.data} />}
      {plan.status === "done" && <AuthorLine parts={[{ verb: "By", author: (plan.data as { author?: Author } | undefined)?.author }]} />}
    </div>
  );
}

/** Let the author edit proposed sections before they go into the document. */
function SectionsEditor({
  note,
  initial,
  revising,
  reviseError,
  requests,
}: {
  note: string;
  initial: PlannedSection[];
  revising: boolean;
  reviseError?: string;
  requests: string[];
}) {
  const [items, setItems] = useState(initial.map((s) => ({ ...s, keep: true })));
  const [ask, setAsk] = useState("");
  const min = Math.min(...items.map((i) => i.level), 6);
  const patch = (i: number, p: Partial<(typeof items)[number]>) => setItems(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const kept = items.filter((i) => i.keep);
  // In a document that already has sections, only new ones are added.
  const existing = existingTitles();
  const isNew = (t: string) => !existing.has(t.replace(/^#+\s*/, "").trim().toLowerCase());
  const fresh = existing.size ? kept.filter((i) => isNew(i.title)) : kept;
  const addButton = (
    <button className="btn btn-primary btn-small" disabled={!fresh.length || revising} onClick={() => acceptSections(kept)}>
      {existing.size ? `Add ${counted(fresh.length, "new section")}` : `Add ${counted(kept.length, "section")}`}
    </button>
  );
  const revise = () => {
    if (!ask.trim() || revising) return;
    void reviseProposal(ask, kept);
    setAsk("");
  };
  return (
    <>
      {note && <p className="card-text">{note}</p>}
      {items.length > 6 && <div className="card-actions">{addButton}</div>}
      <ol className={`plan-list ${revising ? "busy" : ""}`}>
        {items.map((it, i) => (
          <li key={i} className={it.keep ? "" : "dropped"} style={{ paddingLeft: (it.level - min) * 16 }}>
            <input type="checkbox" checked={it.keep} onChange={(e) => patch(i, { keep: e.target.checked })} title="Include this section" />
            <div className="grow">
              {existing.size > 0 && !isNew(it.title) && <span className="plan-exists">already in the document</span>}
              {it.kind && (
                <select className="plan-kind" aria-label="What this section is" value={it.kind} onChange={(e) => patch(i, { kind: e.target.value })}>
                  {sectionKinds().map((k) => (
                    <option key={k} value={k}>
                      {kindLabel(k)}
                    </option>
                  ))}
                </select>
              )}
              <input className="plan-title" value={it.title} onChange={(e) => patch(i, { title: e.target.value })} />
              <textarea className="plan-intent" rows={1} value={it.intent} onChange={(e) => patch(i, { intent: e.target.value })} />
            </div>
            <span className="plan-level">
              <button className="icon-btn subtle" title="Promote" disabled={it.level <= 1} onClick={() => patch(i, { level: it.level - 1 })}>
                ‹
              </button>
              <button className="icon-btn subtle" title="Demote" disabled={it.level >= 6} onClick={() => patch(i, { level: it.level + 1 })}>
                ›
              </button>
            </span>
          </li>
        ))}
      </ol>
      <div className="revise-box">
        {requests.length > 0 && (
          <div className="revise-history muted small">
            You asked: {requests.map((r, i) => <span key={i} className="revise-chip">{r}</span>)}
          </div>
        )}
        <textarea
          className="input input-small"
          rows={2}
          value={ask}
          disabled={revising}
          placeholder="Ask for changes, e.g. “merge units 2 and 3”, “add a lab after each concept section”, “keep it under 12 sections”"
          onChange={(e) => setAsk(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) (e.preventDefault(), revise());
          }}
        />
        <div className="card-actions">
          <button className="btn btn-small" disabled={!ask.trim() || revising} onClick={revise}>
            {revising ? <Spinner /> : <Icon name="sparkle" size={13} />} {revising ? "Revising…" : "Revise"}
          </button>
          <span className="grow" />
          {addButton}
        </div>
        {reviseError && <div className="error-box">{reviseError}</div>}
        <p className="muted small">Edit titles and notes directly, untick what you don't want, or ask Amanuensis to revise. Your edits are kept when it revises.</p>
      </div>
    </>
  );
}

function Gaps({ data }: { data: OutlineGaps }) {
  return (
    <>
      <p className="card-text">{data.summary}</p>
      {data.additions.length === 0 && <p className="muted small">Nothing important seems to be missing.</p>}
      {data.additions.map((a, i) => (
        <div key={i} className="issue">
          <div className="issue-text">
            {a.kind && a.kind !== "none" && <span className="tag">{kindLabel(a.kind)}</span>} {a.title}
          </div>
          <div className="muted small">{a.why}</div>
          {a.intent && <div className="outline-intent static">{a.intent}</div>}
          <div className="card-actions">
            <button className="btn btn-small btn-primary" onClick={() => acceptAddition(a)}>
              Add {a.after ? `after “${a.after}”` : "at the end"}
            </button>
          </div>
        </div>
      ))}
    </>
  );
}

function Moves({ data }: { data: Restructure }) {
  return (
    <>
      <p className="card-text">{data.summary}</p>
      {data.moves.length === 0 && <p className="muted small">The current order works.</p>}
      {data.moves.map((m, i) => (
        <div key={i} className="issue">
          <div className="issue-text">
            Move “{m.section}” {m.before ? <>before “{m.before}”</> : "to the end"}
          </div>
          <div className="muted small">{m.why}</div>
          <div className="card-actions">
            <button className="btn btn-small btn-primary" onClick={() => acceptMove(m)}>
              Move it
            </button>
          </div>
        </div>
      ))}
    </>
  );
}
