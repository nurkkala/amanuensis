// The figure studio: a large dialog for making and changing figures.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { isChartable, readData } from "../../shared/chart/table";
import { defaultSpec } from "../../shared/chart/design";
import { formatChart } from "../../shared/chart/spec";
import { compileChart } from "../../shared/chart/draw";
import { FIGURE_NAME, type FigureLanguage } from "../../shared/figures";
import { FIGURE_KINDS, LANGUAGE_OF, withRequest, type Basis, type FigureVersion } from "../../shared/studio";
import { MAX_REVISED } from "../../shared/authoring";
import { app, toast } from "../lib/app";
import { drawFigure, FigureError, svgUrl, type DrawnFigure, type FigureTheme } from "../lib/figures";
import { basisName, findTables, tableBasis, tableName } from "../lib/studio/basis";
import { APPROACHES, downloadSvg, make, NUMBERS_DRAWN, redrawWords, refillChart, toIllustration, type Made, type MakeRequest } from "../lib/studio/make";
import { fromChart } from "../lib/studio/source";
import { chartOf, closeStudio, nearbyText, saveFigure, sectionBasis, starterOf, studio, type StudioSession } from "../lib/studio/open";
import { useStore } from "../lib/store";
import { Ago } from "./Ago";
import { confirmDialog, DialogBox, Icon, Spinner } from "./common";
import { EditPanel } from "./FigureEdit";
import { ModelPicker } from "./ModelPicker";
import { SuggestFigures } from "./SuggestFigures";

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export function StudioHost() {
  const session = useStore(studio, (s) => s.session);
  const suggesting = useStore(studio, (s) => s.suggesting);
  const docId = useStore(app, (s) => s.docId);
  // Another document's figure can't be saved here.
  useEffect(() => {
    if (session && docId !== session.docId) closeStudio();
  }, [docId, session]);
  return (
    <>
      {suggesting && <SuggestFigures />}
      {session && <Studio key={session.id} s={session} />}
    </>
  );
}

const CHANGED = "The text this figure was drawn from has changed. Update the figure to match the text as it is now. Keep everything that is still right as it is.";

interface History {
  versions: FigureVersion[];
  at: number;
}

