// What a rewrite's card shows: the changes marked up, warnings, versions, and matching changes elsewhere.
import { useEffect, useMemo, useRef, useState } from "react";
import { editProposal, findElsewhere, keepElsewhere, pickForProposal, showVersion } from "../lib/amanuensis";
import { app, type Proposal } from "../lib/app";
import { DETAIL_NAME, comparable, dropped, unknownCitations } from "../lib/rewrite";
import { useStore } from "../lib/store";
import { Ago } from "./Ago";
import { ModelPicker } from "./ModelPicker";
import { DiffView } from "./DiffView";
import { Icon, Markdown, Spinner } from "./common";

type View = "changes" | "result" | "edit";

export function ProposalText({ p }: { p: Proposal }) {
  const canCompare = useMemo(() => p.status === "done" && p.original !== undefined && comparable(p.original, p.text), [p.status, p.original, p.text]);
  const [chosen, setView] = useState<View | null>(null);
  const view = chosen === "changes" && !canCompare ? "result" : (chosen ?? (canCompare ? "changes" : "result"));
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [view, p.text]);
  if (p.status !== "done" || !p.versions) return p.text ? <Markdown text={p.text} /> : <div className="muted">Writing…</div>;
  const tab = (v: View, label: string) => (
    <button key={v} className={view === v ? "on" : ""} aria-pressed={view === v} onClick={() => setView(v)}>
      {label}
    </button>
  );
  return (
    <>
      <div className="proposal-views">
        <div className="seg">
          {canCompare && tab("changes", "Changes")}
          {tab("result", "Result")}
          {tab("edit", "Edit")}
        </div>
        <span className="grow" />
        {p.versions.length > 1 && (
          <span className="proposal-versions">
            <button className="icon-btn subtle" aria-label="Earlier version" disabled={!p.at} onClick={() => showVersion(p.at! - 1)}>
              ‹
            </button>
            <span className="muted small" title={[p.versions[p.at!].ask || "The first version", p.versions[p.at!].by].filter(Boolean).join(" · ")}>
              Version {p.at! + 1} of {p.versions.length}
            </span>
            <button className="icon-btn subtle" aria-label="Later version" disabled={p.at === p.versions.length - 1} onClick={() => showVersion(p.at! + 1)}>
              ›
            </button>
          </span>
        )}
      </div>
      {view === "changes" ? <DiffView before={p.original!} after={p.text} empty="Nothing changed." /> : view === "result" ? <Markdown text={p.text} /> : <textarea ref={area} className="proposal-edit" aria-label="Edit the proposed text" value={p.text} onChange={(e) => editProposal(e.target.value)} spellCheck />}
    </>
  );
}

/** Things to know before accepting: details that went missing, and citations that don't exist. */
export function ProposalWarnings({ p }: { p: Proposal }) {
  const references = useStore(app, (s) => s.meta.references);
  const lost = useMemo(() => (p.status === "done" && p.original !== undefined ? dropped(p.original, p.text) : []), [p.status, p.original, p.text]);
  const unknown = useMemo(() => (p.status === "done" && p.versions ? unknownCitations(p.original ?? "", p.text, references.map((r) => r.id)) : []), [p.status, p.original, p.text, p.versions, references]);
  if (!lost.length && !unknown.length && !p.refineError) return null;
  const list = lost.map((d) => `${DETAIL_NAME[d.kind]} ${d.source.length > 60 ? `${d.source.slice(0, 57)}…` : d.source}`).join(", ");
  return (
    <div className="proposal-warnings" role="status">
      {lost.length > 0 && (
        <div>
          <span>
            <b>Missing from this version:</b> {list}
          </span>
          {p.refine && <button className="btn btn-small" onClick={() => p.refine?.(`Put these back exactly as written, where they belong, and change nothing else:\n${lost.map((d) => d.source).join("\n")}`)}>
            Put {lost.length === 1 ? "it" : "them"} back
          </button>}
        </div>
      )}
      {unknown.length > 0 && (
        <div>
          <span>
            <b>Not in your references:</b> {unknown.join(", ")}. Check that {unknown.length === 1 ? "it exists" : "they exist"} before accepting.
          </span>
        </div>
      )}
      {p.refineError && <div>{p.refineError}</div>}
    </div>
  );
}

