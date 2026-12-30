// The style guide editor: conventions, preferred terms, glossary and rules, for every
// document or just this one; import, export, and learning from a sample or from habits.
import { counted, inWords } from "../../shared/counts";
import { useEffect, useRef, useState } from "react";
import { emptyDocStyle, MECHANIC_TEXT, MECHANICS, type DocStyle, type Mechanics, type MechanicKey, type StyleGuide } from "../../shared/checks";
import { describeHabit, type Habit } from "../../shared/learning";
import { fromFile, mergeGuides, toFile } from "../../shared/style-file";
import { app, toast } from "../lib/app";
import { checkStore, documentModel, forget, learned, learnFrom, saveAppStyle, saveDocStyle } from "../lib/checkup";
import { readMechanics } from "../lib/checks";
import { uid } from "../lib/store";
import { Icon, openDialog, Spinner } from "./common";

type Scope = "everywhere" | "document";

export function openStyleGuide(scope: Scope) {
  void openDialog({ title: "Style guide", wide: true, body: (close) => <StyleGuideBody close={() => close(null)} initial={app.get().docId ? scope : "everywhere"} /> });
}

const MECHANIC_LABEL: Record<MechanicKey, string> = {
  spelling: "Spelling",
  serialComma: "Serial comma",
  headings: "Headings",
  contractions: "Contractions",
  person: "Person",
  voice: "Voice",
  unitSpace: "Numbers and units",
  percent: "Percentages",
  units: "Unit system",
};

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

