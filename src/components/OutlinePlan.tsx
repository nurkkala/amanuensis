import { counted } from "../../shared/counts";
import { useState } from "react";
import { docLevel, levelName, levels, levelsBelow, topLevel } from "../../shared/curriculum";
import { type Author, type OutlineGaps, type PlannedSection, type Restructure } from "../../shared/schemas";
import { app } from "../lib/app";
import {
  acceptAddition,
  acceptMove,
  acceptSections,
  closePlan,
  outlineStore,
  existingTitles,
  reviseProposal,
  setKind,
  type SectionInfo,
} from "../lib/outline";
import { useStore } from "../lib/store";
import { AuthorLine } from "./cards";
import { Icon, Spinner } from "./common";
const OTHER_KINDS: Record<string, string> = { lab:"Lab",exercise:"Exercise",practice:"Practice",formative: "Formative assessment", summative: "Summative assessment", none: "Other section" };
const kindLabel = (k: string) => OTHER_KINDS[k] ?? levelName(k);
const sectionKinds = () => [...levels().slice(1), ...Object.keys(OTHER_KINDS).filter(k=>!levels().includes(k))];

/** What a section of curriculum material is; choosing changes it. */
export function KindPick({ s }: { s: SectionInfo }) {
  const whole = docLevel(useStore(app, (x) => x.meta.level));
  const value = s.activity??s.kind ?? (s.assessment === "unspecified" ? "formative" : s.assessment) ?? "none";
  const options = levels().filter((l) => l !== topLevel() && (levelsBelow(whole).includes(l) || l === s.kind));
  return (
    <span
      className="icon-btn subtle kind-pick"
      title={`${kindLabel(value)}. Click to change what Amanuensis takes this section for, such as an assessment.`}
    >
      <Icon name="flask" size={13} />
      <select aria-label={`What “${s.title}” is`} value={value} onChange={(e) => setKind(s.pos, e.target.value)}>
        {[...options,...Object.keys(OTHER_KINDS).filter(k=>!levels().includes(k))].map((k) => (
          <option key={k} value={k}>
            {kindLabel(k)}
          </option>
        ))}
      </select>
    </span>
  );
}

export function PlanCard() {
  const plan = useStore(outlineStore, (s) => s.plan)!;
  const title =
    plan.action === "propose"
      ? "Proposed outline"
      : plan.action === "expand"
        ? `Subsections for “${plan.targetTitle}”`
        : plan.action === "missing"
          ? "What's missing"
          : "Suggested order";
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
          <Spinner />{" "}
          {plan.action === "propose" ? "Planning the structure…" : plan.action === "expand" ? "Planning subsections…" : "Reading the document…"}
        </div>
      )}
      {plan.status === "error" && <div className="error-box">{plan.error}</div>}
      {plan.status === "done" && (plan.action === "propose" || plan.action === "expand") && plan.data && (
        <SectionsEditor
          key={plan.id}
          note={plan.data.note}
          initial={plan.data.sections}
          revising={!!plan.revising}
          reviseError={plan.reviseError}
          requests={plan.requests ?? []}
        />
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
  const isNew = (t: string) =>
    !existing.has(
      t
        .replace(/^#+\s*/, "")
        .trim()
        .toLowerCase(),
    );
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
            You asked:{" "}
            {requests.map((r, i) => (
              <span key={i} className="revise-chip">
                {r}
              </span>
            ))}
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
        <p className="muted small">
          Edit titles and notes directly, untick what you don't want, or ask Amanuensis to revise. Your edits are kept when it revises.
        </p>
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