const QUICK = ["Shorter", "Simpler", "Closer to the original"];

/** Ask for a different version, starting from this one. */
export function ProposalFollowUp({ p }: { p: Proposal }) {
  const [ask, setAsk] = useState("");
  if (p.status !== "done" || !p.refine || !p.text) return null;
  const send = (text: string) => {
    if (!text.trim()) return;
    p.refine!(text);
    setAsk("");
  };
  return (
    <div className="proposal-follow">
      <input
        className="input"
        value={ask}
        placeholder="Ask for a change to this version…"
        aria-label="Ask for a change to this version"
        onChange={(e) => setAsk(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.metaKey || e.ctrlKey || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send(ask);
        }}
      />
      {ask.trim() ? (
        <button className="btn btn-small btn-primary" onClick={() => send(ask)}>
          Ask
        </button>
      ) : (
        QUICK.map((q) => (
          <button key={q} className="btn btn-small" onClick={() => send(q)}>
            {q}
          </button>
        ))
      )}
    </div>
  );
}

/** Who wrote this version, and who will write the next. */
export function ProposalModel({ p }: { p: Proposal }) {
  if (p.status === "streaming" || p.again) return null;
  const { by, at } = p.versions?.[p.at ?? 0] ?? {};
  return (
    <div className="proposal-model">
      <span className="muted small">{by ? `Written by ${by}. Next request:` : "Next request:"}</span>
      <ModelPicker role="writer" value={p.backend ?? ""} onChange={pickForProposal} until="you close this card" sends="the passage, the text around it, and the document's description and outline; matching changes send the whole document" compact />
      {by && <Ago at={at} />}
    </div>
  );
}

/** Other places that should change with the passage, each one the author's choice. */
export function ProposalElsewhere({ p }: { p: Proposal }) {
  const e = p.elsewhere;
  if (p.status !== "done" || p.original === undefined || !p.text) return null;
  if (!e)
    return (
      <div className="proposal-elsewhere">
        <button className="btn btn-small btn-ghost" onClick={() => void findElsewhere()}>
          <Icon name="search" size={13} /> Find matching changes elsewhere
        </button>
      </div>
    );
  return (
    <div className="proposal-elsewhere" role="status">
      {e.status === "running" && (
        <span className="muted small">
          <Spinner /> Reading the rest of the document…
        </span>
      )}
      {e.status === "error" && <span className="error-box">{e.error}</span>}
      {e.status === "done" && !e.edits.length && <span className="muted small">Nothing else needs to change.</span>}
      {e.edits.length > 0 && <div className="small muted">Apply adds a change to the preview. Replace selection saves the approved changes together.</div>}
      {e.edits.map((x,i)=><Related key={i} change={x} index={i}/>)}
    </div>
  );
}

function Related({change,index}:{change:{old:string; new:string; why:string; keep:boolean};index:number}) {
  const [value,edit]=useState<string>();
  const [ignored,ignore]=useState(false);
  return <div>
    <DiffView before={change.old} after={value??change.new}/>
    <p>{change.why}</p>
    {value!==undefined && <textarea aria-label="Edit related wording" value={value} onChange={e=>edit(e.target.value)}/>}
    {change.keep || ignored ? <>
      <small>{ignored ? "Ignored" : "In preview"}</small>
      <button className="btn btn-small" onClick={()=>{keepElsewhere(index,false);ignore(false)}}>Reopen</button>
    </> : <div className="row">
      <button className="btn btn-small" onClick={()=>{keepElsewhere(index,true,value);edit(undefined)}}>Apply</button>
      <button className="btn btn-small" onClick={()=>edit(value===undefined ? change.new : undefined)}>{value===undefined ? "Edit" : "Cancel edit"}</button>
      <button className="btn btn-small" onClick={()=>{ignore(true);edit(undefined)}}>Ignore</button>
    </div>}
  </div>
}