function Studio({ s }: { s: StudioSession }) {
  const [history, setHistory] = useState<History>({ versions: s.versions, at: s.versions.length - 1 });
  const [basis, setBasis] = useState(s.basis);
  const [original, setOriginal] = useState(s.original);
  const [width, setWidth] = useState(s.width);
  const [notes, setNotes] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [tab, setTab] = useState<"ask" | "edit" | "designs">("ask");
  const [touched, setTouched] = useState(false);
  /** Only for this visit to the studio. */
  const [backend, setBackend] = useState("");
  const picker = <ModelPicker role="figures" value={backend} onChange={setBackend} />;
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);
  const version = history.versions[history.at] as FigureVersion | undefined;

  const add = (v: FigureVersion, more: string[] = []) => {
    setHistory((h) => ({ versions: [...h.versions, v], at: h.versions.length }));
    setNotes(more);
    setError("");
    setTouched(true);
  };
  /** Edits by hand build up in one version, until another way of changing the figure starts a new one. */
  const edit = (change: Partial<FigureVersion>) => {
    setTouched(true);
    setHistory((h) => {
      const now = h.versions[h.at];
      const next = { ...now, ...change, note: "Edited by hand", by: undefined, at: undefined };
      const more = now.note === "Edited by hand" && h.at === h.versions.length - 1 && h.versions.length > s.versions.length;
      return more ? { ...h, versions: [...h.versions.slice(0, -1), next] } : { versions: [...h.versions, next], at: h.versions.length };
    });
  };
  const go = (at: number) => {
    setHistory((h) => ({ ...h, at }));
    setNotes([]);
    setTouched(true);
  };
  const run = async (what: string, job: (signal: AbortSignal) => Promise<void>) => {
    work.current?.abort();
    const ctl = (work.current = new AbortController());
    setBusy(what);
    setError("");
    setNotes([]);
    try {
      await job(ctl.signal);
    } catch (err) {
      if (!ctl.signal.aborted) setError((err as Error).message);
    } finally {
      if (work.current === ctl) setBusy("");
    }
  };
  const stop = () => {
    work.current?.abort();
    setBusy("");
  };

  /** `words`: the author's own, to be kept to in later requests. */
  const draw = (request: Omit<MakeRequest, "nearby">, note: string, then?: () => void, words = "") =>
    run("Drawing…", async (signal) => {
      const made = await make({ ...request, nearby: nearbyText(s), backend, earlier: request.existing?.asked }, signal);
      if (signal.aborted) return;
      then?.();
      add({ ...made.version, note, asked: withRequest(request.existing?.asked, words) }, made.notes);
    });
  const ask = (words: string) => version && draw({ language: version.language, description: words, basis, existing: version }, words.slice(0, 300), undefined, words);

  const bringUpToDate = (now: Basis) => {
    if (!version) return;
    const adopt = () => setBasis(now);
    if (version.language === "chart" && now.kind === "table")
      return void run("Updating…", async () => {
        const source = refillChart(version.source, now.data);
        adopt();
        add({ ...version, source, note: "Updated from the table", by: undefined, at: undefined }, ["The chart now shows the table as it is. Its design is the same."]);
      });
    if (version.language === "illustration" && original) return setError(`This was converted to SVG, so it can't be updated by itself. Go back to the ${FIGURE_NAME[original.language]} first, or change it by hand.`);
    void draw({ language: version.language, description: CHANGED, basis: now, existing: version }, "Updated to match the text", adopt);
  };
  useEffect(() => {
    const { update, chat, versions } = s;
    if (!update && !chat) return;
    const soon = setTimeout(() => {
      if (update) bringUpToDate(update);
      else void draw({ language: versions[0].language, description: redrawWords(versions[0]), basis: null, existing: versions[0], keepLabels: true }, "Redrawn");
    });
    return () => clearTimeout(soon);
    // Once, on opening.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const convert = () => version && run("Converting…", async () => {
    const made = await toIllustration(version);
    setOriginal(version);
    add(made, ["This is now a drawing to fine-tune by hand. It no longer follows its text or data."]);
    setTab("edit");
  });
  const goBack = () => {
    if (!original) return;
    add({ ...original, note: `Back to the ${FIGURE_NAME[original.language]}` });
    setOriginal(null);
  };

  const close = async () => {
    if (touched && !(await confirmDialog("Close without saving?", s.existing ? "Your changes to this figure will be lost. The document keeps the figure as it was." : "The new figure will be lost.", "Close without saving"))) return;
    closeStudio();
  };
  const save = () => {
    if (!version) return;
    // The version that goes in the document is the last one, so reopening starts from it.
    const versions = history.at === history.versions.length - 1 ? history.versions : [...history.versions, { ...version }];
    if (saveFigure(s, version, width, versions, basis, version.language === "illustration" ? original : null)) closeStudio();
    else toast(s.chat?.putBack ? "That passage is no longer in the chat. Copy the figure's source if you want to keep it." : "That figure is no longer in the document. Copy its source if you want to keep it.");
  };

  return (
    <div className="modal-backdrop studio-backdrop">
      <DialogBox
        className="modal studio"
        aria-label="Figure studio"
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.stopPropagation();
            void close();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && version && !(e.target as HTMLElement).closest("[data-own-enter]")) save();
        }}
      >
        <div className="modal-head">
          <h2>{version ? (s.existing ? `Edit ${FIGURE_NAME[version.language]}` : `New ${FIGURE_NAME[version.language]}`) : "New figure"}</h2>
          <button className="icon-btn" onClick={() => void close()} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {version ? (
          <div className="studio-body">
            <div className="studio-main">
              <Preview version={version} width={width} busy={busy} stop={stop} />
              {error && <p className="error-box">{error}</p>}
              {notes.map((n) => (
                <p key={n} className="studio-note">
                  {n}
                </p>
              ))}
              <Versions history={history} go={go} />
            </div>
            <div className="studio-side">
              <div className="studio-tabs" role="tablist">
                {(["ask", "edit", "designs"] as const).map((t) => (
                  <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "on" : ""} onClick={() => setTab(t)}>
                    {{ ask: "Ask", edit: "Edit", designs: "Compare designs" }[t]}
                  </button>
                ))}
              </div>
              <div className="studio-panel">
                {tab === "ask" && <AskPanel version={version} busy={!!busy} ask={ask} basis={basis} picker={picker} />}
                {tab === "edit" && <EditPanel version={version} edit={edit} width={width} setWidth={(w) => (setWidth(w), setTouched(true))} />}
                <div hidden={tab !== "designs"}>
                  <Designs s={s} version={version} basis={basis} backend={backend} picker={picker} pick={(m) => (add(m.version, m.notes), setTab("ask"))} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <Start
            s={s}
            busy={busy}
            error={error}
            stop={stop}
            picker={picker}
            draw={(r) => void draw(r, r.description.slice(0, 300) || "First version", () => setBasis(r.basis), r.description)}
            blank={(v, b) => (setBasis(b), add(v), setTab("edit"))}
          />
        )}
        <div className="modal-foot studio-foot">
          {version && (
            <>
              <button className="btn" onClick={() => void run("Preparing…", () => downloadSvg(version, version.caption.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 50).replace(/^-|-$/g, "")))}>
                <Icon name="download" size={14} /> Download SVG
              </button>
              {version.language !== "illustration" ? (
                <button className="btn" disabled={!!busy} onClick={() => void convert()} title="Turn it into a drawing you can fine-tune by hand. You can go back.">
                  Convert to SVG
                </button>
              ) : (
                original && (
                  <button className="btn" disabled={!!busy} onClick={goBack}>
                    Go back to the {FIGURE_NAME[original.language]}
                  </button>
                )
              )}
            </>
          )}
          <span className="grow" />
          <button className="btn" onClick={() => void close()}>
            Cancel
          </button>
          {version && (
            <button className="btn btn-primary" disabled={!!busy} onClick={save} title="⌘↵">
              {s.existing ? "Save" : s.chat?.putBack ? "Use in passage" : "Insert"}
            </button>
          )}
        </div>
      </DialogBox>
    </div>
  );
}

