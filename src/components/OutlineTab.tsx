import { useEffect, useReducer, useState } from "react";
import { docLevel, levelName, levels, levelsBelow, levelWord, topLevel, withArticle, type Level } from "../../shared/curriculum";
import { type Author, type OutlineGaps, type PlannedSection, type Restructure } from "../../shared/schemas";
import { app, editorRef } from "../lib/app";
import {
  acceptAddition,
  acceptMove,
  acceptSections,
  closePlan,
  deleteSection,
  draftSection,
  expandSection,
  findGaps,
  jumpToSection,
  moveSection,
  outlineStore,
  existingTitles,
  proposeOutline,
  renameSection,
  reviseProposal,
  sections,
  partNames, otherWords, applyLevelName,
  setIntent,
  setKind,
  suggestOrder,
  type SectionInfo,
} from "../lib/outline";
import { useStore } from "../lib/store";
import { AuthorLine } from "./cards";
import { confirmDialog, Icon, Spinner } from "./common";

/** Re-render whenever the document or the cursor changes. */
function useEditorTick() {
  const [, tick] = useReducer((x: number) => x + 1, 0);
  const editor = editorRef.current;
  useEffect(() => {
    if (!editor) return;
    editor.on("update", tick);
    editor.on("selectionUpdate", tick);
    return () => {
      editor.off("update", tick);
      editor.off("selectionUpdate", tick);
    };
  }, [editor]);
  return editor;
}

export function OutlineTab() {
  const editor = useEditorTick();
  const plan = useStore(outlineStore, (s) => s.plan);
  const purpose = useStore(app, (s) => s.meta.purpose);
  const mode = useStore(app, (s) => s.meta.mode);
  useStore(app, (s) => s.settings?.curriculum); // the levels may be renamed
  const [dragPos, setDragPos] = useState<number | null>(null);
  const [dropPos, setDropPos] = useState<number | "end" | null>(null);
  if (!editor) return null;
  const all = sections(editor.state.doc);
  const cursor = editor.state.selection.from;
  const current = [...all].reverse().find((s) => s.pos <= cursor);
  const minLevel = Math.min(...all.map((s) => s.level), 6);
  const curriculum = mode === "curriculum";
  const names = curriculum ? partNames(all) : null;
  const planned = all.filter((s) => s.words === 0).length;

  const drop = (target: number | "end") => {
    if (dragPos !== null) moveSection(dragPos, target);
    setDragPos(null);
    setDropPos(null);
  };

  return (
    <div className="outline">
      {all.length === 0 && !plan && <StartOutline initial={purpose} />}

      {all.length > 0 && (
        <div className="outline-head">
          <div className="muted small">
            {all.length} section{all.length === 1 ? "" : "s"}
            {planned > 0 && ` · ${planned} still to write`}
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
        </div>
      )}

      {curriculum && otherWords(all).map((o) => <OtherWord key={o.word} {...o} />)}

      {plan && <PlanCard />}

      {all.length > 0 && (
        <ol className="outline-tree" onDragOver={(e) => e.preventDefault()}>
          {all.map((s) => (
            <SectionRow
              key={s.pos}
              s={s}
              part={names ? (names.get(s.pos) ?? null) : undefined}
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
      {all.length > 0 && <p className="muted small pad-x">Drag sections to reorder them; their text moves with them. Click a note to say what a section is for: it stays hidden from readers.</p>}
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
        {count === 1 ? "1 heading says" : `${count} headings say`} “{word}”. Your levels call that {withArticle(name)}.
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
  /** Its name in the curriculum ("Unit 2"); undefined for other kinds of writing. */
  part?: { name: string; misplaced: Level | null } | null;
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
        <span className="outline-grip" aria-hidden>
          ⋮⋮
        </span>
        {props.part !== undefined && <KindPick s={s} part={props.part} />}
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
              if (s.words === 0 || (await confirmDialog("Delete section", `Delete “${s.title}” and everything in it (${s.words} words, plus any subsections)? You can undo with ⌘Z.`, "Delete"))) deleteSection(s.pos);
            }}
          >
            <Icon name="trash" size={13} />
          </button>
        </span>
      </div>
      {noting ? (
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
function KindPick({ s, part }: { s: SectionInfo; part: { name: string; misplaced: Level | null } | null }) {
  const whole = docLevel(useStore(app, (x) => x.meta.level));
  const value = s.kind ?? (s.assessment === "unspecified" ? "formative" : s.assessment) ?? "none";
  const text = part?.name ?? (s.assessment ? { formative: "Formative", summative: "Summative", unspecified: "Assessment" }[s.assessment] : "");
  const options = levels().filter((l) => l !== topLevel() && (levelsBelow(whole).includes(l) || l === s.kind));
  return (
    <span className={`kind-chip kind-${value} ${part?.misplaced ? "kind-misplaced" : ""}`} title={part?.misplaced ? `${withArticle(levelWord(s.kind!)).replace(/^a/, "A")} can't sit inside ${withArticle(levelWord(part.misplaced))}. Move it, or change what it is.` : "What this section is. Click to change it."}>
      {text || "＋"}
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
      {existing.size ? `Add ${fresh.length} new section${fresh.length === 1 ? "" : "s"}` : `Add ${kept.length} section${kept.length === 1 ? "" : "s"}`}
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