function StyleGuideBody({ close, initial }: { close: () => void; initial: Scope }) {
  const [scope, setScope] = useState<Scope>(initial);
  const [everywhere, setEverywhere] = useState<StyleGuide>(() => structuredClone(checkStore.get().app));
  const [doc, setDoc] = useState<DocStyle>(() => structuredClone(checkStore.get().doc));
  const [error, setError] = useState("");
  const [learning, setLearning] = useState(false);
  const [incoming, setIncoming] = useState<StyleGuide | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const hasDoc = !!app.get().docId;
  const g: StyleGuide = scope === "document" ? doc : everywhere;
  const set = (patch: Partial<StyleGuide>) => (scope === "document" ? setDoc((d) => ({ ...d, ...patch })) : setEverywhere((e) => ({ ...e, ...patch })));

  const save = async () => {
    const tidy = <T extends StyleGuide>(x: T): T => ({
      ...x,
      terms: x.terms.map((t) => ({ ...t, use: t.use.trim(), not: t.not.map((n) => n.trim()).filter(Boolean) })).filter((t) => t.use),
      glossary: x.glossary.filter((e) => e.term.trim()),
      rules: x.rules.filter((r) => r.text.trim()),
    });
    try {
      await saveAppStyle(tidy(everywhere));
      if (hasDoc) await saveDocStyle(tidy(doc));
      toast("Style guide saved");
      close();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const exportFile = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([toFile(g)], { type: "text/yaml" }));
    a.download = scope === "document" ? `${app.get().docId}-style-guide.yaml` : "style-guide.yaml";
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const importFile = async (f: File | undefined) => {
    if (!f) return;
    setError("");
    try {
      if (f.size > 1_000_000) throw new Error("That file is too large for a style guide.");
      setIncoming(fromFile(await f.text(), uid));
    } catch (err) {
      setError((err as Error).message);
    }
  };
  const take = (x: StyleGuide) => set({ mechanics: x.mechanics, terms: x.terms, glossary: x.glossary, rules: x.rules });

  const off = (id: string) => doc.off.includes(id);
  const toggle = (id: string) => setDoc((d) => ({ ...d, off: off(id) ? d.off.filter((x) => x !== id) : [...d.off, id] }));

  return (
    <>
      <div className="modal-body sg-body">
        <div className="row">
          <div className="segmented">
            <button className={scope === "everywhere" ? "on" : ""} onClick={() => setScope("everywhere")}>
              Every document
            </button>
            <button className={scope === "document" ? "on" : ""} disabled={!hasDoc} onClick={() => setScope("document")}>
              This document
            </button>
          </div>
          <span className="grow" />
          <button className="btn btn-small" disabled={!hasDoc || learning} onClick={() => setLearning(true)}>
            Learn from this document
          </button>
        </div>
        <p className="muted small">
          {scope === "document" ? "What you set here applies to this document only, and wins over the guide for every document." : "Checked as you write, and followed in everything Amanuensis suggests and drafts."}
        </p>
        {error && <div className="error-box">{error}</div>}
        {incoming && (
          <div className="card sg-import">
            <p className="card-text">
              The file has {counted(incoming.terms.length, "term")}, {counted(incoming.glossary.length, "glossary entry")}, {counted(incoming.rules.length, "rule")} and {counted(Object.values(incoming.mechanics).filter(Boolean).length, "convention")}.
            </p>
            <div className="card-actions">
              <button className="btn btn-small btn-primary" onClick={() => (take(mergeGuides(g, incoming)), setIncoming(null))}>
                Add to this guide
              </button>
              <button className="btn btn-small" onClick={() => (take(incoming), setIncoming(null))}>
                Replace this guide
              </button>
              <button className="btn btn-small btn-ghost" onClick={() => setIncoming(null)}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {learning && <LearnFromDocument scope={scope} onDone={(x) => (x && take(mergeGuides(g, x)), setLearning(false))} />}

        <h3>Conventions</h3>
        <div className="sg-grid">
          {(Object.keys(MECHANICS) as MechanicKey[]).map((k) => (
            <label key={k}>
              <span className="field-label">{MECHANIC_LABEL[k]}</span>
              <select className="input" value={g.mechanics[k]} onChange={(e) => set({ mechanics: { ...g.mechanics, [k]: e.target.value } as Mechanics })}>
                <option value="">{scope === "document" ? (everywhere.mechanics[k] ? `As everywhere (${MECHANIC_TEXT[k][everywhere.mechanics[k]].replace(/^headings /, "")})` : "As everywhere (no preference)") : "No preference"}</option>
                {MECHANICS[k].filter(Boolean).map((v) => (
                  <option key={v} value={v}>
                    {capital(MECHANIC_TEXT[k][v])}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>

        <h3>Preferred terms</h3>
        {g.terms.map((t, i) => {
          const change = (patch: Partial<typeof t>) => set({ terms: g.terms.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div key={t.id} className="sg-row sg-term">
              <span className="muted">Use</span>
              <input className="input" aria-label="Use" value={t.use} placeholder="email" onChange={(e) => change({ use: e.target.value })} />
              <span className="muted">not</span>
              <Variants value={t.not} onChange={(not) => change({ not })} />
              <Remove what={t.use || "term"} onClick={() => set({ terms: g.terms.filter((_, j) => j !== i) })} />
            </div>
          );
        })}
        <button className="chip" onClick={() => set({ terms: [...g.terms, { id: uid(), use: "", not: [], note: "" }] })}>
          + Add term
        </button>
        {scope === "document" && <Inherited items={everywhere.terms.map((t) => ({ id: t.id, text: `“${t.use}”${t.not.length ? `, not ${t.not.map((n) => `“${n}”`).join(", ")}` : ""}` }))} off={off} toggle={toggle} />}

        <h3>Glossary</h3>
        {g.glossary.map((x, i) => {
          const change = (patch: Partial<typeof x>) => set({ glossary: g.glossary.map((y, j) => (j === i ? { ...y, ...patch } : y)) });
          return (
            <div key={x.id} className="sg-row sg-gloss">
              <input className="input" aria-label="Term" value={x.term} placeholder="Term or acronym" onChange={(e) => change({ term: e.target.value })} />
              <input className="input" aria-label="Stands for" value={x.expansion} placeholder="Stands for (acronyms)" onChange={(e) => change({ expansion: e.target.value })} />
              <Remove what={x.term || "entry"} onClick={() => set({ glossary: g.glossary.filter((_, j) => j !== i) })} />
              <input className="input sg-wide" aria-label="Meaning" value={x.definition} placeholder="Meaning" onChange={(e) => change({ definition: e.target.value })} />
            </div>
          );
        })}
        <button className="chip" onClick={() => set({ glossary: [...g.glossary, { id: uid(), term: "", expansion: "", definition: "" }] })}>
          + Add entry
        </button>
        {scope === "document" && <Inherited items={everywhere.glossary.map((x) => ({ id: x.id, text: `${x.term}: ${x.expansion || x.definition}` }))} off={off} toggle={toggle} />}

        <h3>Rules</h3>
        <p className="muted small">In your own words. Amanuensis keeps them in mind when it reviews and writes; keep them few and short.</p>
        {g.rules.map((r, i) => (
          <div key={r.id} className="sg-row">
            <input className="input" aria-label="Rule" value={r.text} placeholder="Address the reader as “you”." onChange={(e) => set({ rules: g.rules.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })} />
            <Remove what="rule" onClick={() => set({ rules: g.rules.filter((_, j) => j !== i) })} />
          </div>
        ))}
        <button className="chip" onClick={() => set({ rules: [...g.rules, { id: uid(), text: "", quiet: "" }] })}>
          + Add rule
        </button>
        {scope === "document" && <Inherited items={everywhere.rules.map((r) => ({ id: r.id, text: r.text }))} off={off} toggle={toggle} />}

        {scope === "document" && doc.ignored.length > 0 && (
          <>
            <h3>Ignored findings</h3>
            {doc.ignored.map((x) => (
              <div key={x.key} className="sg-row">
                <span className="grow">{x.title}</span>
                <button className="btn btn-small btn-ghost" onClick={() => setDoc({ ...doc, ignored: doc.ignored.filter((y) => y.key !== x.key) })}>
                  Show again
                </button>
              </div>
            ))}
          </>
        )}
        {scope === "everywhere" && <Habits />}
      </div>
      <div className="modal-actions modal-foot">
        <input ref={file} type="file" accept=".yaml,.yml,.txt" hidden onChange={(e) => (void importFile(e.target.files?.[0]), (e.target.value = ""))} />
        <button className="btn btn-ghost" onClick={() => file.current?.click()}>
          Import…
        </button>
        <button className="btn btn-ghost" onClick={exportFile}>
          Export
        </button>
        <span className="grow" />
        <button className="btn" onClick={close}>
          Cancel
        </button>
        <button className="btn btn-primary" onClick={() => void save()}>
          Save
        </button>
      </div>
    </>
  );
}

/** Comma-separated variants; the text is kept as typed until the field is left. */
function Variants({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input
      className="input"
      aria-label="Not"
      value={text}
      placeholder="e-mail, E-mail"
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean));
      }}
    />
  );
}

function Remove({ what, onClick }: { what: string; onClick: () => void }) {
  return (
    <button className="icon-btn subtle" aria-label={`Remove ${what}`} title="Remove" onClick={onClick}>
      <Icon name="x" size={14} />
    </button>
  );
}

function Inherited({ items, off, toggle }: { items: { id: string; text: string }[]; off: (id: string) => boolean; toggle: (id: string) => void }) {
  if (!items.length) return null;
  return (
    <details className="sg-inherited">
      <summary>From the guide for every document ({items.filter((x) => !off(x.id)).length} of {items.length} apply here)</summary>
      {items.map((x) => (
        <label key={x.id} className="toggle">
          <input type="checkbox" checked={!off(x.id)} onChange={() => toggle(x.id)} />
          {x.text}
        </label>
      ))}
    </details>
  );
}

/** Everything Amanuensis has counted from accepted and dismissed suggestions. */
function Habits() {
  const [habits, setHabits] = useState<Habit[] | null>(null);
  useEffect(() => {
    learned().then((l) => setHabits(l.habits)).catch(() => setHabits([]));
  }, []);
  if (!habits?.length) return null;
  return (
    <>
      <h3>What Amanuensis has noticed</h3>
      <p className="muted small">How often you accepted or dismissed each kind of suggestion or short word swap. It stays on this machine and is used only to offer rules; your text isn't stored.</p>
      <details className="sg-inherited">
        <summary>{capital(inWords(habits.length))} noticed</summary>
        {habits.map((h) => (
          <div key={h.key} className="sg-row">
            <span className="grow">{describeHabit(h.key)}</span>
            <span className="muted small">
              {h.accepted} accepted, {h.dismissed} dismissed{h.declined ? ", rule declined" : ""}
            </span>
            <button className="icon-btn subtle" aria-label="Forget this" title="Forget this" onClick={() => void forget(h.key).then((l) => setHabits(l.habits))}>
              <Icon name="x" size={14} />
            </button>
          </div>
        ))}
        <button className="btn btn-small" onClick={() => void forget().then(() => setHabits([]))}>
          Forget everything
        </button>
      </details>
    </>
  );
}

interface Pick {
  id: string;
  label: string;
  why: string;
  add: Partial<StyleGuide>;
}

/** Proposes rules seen in the open document; the author ticks the ones to add. */
function LearnFromDocument({ scope, onDone }: { scope: Scope; onDone: (g: StyleGuide | null) => void }) {
  const [picks, setPicks] = useState<Pick[]>([]);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [state, setState] = useState<"reading" | "done" | string>("reading");
  useEffect(() => {
    const model = documentModel();
    if (!model) return setState("Open a document first.");
    const ctl = new AbortController();
    const empty = emptyDocStyle().mechanics;
    setPicks(readMechanics(model).map((m) => ({ id: m.key, label: capital(MECHANIC_TEXT[m.key][m.value]), why: m.why, add: { mechanics: { ...empty, [m.key]: m.value } as Mechanics } })));
    learnFrom(model, ctl.signal)
      .then((l) => {
        setPicks((p) => [
          ...p,
          ...l.rules.map((r) => ({ id: uid(), label: r.rule, why: `“${r.example}”`, add: { rules: [{ id: uid(), text: r.rule, quiet: "" }] } })),
          ...l.terms.map((t) => ({ id: uid(), label: `Write “${t.use}”, not “${t.not}”`, why: "", add: { terms: [{ id: uid(), use: t.use, not: [t.not], note: "" }] } })),
          ...l.glossary.map((x) => ({ id: uid(), label: `${x.term}${x.expansion ? ` (${x.expansion})` : ""}`, why: x.definition, add: { glossary: [{ id: uid(), ...x }] } })),
        ]);
        setState("done");
      })
      .catch((err: Error) => !ctl.signal.aborted && setState(err.message));
    return () => ctl.abort();
  }, []);
  const flip = (id: string) => setChosen((c) => (c.has(id) ? new Set([...c].filter((x) => x !== id)) : new Set([...c, id])));
  const add = () => {
    let g: StyleGuide = { mechanics: emptyDocStyle().mechanics, terms: [], glossary: [], rules: [] };
    for (const p of picks) if (chosen.has(p.id)) g = mergeGuides(g, { mechanics: emptyDocStyle().mechanics, terms: [], glossary: [], rules: [], ...p.add });
    onDone(g);
  };
  return (
    <div className="card sg-learn">
      <div className="ck-title">Seen in this document</div>
      {picks.map((p) => (
        <label key={p.id} className="sg-pick">
          <input type="checkbox" checked={chosen.has(p.id)} onChange={() => flip(p.id)} />
          <span>
            {p.label}
            {p.why && <span className="muted small"> {p.why}</span>}
          </span>
        </label>
      ))}
      {state === "reading" ? (
        <div className="working small">
          <Spinner /> Reading the document for its habits…
        </div>
      ) : state !== "done" ? (
        <div className="error-box">{state}</div>
      ) : (
        picks.length === 0 && <p className="muted">No clear habits found. A longer document works better.</p>
      )}
      <div className="card-actions">
        <button className="btn btn-small btn-primary" disabled={!chosen.size} onClick={add}>
          Add {chosen.size ? inWords(chosen.size) : ""} to {scope === "document" ? "this document" : "every document"}
        </button>
        <button className="btn btn-small btn-ghost" onClick={() => onDone(null)}>
          Close
        </button>
      </div>
    </div>
  );
}