// ------------------------------------------------------------------ the picture

/** Draws as the source changes. While it has a mistake, the last good drawing stays. */
export function useDrawing(version: FigureVersion, theme: FigureTheme) {
  const [drawn, setDrawn] = useState<DrawnFigure | null>(null);
  const [error, setError] = useState("");
  const { language, source } = version;
  useEffect(() => {
    let current = true;
    const timer = setTimeout(
      () =>
        drawFigure(language, source, theme).then(
          (d) => current && (setDrawn(d), setError("")),
          (err: Error) => current && setError(err instanceof FigureError && err.line ? `Line ${err.line}: ${err.message}` : err.message),
        ),
      60,
    );
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [language, source, theme]);
  return { drawn, error };
}

function Preview({ version, width, busy, stop }: { version: FigureVersion; width: string; busy: string; stop: () => void }) {
  const [theme, setTheme] = useState<FigureTheme>(app.get().theme);
  const { drawn, error } = useDrawing(version, theme);
  const left = useMemo(() => {
    const chart = version.language === "chart" ? chartOf(version.source) : null;
    try {
      return chart ? compileChart(chart).notes : [];
    } catch {
      return [];
    }
  }, [version]);
  return (
    <>
      <div className="studio-stage" data-theme={theme}>
        <div className="segmented studio-theme" role="radiogroup" aria-label="See it on">
          {(["light", "dark"] as const).map((t) => (
            <button key={t} role="radio" aria-checked={theme === t} className={theme === t ? "on" : ""} onClick={() => setTheme(t)}>
              {capital(t)}
            </button>
          ))}
        </div>
        <figure className={busy || error ? "studio-dim" : ""}>
          {drawn && <img src={svgUrl(drawn.svg)} alt={version.caption || "The figure"} style={{ width: width.endsWith("%") ? width : drawn.width }} />}
          {version.caption && <figcaption>{version.caption}</figcaption>}
        </figure>
        {busy && (
          <div className="studio-busy" role="status">
            <Spinner /> {busy}
            <button className="btn btn-small" onClick={stop}>
              Stop
            </button>
          </div>
        )}
      </div>
      {error && <p className="error-box">{error}</p>}
      {!error && left.map((n) => <p key={n} className="studio-note">{`${n}.`}</p>)}
    </>
  );
}

const noteOf = (v: FigureVersion) => [v.note, v.by].filter(Boolean).join(" · ");

function Versions({ history, go }: { history: History; go: (at: number) => void }) {
  const { versions, at } = history;
  if (versions.length < 2) return null;
  return (
    <div className="studio-versions">
      <button className="btn btn-small" disabled={at === 0} onClick={() => go(at - 1)}>
        ← Back
      </button>
      <ol>
        {versions.map((v, i) => (
          <li key={i}>
            <button className={i === at ? "on" : ""} aria-current={i === at} title={noteOf(v) || "As it was"} onClick={() => go(i)}>
              {i + 1}
            </button>
          </li>
        ))}
      </ol>
      <button className="btn btn-small" disabled={at === versions.length - 1} onClick={() => go(at + 1)}>
        Forward →
      </button>
      <span className="muted small studio-version-note">{noteOf(versions[at])}</span>
      {versions[at].by && <Ago at={versions[at].at} />}
    </div>
  );
}

// ------------------------------------------------------------------ asking

const IDEAS: Record<FigureLanguage, string[]> = {
  mermaid: ["Make it left to right", "Highlight the failure path", "Shorten the labels", "Group the related parts"],
  chart: ["Use a log scale", "Turn the bars sideways", "Show the values", "Make it a line chart"],
  illustration: ["Make the labels larger", "Use fewer colors", "Add an arrow for the direction of flow", "Simplify it"],
};

function AskPanel({ version, busy, ask, basis, picker }: { picker: ReactNode; version: FigureVersion; busy: boolean; ask: (words: string) => void; basis: Basis | null }) {
  const [words, setWords] = useState("");
  const drawnNumbers = version.language === "illustration" && fromChart(version.source);
  const long = drawnNumbers || (version.language !== "chart" && version.source.length > MAX_REVISED);
  const send = () => {
    if (!words.trim() || busy || long) return;
    ask(words.trim());
    setWords("");
  };
  return (
    <>
      <label className="field-label" htmlFor="studio-ask">
        What should change?
      </label>
      <textarea
        id="studio-ask"
        className="input"
        data-own-enter
        rows={3}
        autoFocus
        value={words}
        disabled={long}
        placeholder="Say it in your own words"
        onChange={(e) => setWords(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            send();
          }
        }}
      />
      {long ? (
        <p className="muted small">{drawnNumbers ? NUMBERS_DRAWN : "This drawing is too long to change by asking. Use Edit, or go back to what it was made from."}</p>
      ) : (
        <div className="chips">
          {IDEAS[version.language].map((c) => (
            <button key={c} className="chip" disabled={busy} onClick={() => ask(c)}>
              {c}
            </button>
          ))}
        </div>
      )}
      {!long && picker}
      <div className="modal-actions">
        <button className="btn btn-primary" disabled={busy || !words.trim() || long} onClick={send}>
          Change it
        </button>
      </div>
      <p className="muted small">
        Each request makes a new version, and you can step back. Requests that led to this version still count.
        {version.language === "chart" && " Amanuensis changes only the design: the numbers are always the ones in your data."}
        {basis && ` You'll be told if the ${basisName(basis)} it was drawn from changes.`}
      </p>
    </>
  );
}

// ------------------------------------------------------------------ comparing designs

function Designs({ s, version, basis, backend, picker, pick }: { backend: string; picker: ReactNode; s: StudioSession; version: FigureVersion; basis: Basis | null; pick: (m: Made) => void }) {
  const [designs, setDesigns] = useState<((Made & { svg: string }) | string | null)[]>([]);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);
  const theme = useStore(app, (a) => a.theme);
  const chart = version.language === "chart" ? chartOf(version.source) : null;
  const drawnNumbers = version.language === "illustration" && fromChart(version.source);
  const long = drawnNumbers || (!chart && version.source.length > MAX_REVISED);
  const start = async () => {
    ctl.current?.abort();
    const mine = (ctl.current = new AbortController());
    const approaches = APPROACHES[version.language];
    setDesigns(approaches.map(() => null));
    const nearby = nearbyText(s);
    await Promise.all(
      approaches.map(async (approach, i) => {
        // From the text it was drawn from when that's known, and otherwise from the figure itself.
        const request: MakeRequest = { language: version.language, description: version.caption ? `A figure that shows: ${version.caption}` : "The same content, designed afresh", basis, nearby, approach, backend, earlier: version.asked, ...(chart ? { data: chart.data } : basis ? {} : { existing: version }) };
        const made = await make(request, mine.signal).then(
          async (m) => ({ ...m, svg: (await drawFigure(m.version.language, m.version.source, "light").catch(() => ({ svg: "" }))).svg, version: { ...m.version, caption: version.caption || m.version.caption, note: `Design ${i + 1}`, asked: version.asked } }),
          (err: Error) => err.message,
        );
        if (!mine.signal.aborted) setDesigns((d) => d.map((x, k) => (k === i ? made : x)));
      }),
    );
  };
  const waiting = designs.some((d) => d === null);
  return (
    <>
      <p className="muted small">See three different designs of this figure side by side, and pick one. It becomes a new version.</p>
      {long ? (
        <p className="muted small">{drawnNumbers ? NUMBERS_DRAWN : "This drawing is too long to redesign."}</p>
      ) : (
        <>
          {picker}
          <button className="btn btn-primary studio-show" disabled={waiting} onClick={() => void start()}>
            {designs.length ? "Show three more" : "Show three designs"}
          </button>
        </>
      )}
      <div className="studio-designs">
        {designs.map((d, i) => (
          <Design key={i} n={i + 1} made={d} theme={theme} pick={pick} repeat={typeof d === "object" && !!d && designs.slice(0, i).some((e) => typeof e === "object" && e?.svg === d.svg)} />
        ))}
      </div>
    </>
  );
}

function Design({ n, made, theme, pick, repeat }: { n: number; made: Made | string | null; theme: FigureTheme; pick: (m: Made) => void; repeat: boolean }) {
  if (made === null)
    return (
      <div className="studio-design">
        <Spinner />
      </div>
    );
  if (typeof made === "string") return <div className="studio-design error-box">{made}</div>;
  return (
    <div className="studio-design">
      <Thumb version={made.version} theme={theme} />
      <div className="row">
        <span className="muted small grow">{repeat ? "The same as another one here" : `Design ${n}`}
          {made.version.by && ` · ${made.version.by}`}</span>
        <button className="btn btn-small" onClick={() => pick(made)}>
          Use this one
        </button>
      </div>
      {made.version.by && <Ago at={made.version.at} />}
    </div>
  );
}
function Thumb({ version, theme }: { version: FigureVersion; theme: FigureTheme }) {
  const { drawn, error } = useDrawing(version, theme);
  return drawn ? <img src={svgUrl(drawn.svg)} alt={version.caption} /> : <span className="muted small">{error}</span>;
}

// ------------------------------------------------------------------ starting

function Start({ s, busy, error, stop, picker, draw, blank }: { picker: ReactNode; s: StudioSession; busy: string; error: string; stop: () => void; draw: (r: Omit<MakeRequest, "nearby">) => void; blank: (v: FigureVersion, basis: Basis | null) => void }) {
  const tables = useMemo(() => findTables(s.editor.state.doc), [s]);
  const section = useMemo(() => sectionBasis(s.editor, s.place.at()), [s]);
  const at = s.start.selection?.kind === "table" ? tables.findIndex((t) => JSON.stringify(t.data) === JSON.stringify((s.start.selection as Extract<Basis, { kind: "table" }>).data)) : tables.findIndex((t) => isChartable(t.data));
  const [table, setTable] = useState(Math.max(0, at));
  const [from, setFrom] = useState<StudioSession["start"]["from"] | "data">(s.start.from);
  const [language, setLanguage] = useState<FigureLanguage>(s.start.language ?? (s.start.from === "table" && tables[Math.max(0, at)] && isChartable(tables[Math.max(0, at)].data) ? "chart" : "mermaid"));
  const [description, setDescription] = useState(s.start.description);
  const [pasted, setPasted] = useState("");
  const [mistake, setMistake] = useState("");
  const isChart = language === "chart";
  const file = useRef<HTMLInputElement>(null);

  const choices: [typeof from, string][] = [];
  if (s.start.from === "selection" && !isChart) choices.push(["selection", "The selected text"]);
  if (s.start.from === "given" && !isChart) choices.push(["given", "The suggested passage"]);
  if (section && !isChart) choices.push(["section", section.title ? `The section “${section.title}”` : "The document"]);
  if (tables.length) choices.push(["table", "A table"]);
  if (isChart) choices.push(["data", "Data I paste or open"]);
  else choices.push(["none", "Only what I say here"]);
  const chosen = choices.some(([c]) => c === from) ? from : choices[0][0];

  const source = (): { basis: Basis | null; data?: MakeRequest["data"] } => {
    if (chosen === "table") return { basis: tableBasis(tables[table]) };
    if (chosen === "data") return { basis: null, data: readData(pasted) };
    if (chosen === "section") return { basis: section!.basis };
    return { basis: chosen === "none" ? null : s.start.selection };
  };
  const go = () => {
    if (busy) return;
    try {
      setMistake("");
      const src = source();
      if (!src.basis && !src.data && !description.trim()) return setMistake("Say what the figure should show.");
      const data = src.data ?? (src.basis?.kind === "table" ? src.basis.data : null);
      if (isChart && data && !isChartable(data)) return setMistake("That has no column of numbers, or only one row, so there's nothing to chart.");
      draw({ language, description: description.trim(), ...src });
    } catch (err) {
      setMistake((err as Error).message);
    }
  };
  const empty = () => {
    try {
      setMistake("");
      const src = isChart ? source() : { basis: null, data: null };
      const data = src.data ?? (src.basis?.kind === "table" ? src.basis.data : null);
      blank({ language, source: data ? formatChart({ spec: defaultSpec(data), data }) : starterOf(language), caption: "", note: "Started by hand" }, src.basis);
    } catch {
      // Nothing pasted yet: start from the example.
      blank({ language, source: starterOf(language), caption: "", note: "Started by hand" }, null);
    }
  };
  useEffect(() => {
    if (!s.start.auto) return;
    const soon = setTimeout(go);
    return () => clearTimeout(soon);
    // Once, on opening from a suggestion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="studio-start">
      <div className="studio-kinds" role="radiogroup" aria-label="Kind of figure">
        {FIGURE_KINDS.map((k) => (
          <button key={k} role="radio" aria-checked={language === LANGUAGE_OF[k]} className={`mode-card ${language === LANGUAGE_OF[k] ? "on" : ""}`} onClick={() => setLanguage(LANGUAGE_OF[k])}>
            <span className="mode-name">{capital(k)}</span>
            <span className="muted small">{{ diagram: "Steps, parts, messages or states, and how they connect", chart: "Numbers from a table or from data you paste", illustration: "A simple schematic drawing" }[k]}</span>
          </button>
        ))}
      </div>
      <span className="field-label">Draw it from</span>
      <div className="studio-from" role="radiogroup" aria-label="Draw it from">
        {choices.map(([c, name]) => (
          <label key={c}>
            <input type="radio" name="studio-from" checked={chosen === c} onChange={() => setFrom(c)} /> {name}
          </label>
        ))}
      </div>
      {chosen === "table" && (
        <select className="input" aria-label="Table" value={table} onChange={(e) => setTable(Number(e.target.value))}>
          {tables.map((t, i) => (
            <option key={i} value={i}>
              Table {i + 1}: {tableName(t).slice(0, 90)}
            </option>
          ))}
        </select>
      )}
      {chosen === "data" && (
        <>
          <textarea className="input mono" rows={7} aria-label="Data" value={pasted} placeholder={"Length,Delay\n1 m,5 ns\n2 m,10 ns"} onChange={(e) => setPasted(e.target.value)} />
          <div className="row">
            <button className="btn btn-small" onClick={() => file.current?.click()}>
              Open a CSV file…
            </button>
            <span className="muted small">Column names go on the first line. You can paste from a spreadsheet.</span>
            <input ref={file} type="file" accept=".csv,.tsv,.txt,text/csv" hidden onChange={(e) => void e.target.files?.[0]?.text().then(setPasted)} />
          </div>
        </>
      )}
      <label className="field-label" htmlFor="studio-what">
        What should it show?{chosen !== "none" && " (optional)"}
      </label>
      <textarea
        id="studio-what"
        className="input"
        rows={3}
        autoFocus
        value={description}
        placeholder={{ mermaid: "How a request travels from the browser to the database", chart: "How delay grows with length", illustration: "A lever on a pivot, with the load on the short side" }[language]}
        onChange={(e) => setDescription(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && (e.metaKey || e.ctrlKey) && go()}
      />
      {picker}
      {(mistake || error) && <p className="error-box">{mistake || error}</p>}
      <div className="modal-actions">
        <button className="btn" disabled={!!busy} onClick={empty} title="Without Amanuensis">
          Start it by hand
        </button>
        <span className="grow" />
        {busy && (
          <button className="btn" onClick={stop}>
            Stop
          </button>
        )}
        <button className="btn btn-primary" disabled={!!busy} onClick={go}>
          {busy ? (
            <>
              <Spinner /> {busy}
            </>
          ) : (
            "Draw it"
          )}
        </button>
      </div>
    </div>
  );
}
